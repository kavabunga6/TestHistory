import type { ManualResult, PersistentTestPlan, TestRun } from "@testhistory/domain";
import { describe, expect, it, vi } from "vitest";
import { createPostgresRepositories, schemaMigrations, type PostgresQueryable } from "./index.js";
import { normalizeSql, testConfig } from "./postgresTestUtils.js";

const projectId = "277ad1ae-c35b-433f-911e-abdf3303119f";
const createdAt = "2026-12-20T11:00:00.000Z";
const plan: PersistentTestPlan = {
  id: "tr-qa-P5",
  projectId,
  name: "Release 'Plan'",
  status: "active",
  selector: { testCaseIds: ["tr-qa-C1"] },
  createdBy: "user-7",
  createdAt,
  updatedAt: createdAt,
  version: 1,
  testRail: { sourceProjectId: 42, planId: 5, importedVersion: 1, runIds: [7] }
};
const run: TestRun = {
  id: "tr-qa-R7",
  projectId,
  name: "Regression",
  createdAt,
  status: "open",
  testPlanId: plan.id,
  context: {
    testRail: { sourceProjectId: 42, runId: 7, planId: 5, tests: [{ testId: 11, caseId: 1 }] }
  },
  cases: [{ id: "tr-qa-C1", name: "Login", result: "failed" }]
};
const first: ManualResult = {
  id: "tr-qa-R7-H12",
  caseId: "tr-qa-C1",
  kind: "result",
  result: "failed",
  createdAt,
  testRail: { testId: 11, resultId: 12, statusId: 5 }
};

function record(affected = 1, rows: object[] = []) {
  const query = vi.fn(async (_sql: string, _params: unknown[] = []) => ({
    rows,
    rowCount: affected
  }));
  const repositories = createPostgresRepositories(
    { query } as unknown as PostgresQueryable,
    testConfig()
  );
  return {
    ...repositories,
    statements: () =>
      query.mock.calls.map(([sql, params = []]) => ({ sql: normalizeSql(sql), params }))
  };
}

