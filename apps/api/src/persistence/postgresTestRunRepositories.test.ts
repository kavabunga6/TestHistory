import type { Milestone, TestRun } from "@testhistory/domain";
import { describe, expect, it, vi } from "vitest";
import { createPostgresRepositories, schemaMigrations, type PostgresQueryable } from "./index.js";
import { createRecordingClient, normalizeSql, testConfig } from "./postgresTestUtils.js";

const projectId = "277ad1ae-c35b-433f-911e-abdf3303119f";
const createdAt = "2026-12-16T18:00:00.000Z";
const milestone: Milestone = {
  id: "release",
  projectId,
  name: "Release",
  status: "open",
  createdAt,
  dueDate: "2027-01-03"
};
const run: TestRun = {
  id: "manual",
  projectId,
  name: "Smoke",
  status: "open",
  createdAt,
  milestoneId: milestone.id,
  testPlanId: "plan",
  cases: [
    { id: "b", name: "Login", automationId: "auth.login", result: "untested" },
    { id: "a", name: "Logout", result: "untested" }
  ]
};

describe("PostgreSQL test planning", () => {
  it("scopes milestone links to projects and snapshots to runs, independently of live cases", () => {
    const migration = schemaMigrations.find(
      (item) => item.id === "202612160004_test_runs_milestones"
    );
    const sql = normalizeSql(migration?.sql ?? "");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS milestones");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS test_runs");
    expect(sql).toContain(
      "FOREIGN KEY (project_id, milestone_id) REFERENCES milestones(project_id, id)"
    );
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS test_run_cases");
    expect(sql).toContain("REFERENCES test_runs(id) ON DELETE CASCADE");
    expect(sql).toContain("PRIMARY KEY (run_id, position)");
    expect(sql).not.toContain("REFERENCES test_cases");
  });

  it("inserts all ordered case snapshots in a single statement and scopes optional filters", async () => {
    const client = createRecordingClient();
    const { milestones, testRuns } = createPostgresRepositories(client, testConfig());
    await milestones.save(milestone);
    await testRuns.create(run);
    await testRuns.listByProject(projectId, milestone.id);
    await testRuns.listByProject(projectId);
    expect(client.queries).toHaveLength(4);
    const [save, insert, filtered, all] = client.queries;
    expect(save?.params).toEqual([
      "release",
      projectId,
      "Release",
      null,
      "2027-01-03",
      "open",
      createdAt,
      null,
      null
    ]);
    expect(save?.sql).toContain("WHERE existing.project_id = EXCLUDED.project_id");
    expect(insert?.sql).toContain('INSERT INTO "testhistory"."test_runs"');
    expect(insert?.sql).toContain('INSERT INTO "testhistory"."test_run_cases"');
    expect(insert?.sql).toContain("jsonb_array_elements($8::jsonb) WITH ORDINALITY");
    expect(insert?.sql).toContain("jsonb_array_elements_text(item.data->'automationIds')");
    expect(insert?.params).toEqual([
      run.id,
      projectId,
      run.name,
      run.testPlanId,
      milestone.id,
      run.status,
      createdAt,
      JSON.stringify(run.cases),
      null
    ]);
    expect(filtered?.sql).toContain("ORDER BY c.position");
    expect(filtered?.sql).toContain("'automationIds', c.automation_ids");
    expect(filtered?.sql).toContain("WHERE r.project_id = $1 AND r.milestone_id = $2");
    expect(filtered?.params).toEqual([projectId, "release"]);
    expect(all?.params).toEqual([projectId]);
    expect(all?.sql).not.toContain("AND r.milestone_id = $2");
  });

  it("locks before reading, rehydrates calendar dates and updates only one grade", async () => {
    const query = vi.fn(async (sql: string, _params: unknown[]) => {
      if (sql.includes('FROM "testhistory"."milestones"')) {
        return {
          rows: [
            {
              id: "release",
              project_id: projectId,
              name: "Release",
              status: "open",
              created_at: new Date(createdAt),
              due_date: "2027-01-03",
              description: null
            }
          ]
        };
      }
      if (sql.includes("jsonb_agg")) {
        return {
          rows: [
            {
              id: "manual",
              project_id: projectId,
              name: "Smoke",
              status: "open",
              created_at: new Date(createdAt),
              milestone_id: "release",
              test_plan_id: "plan",
              cases: run.cases
            }
          ]
        };
      }
      return { rows: [{ id: "manual" }], rowCount: 1 };
    });
    const { milestones, testRuns } = createPostgresRepositories(
      { query } as unknown as PostgresQueryable,
      testConfig()
    );
    expect(await milestones.findById(projectId, "release", true)).toEqual(milestone);
    expect(await testRuns.findById(projectId, "manual", true)).toEqual(run);
    const grade = { ...run.cases[1]!, result: "blocked" as const, comment: "Wait for QA" };
    await testRuns.update({ ...run, cases: [run.cases[0]!, grade] }, grade);
    const queries = query.mock.calls.map(([sql, params]) => ({ sql: normalizeSql(sql), params }));
    expect(queries[0]?.sql).toContain("WHERE project_id = $1 AND id = $2 FOR UPDATE");
    expect(queries[0]?.sql).toContain("to_char(due_date, 'YYYY-MM-DD')");
    expect(queries[1]?.sql).toContain("WHERE project_id = $1 AND id = $2 FOR UPDATE");
    expect(queries[2]?.params).toEqual([projectId, run.id]);
    expect(queries[3]?.params).toEqual([projectId, run.id, "open", milestone.id]);
    expect(queries[4]?.sql).toContain("SET result = $5, comment = $6");
    expect(queries[4]?.sql).toContain("c.position = $3 AND c.case_id = $4");
    expect(queries[4]?.params).toEqual([projectId, run.id, 2, grade.id, "blocked", "Wait for QA"]);
  });
});
