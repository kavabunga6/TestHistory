import type {
  ManualResult,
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
type MilestoneRow = PlanningRow & {
  due_date: string | null;
  description: string | null;
  parent_id: string | null;
  testrail_import: Milestone["testRail"] | null;
};
type RunRow = PlanningRow & {
  test_plan_id: string | null;
  milestone_id: string | null;
  cases: TestRun["cases"];
  context?: TestRun["context"] | null;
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
    ...(row.parent_id ? { parentId: row.parent_id } : {}),
    ...(row.testrail_import ? { testRail: row.testrail_import } : {}),
    ...(row.due_date !== null ? { dueDate: row.due_date } : {}),
    ...(row.description !== null ? { description: row.description } : {})
  };
}

function toTestRun(row: RunRow): TestRun {
  return {
    ...common(row),
    cases: row.cases,
    ...(row.context ? { context: row.context } : {}),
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
  const select = `SELECT id, project_id, name, description, status, created_at, parent_id, testrail_import,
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
      const saved = await queryable.query(
        `INSERT INTO ${milestones} AS existing
         (id, project_id, name, description, due_date, status, created_at, parent_id, testrail_import)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, description = EXCLUDED.description,
           due_date = EXCLUDED.due_date, status = EXCLUDED.status,
           parent_id = EXCLUDED.parent_id, testrail_import = EXCLUDED.testrail_import
         WHERE existing.project_id = EXCLUDED.project_id
           AND existing.testrail_import->>'milestoneId' IS NOT DISTINCT FROM EXCLUDED.testrail_import->>'milestoneId'
           AND existing.testrail_import->>'sourceProjectId' IS NOT DISTINCT FROM EXCLUDED.testrail_import->>'sourceProjectId'`,
        [
          milestone.id,
          milestone.projectId,
          milestone.name,
          milestone.description ?? null,
          milestone.dueDate ?? null,
          milestone.status,
          milestone.createdAt,
          milestone.parentId ?? null,
          stringifyJson(milestone.testRail)
        ]
      );
      if (saved.rowCount === 0) throw new Error("Milestone identity conflict");
    }
  };
}

export function createTestRunRepository(
  queryable: PostgresQueryable,
  config: PostgresPersistenceConfig
): TestRunRepository {
  const runs = table(config, "test_runs");
  const cases = table(config, "test_run_cases");
  const history = table(config, "test_run_results");
  const files = table(config, "test_run_result_files");
  const select = `SELECT r.id, r.project_id, r.name, r.status, r.created_at, r.test_plan_id, r.milestone_id, r.context,
    (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', c.case_id, 'name', c.name, 'automationId', c.automation_id, 'automationIds', c.automation_ids,
      'result', c.result, 'comment', c.comment
    )) ORDER BY c.position) FROM ${cases} c WHERE c.run_id = r.id) AS cases
    FROM ${runs} r WHERE r.project_id = $1`;

  async function writeSnapshot(run: TestRun, create: boolean) {
    const header = create
      ? `INSERT INTO ${runs} (id, project_id, name, test_plan_id, milestone_id, status, created_at, context)
          SELECT $1::text, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::timestamptz, $9::jsonb
          WHERE $4::text IS NULL OR EXISTS (
            SELECT 1 FROM ${table(config, "test_plans")} WHERE id=$4 AND project_id=$2 AND deleted_at IS NULL
          )`
      : `UPDATE ${runs}
         SET name=$3, test_plan_id=$4, milestone_id=$5, status=$6, created_at=$7, context=$9::jsonb
         WHERE id=$1 AND project_id=$2 AND test_plan_id IS NOT DISTINCT FROM $4`;
    const written = await queryable.query(
      `WITH inserted AS (${header} RETURNING id)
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
        stringifyJson(run.cases),
        stringifyJson(run.context)
      ]
    );
    if (written.rowCount === 0) throw new Error("Cannot write test run snapshot");
  }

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
    create: (run) => writeSnapshot(run, true),
    async listRailTargets(projectId, sourceId, offset, limit) {
      // Locate the window using run lengths. Expanding every earlier test
      // on every batch would make large imports quadratic in the test count.
      const { rows } = await queryable.query<{ runId: number; testId: number; caseId: number }>(
        `WITH sizes AS (
           SELECT id,jsonb_array_length(context #> '{testRail,tests}') AS n
           FROM ${runs}
           WHERE project_id=$1 AND id=$2 || '-R' || (context #>> '{testRail,runId}')
         ), positions AS (
           SELECT id,n,sum(n) OVER (ORDER BY id COLLATE "C")-n AS start_at FROM sizes
         )
         SELECT r.context #> '{testRail,runId}' AS "runId", t.ref->'testId' AS "testId", t.ref->'caseId' AS "caseId"
         FROM positions p JOIN ${runs} r ON r.id=p.id
         CROSS JOIN LATERAL jsonb_array_elements(r.context #> '{testRail,tests}') WITH ORDINALITY AS t(ref,pos)
         WHERE p.start_at+p.n>$3::bigint AND p.start_at<$3::bigint+$4::bigint
           AND p.start_at+t.pos BETWEEN $3::bigint+1 AND $3::bigint+$4::bigint
         ORDER BY p.start_at,t.pos`,
        [projectId, sourceId, offset, limit]
      );
      return rows;
    },
    async listRailMilestones(projectId, sourceId) {
      const plans = table(config, "test_plans");
      const links = await queryable.query<{ planId: number; milestoneId: number }>(
        `SELECT testrail_import->'planId' AS "planId",testrail_import->'milestoneId' AS "milestoneId"
         FROM ${plans} WHERE project_id=$1 AND id=$2 || '-P' || (testrail_import->>'planId')
         AND deleted_at IS NULL AND testrail_import ? 'milestoneId'`,
        [projectId, sourceId]
      );
      const runLinks = await queryable.query<{
        runId: number;
        milestoneId: number;
        currentId?: string;
      }>(
        `SELECT r.context #> '{testRail,runId}' AS "runId", r.milestone_id AS "currentId",
           COALESCE(r.context #> '{testRail,milestoneId}', p.testrail_import->'milestoneId') AS "milestoneId"
         FROM ${runs} r LEFT JOIN ${plans} p ON p.project_id=r.project_id AND p.id=r.test_plan_id
           AND p.id=$2 || '-P' || (r.context #>> '{testRail,planId}') AND p.deleted_at IS NULL
         WHERE r.project_id=$1 AND r.id=$2 || '-R' || (r.context #>> '{testRail,runId}')
           AND (r.context #> '{testRail,milestoneId}' IS NOT NULL OR p.testrail_import ? 'milestoneId')
         ORDER BY r.id`,
        [projectId, sourceId]
      );
      return { plans: links.rows, runs: runLinks.rows };
    },
    async linkRailMilestone(projectId, runId, milestoneId, digest) {
      const changed = await queryable.query(
        `UPDATE ${runs} SET milestone_id=$3,context=jsonb_set(context,'{testRail,digest}',to_jsonb($4::text))
         WHERE project_id=$1 AND id=$2 AND context ? 'testRail' AND milestone_id IS NULL`,
        [projectId, runId, milestoneId, digest]
      );
      if (changed.rowCount !== 1) throw new Error("Cannot link TestRail milestone");
    },
    async listHistory(projectId, runId, testIds) {
      // One extra event signals that a complete import would exceed the run limit.
      const { rows } = await queryable.query<{ item: ManualResult }>(
        `SELECT h.item FROM ${runs} r JOIN ${history} h ON h.run_id=r.id
         WHERE r.project_id=$1 AND r.id=$2${testIds ? " AND h.item #>> '{testRail,testId}' = ANY($3::text[])" : ""} ORDER BY h.seq ASC LIMIT 50001`,
        testIds ? [projectId, runId, testIds.map(String)] : [projectId, runId]
      );
      return rows.map(({ item }) => item);
    },
    async saveImported(run, results, create) {
      const source = run.context?.testRail;
      const positions = new Map(run.cases.map(({ id }, index) => [id, index + 1]));
      if (
        !source ||
        !positions.size ||
        positions.size !== run.cases.length ||
        positions.size > 10000 ||
        results.length > 50000
      )
        throw new Error("Invalid imported test run");
      const seen = new Set<number>();
      const entries = results.map((item) => {
        const position = positions.get(item.caseId);
        const id = item.testRail?.resultId;
        if (
          !position ||
          item.kind === "legacy" ||
          item.files?.length ||
          !id ||
          !Number.isSafeInteger(id) ||
          id < 1 ||
          seen.has(id)
        )
          throw new Error("Invalid imported test result");
        seen.add(id);
        return { position, item };
      });

      // The caller holds the parent row lock in this transaction. Removing its
      // old positions cascades to results, so reject any local events or files.
      if (!create) {
        const removed = await queryable.query(
          `DELETE FROM ${cases} c USING ${runs} r
            WHERE c.run_id=r.id AND r.project_id=$1 AND r.id=$2
              AND r.context #>> '{testRail,sourceProjectId}' = $3
              AND r.context #>> '{testRail,runId}' = $4
              AND r.test_plan_id IS NOT DISTINCT FROM $5
              AND NOT EXISTS (
                SELECT 1 FROM ${history} h LEFT JOIN ${files} f ON f.result_seq=h.seq
                WHERE h.run_id=$2 AND (h.item #>> '{testRail,resultId}' IS NULL OR f.id IS NOT NULL)
              )`,
          [
            run.projectId,
            run.id,
            String(source.sourceProjectId),
            String(source.runId),
            run.testPlanId ?? null
          ]
        );
        if (!removed.rowCount) throw new Error("Conflicting test run history");
      }
      await writeSnapshot(run, create);
      if (!entries.length) return;
      // Snapshot positions come from the same ordered case list. Assign seq in
      // input order without performing a case lookup per attempt.
      const saved = await queryable.query(
        `INSERT INTO ${history}(run_id,position,item)
         SELECT r.id, (event.data->>'position')::integer, event.data->'item'
         FROM ${runs} r CROSS JOIN jsonb_array_elements($3::jsonb) WITH ORDINALITY AS event(data,ordinal)
         WHERE r.project_id=$1 AND r.id=$2 ORDER BY event.ordinal`,
        [run.projectId, run.id, stringifyJson(entries)]
      );
      if (saved.rowCount !== entries.length) throw new Error("Incomplete test run history");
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
