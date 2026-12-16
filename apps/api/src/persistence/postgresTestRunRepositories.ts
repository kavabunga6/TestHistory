import type {
  Milestone,
  MilestoneRepository,
  TestRun,
  TestRunRepository
} from "@testhistory/domain";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import { mapOptional, stringifyJson, table, toIso } from "./postgresRepositoryHelpers.js";

type PlanningRow = {
  id: string;
  project_id: string;
  name: string;
  status: "open" | "closed";
  created_at: Date | string;
};
type MilestoneRow = PlanningRow & { due_date: string | null; description: string | null };
type RunRow = PlanningRow & {
  test_plan_id: string | null;
  milestone_id: string | null;
  cases: TestRun["cases"];
};

function common(row: PlanningRow) {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    status: row.status,
    createdAt: toIso(row.created_at)
  };
}

function toMilestone(row: MilestoneRow): Milestone {
  return {
    ...common(row),
    ...(row.due_date !== null ? { dueDate: row.due_date } : {}),
    ...(row.description !== null ? { description: row.description } : {})
  };
}

function toTestRun(row: RunRow): TestRun {
  return {
    ...common(row),
    cases: row.cases,
    ...(row.test_plan_id !== null ? { testPlanId: row.test_plan_id } : {}),
    ...(row.milestone_id !== null ? { milestoneId: row.milestone_id } : {})
  };
}

export function createMilestoneRepository(
  queryable: PostgresQueryable,
  config: PostgresPersistenceConfig
): MilestoneRepository {
  const milestones = table(config, "milestones");
  // Return a calendar date, independent of the host and database time zones.
  const select = `SELECT id, project_id, name, description, status, created_at,
                  to_char(due_date, 'YYYY-MM-DD') AS due_date FROM ${milestones}`;
  return {
    async listByProject(projectId) {
      const result = await queryable.query<MilestoneRow>(
        `${select} WHERE project_id = $1 ORDER BY created_at DESC, id`,
        [projectId]
      );
      return result.rows.map(toMilestone);
    },
    async findById(projectId, id, forUpdate = false) {
      const result = await queryable.query<MilestoneRow>(
        `${select} WHERE project_id = $1 AND id = $2${forUpdate ? " FOR UPDATE" : ""}`,
        [projectId, id]
      );
      return mapOptional(result.rows[0], toMilestone);
    },
    async save(milestone) {
      await queryable.query(
        `INSERT INTO ${milestones} AS existing
         (id, project_id, name, description, due_date, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, description = EXCLUDED.description,
           due_date = EXCLUDED.due_date, status = EXCLUDED.status
         WHERE existing.project_id = EXCLUDED.project_id`,
        [
          milestone.id,
          milestone.projectId,
          milestone.name,
          milestone.description ?? null,
          milestone.dueDate ?? null,
          milestone.status,
          milestone.createdAt
        ]
      );
    }
  };
}

export function createTestRunRepository(
  queryable: PostgresQueryable,
  config: PostgresPersistenceConfig
): TestRunRepository {
  const runs = table(config, "test_runs");
  const cases = table(config, "test_run_cases");
  const select = `SELECT r.id, r.project_id, r.name, r.status, r.created_at, r.test_plan_id, r.milestone_id,
    (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', c.case_id, 'name', c.name, 'automationId', c.automation_id, 'automationIds', c.automation_ids,
      'result', c.result, 'comment', c.comment
    )) ORDER BY c.position) FROM ${cases} c WHERE c.run_id = r.id) AS cases
    FROM ${runs} r WHERE r.project_id = $1`;

  return {
    async listByProject(projectId, milestoneId) {
      const result = await queryable.query<RunRow>(
        `${select}${milestoneId === undefined ? "" : " AND r.milestone_id = $2"}
         ORDER BY r.created_at DESC, r.id`,
        milestoneId === undefined ? [projectId] : [projectId, milestoneId]
      );
      return result.rows.map(toTestRun);
    },
    async findById(projectId, id, forUpdate = false) {
      // Read the case rows only after a concurrent grader has released the parent lock.
      if (forUpdate) {
        const locked = await queryable.query(
          `SELECT id FROM ${runs} WHERE project_id = $1 AND id = $2 FOR UPDATE`,
          [projectId, id]
        );
        if (!locked.rows.length) return undefined;
      }
      const result = await queryable.query<RunRow>(`${select} AND r.id = $2`, [projectId, id]);
      return mapOptional(result.rows[0], toTestRun);
    },
    async create(run) {
      await queryable.query(
        `WITH inserted AS (
          INSERT INTO ${runs} (id, project_id, name, test_plan_id, milestone_id, status, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id
        )
        INSERT INTO ${cases} (run_id, position, case_id, name, automation_id, result, comment, automation_ids)
        SELECT inserted.id, item.ordinal, item.data->>'id', item.data->>'name',
               item.data->>'automationId', item.data->>'result', item.data->>'comment',
               CASE WHEN item.data ? 'automationIds'
                 THEN ARRAY(SELECT jsonb_array_elements_text(item.data->'automationIds')) END
        FROM inserted CROSS JOIN jsonb_array_elements($8::jsonb) WITH ORDINALITY AS item(data, ordinal)`,
        [
          run.id,
          run.projectId,
          run.name,
          run.testPlanId ?? null,
          run.milestoneId ?? null,
          run.status,
          run.createdAt,
          stringifyJson(run.cases)
        ]
      );
    },
    async update(run, changedCase) {
      await queryable.query(
        `UPDATE ${runs} SET status = $3, milestone_id = $4 WHERE project_id = $1 AND id = $2`,
        [run.projectId, run.id, run.status, run.milestoneId ?? null]
      );
      if (!changedCase) return;
      const position = run.cases.findIndex((item) => item.id === changedCase.id) + 1;
      const updated = await queryable.query(
        `UPDATE ${cases} c SET result = $5, comment = $6 FROM ${runs} r
         WHERE r.project_id = $1 AND r.id = $2 AND c.run_id = r.id
         AND c.position = $3 AND c.case_id = $4`,
        [
          run.projectId,
          run.id,
          position,
          changedCase.id,
          changedCase.result,
          changedCase.comment ?? null
        ]
      );
      if (updated.rowCount !== 1) throw new Error("Missing case in test run snapshot");
    }
  };
}