describe("PostgreSQL TestRail imports", () => {
  it("adds nullable provenance and a run-scoped uniqueness check only for imported events", () => {
    const entry = schemaMigrations.find((m) => m.id === "202612200003_testrail_plans");
    const sql = normalizeSql(entry?.sql ?? "");
    expect(sql).toContain(
      "ALTER TABLE test_plans ADD COLUMN IF NOT EXISTS testrail_import jsonb CHECK"
    );
    expect(sql).toContain("CREATE UNIQUE INDEX");
    expect(sql).toContain(
      "ON test_run_results (run_id, (item #>> '{testRail,resultId}')) WHERE item ? 'testRail'"
    );
  });

  it("locks and rehydrates the source IDs and uses insert-only or version-checked writes", async () => {
    const { testPlans, statements } = record(1, [
      {
        id: plan.id,
        project_id: projectId,
        name: plan.name,
        status: plan.status,
        description: null,
        launch_name_template: null,
        selector: plan.selector,
        created_by: plan.createdBy,
        created_at: new Date(createdAt),
        updated_at: new Date(createdAt),
        deleted_at: null,
        version: 1,
        testrail_import: plan.testRail
      }
    ]);
    expect(await testPlans.findById(projectId, plan.id, true)).toEqual(plan);
    await testPlans.save(plan, null);
    await testPlans.save({ ...plan, version: 2 }, 1);
    await testPlans.save(plan);
    const [lock, insert, update, regular] = statements();
    expect(lock?.sql).toContain("testrail_import");
    expect(lock?.sql).toContain(
      "WHERE project_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE"
    );
    expect(lock?.params).toEqual([projectId, plan.id]);
    expect(insert?.sql).toContain("ON CONFLICT (id) DO NOTHING");
    expect(update?.sql).toContain(
      "WHERE id=$1 AND project_id=$2 AND version=$12 AND deleted_at IS NULL"
    );
    expect(update?.params.at(-1)).toBe(1);
    expect(regular?.sql).toContain("ON CONFLICT (id) DO UPDATE");
    for (const stmt of [insert, update, regular]) {
      expect(stmt?.sql).not.toContain(plan.name);
      expect(stmt?.params).toContain(JSON.stringify(plan.testRail));
    }
    const blocked = record(0);
    await expect(blocked.testPlans.save(plan, null)).rejects.toThrow(
      "Conflicting test plan identity"
    );
    await expect(blocked.testPlans.save(plan, 1)).rejects.toThrow("Conflicting test plan version");
  });

  it("reads actual chronological history by project and run without synthesizing events", async () => {
    const note = { ...first, id: "comment", kind: "comment", comment: "follow-up" };
    const { testRuns, statements } = record(2, [{ item: first }, { item: note }]);
    expect(await testRuns.listHistory(projectId, run.id)).toEqual([first, note]);
    expect(statements()[0]?.sql).toContain(
      "WHERE r.project_id=$1 AND r.id=$2 ORDER BY h.seq ASC LIMIT 50001"
    );
    expect(statements()[0]?.params).toEqual([projectId, run.id]);
    expect(await record(0).testRuns.listHistory(projectId, run.id)).toEqual([]);
  });

  it("retains the input order and binds every generated attempt to its case in a single batch", async () => {
    for (let n = 0; n < 32; n++) {
      const count = 1 + (n % 13);
      const cases = Array.from({ length: count }, (_, i) => ({
        ...run.cases[0]!,
        id: "tr-qa-C" + (count - i)
      }));
      const events = Array.from({ length: n }, (_, i) => {
        const id = (7 * i + 3 * n) % count;
        return {
          ...first,
          id: "event-" + i,
          caseId: cases[id]!.id,
          comment: "'source' " + i,
          testRail: { resultId: i + 1, testId: id + 1 }
        };
      });
      const { testRuns, statements } = record(n || 1);
      const create = n % 2 === 0;
      await testRuns.saveImported({ ...run, cases }, events, create);
      const queries = statements();
      expect(queries).toHaveLength(1 + Number(!create) + Number(n > 0));
      const snapshot = queries[Number(!create)]!;
      expect(snapshot.sql).toContain(
        create ? 'INSERT INTO "testhistory"."test_runs"' : 'UPDATE "testhistory"."test_runs"'
      );
      expect(snapshot.params[7]).toBe(JSON.stringify(cases));
      expect(snapshot.params[8]).toBe(JSON.stringify(run.context));
      if (!n) continue;
      const batch = queries.at(-1)!;
      expect(batch.sql).toContain('INSERT INTO "testhistory"."test_run_results"');
      expect(batch.sql).toContain("WHERE r.project_id=$1 AND r.id=$2 ORDER BY event.ordinal");
      expect(batch.sql).not.toContain("'source'");
      expect(batch.params.slice(0, 2)).toEqual([projectId, run.id]);
      expect(JSON.parse(String(batch.params[2]))).toEqual(
        events.map((item) => ({
          item,
          position: 1 + cases.findIndex((c) => c.id === item.caseId)
        }))
      );
    }
  });

  it("guards the cascade against a different owner or source, local grades and attached evidence", async () => {
    const { testRuns, statements } = record(0);
    await expect(testRuns.saveImported(run, [first], false)).rejects.toThrow(
      "Conflicting test run history"
    );
    expect(statements()).toHaveLength(1);
    const [guard] = statements();
    expect(guard?.sql).toContain('DELETE FROM "testhistory"."test_run_cases"');
    expect(guard?.sql).toContain("c.run_id=r.id AND r.project_id=$1 AND r.id=$2");
    expect(guard?.sql).toContain("r.context #>> '{testRail,sourceProjectId}' = $3");
    expect(guard?.sql).toContain("r.context #>> '{testRail,runId}' = $4");
    expect(guard?.sql).toContain("NOT EXISTS");
    expect(guard?.sql).toContain("h.item #>> '{testRail,resultId}' IS NULL OR f.id IS NOT NULL");
    expect(guard?.sql).toContain("r.test_plan_id IS NOT DISTINCT FROM $5");
    expect(guard?.params).toEqual([projectId, run.id, "42", "7", plan.id]);
  });

  it("writes the largest supported run in two queries and aborts if an insert is incomplete", async () => {
    const cases = Array.from({ length: 10000 }, (_, i) => ({ ...run.cases[0]!, id: "C" + i }));
    const entries = Array.from({ length: 50000 }, (_, index) => ({
      id: "event-" + index,
      caseId: cases[index % cases.length]!.id,
      result: "passed" as const,
      kind: "result" as const,
      testRail: { testId: 1 + (index % cases.length), resultId: 1 + index }
    }));
    const { testRuns, statements } = record(entries.length);
    await testRuns.saveImported({ ...run, cases }, entries, true);
    expect(statements()).toHaveLength(2);
    await expect(record(0).testRuns.saveImported(run, [first], true)).rejects.toThrow(
      "Cannot write test run snapshot"
    );
    await expect(record(2).testRuns.saveImported(run, [first], true)).rejects.toThrow(
      "Incomplete test run history"
    );
  });

  it("rejects missing and ambiguous case references, local or duplicate events and size overflows before writes", async () => {
    const { testRuns, statements } = record();
    const invalid: ManualResult[][] = [
      [first, first],
      [{ ...first, caseId: "other" }],
      [{ ...first, kind: "legacy" }],
      [{ ...first, files: [{ id: "local", name: "note", size: 4 }] }],
      [{ id: "local", kind: "result", caseId: first.caseId, result: "passed" }],
      Array(50001).fill(first)
    ];
    for (const entries of invalid)
      await expect(testRuns.saveImported(run, entries, false)).rejects.toThrow("Invalid imported");
    for (const cases of [
      [],
      [...run.cases, ...run.cases],
      Array.from({ length: 10001 }, (_, i) => ({ ...run.cases[0]!, id: String(i) }))
    ])
      await expect(testRuns.saveImported({ ...run, cases }, [], false)).rejects.toThrow(
        "Invalid imported test run"
      );
    expect(statements()).toHaveLength(0);
  });
});
