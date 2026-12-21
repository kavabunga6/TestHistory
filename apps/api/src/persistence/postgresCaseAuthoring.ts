import type { TestRailField } from "@testhistory/contracts";
import type {
  CaseAuthoringRepository,
  CaseCoverageChange,
  CaseLibraryItem,
  CaseRevision,
  CaseRevisionInfo
} from "@testhistory/domain";
import { validateRailFields } from "../railInventory.js";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import { stringifyJson, table } from "./postgresRepositoryHelpers.js";

export const caseWorkspaceMigration = {
  id: "202612160007_case_library_revisions",
  phase: "schema",
  description: "Project step and template library and append-only case edit snapshots.",
  sql: `
CREATE TABLE IF NOT EXISTS case_library (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL,
  item jsonb NOT NULL,
  PRIMARY KEY (project_id,id)
);
CREATE TABLE IF NOT EXISTS case_revisions (
  seq bigserial PRIMARY KEY,
  id text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  case_id text NOT NULL,
  info jsonb NOT NULL,
  snapshot jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS case_revisions_case_idx ON case_revisions(project_id, case_id, seq DESC);
`
} as const;

export function createCaseAuthoringRepository(
  db: PostgresQueryable,
  config: PostgresPersistenceConfig
): CaseAuthoringRepository {
  const library = table(config, "case_library"),
    railFields = table(config, "testrail_fields"),
    revisions = table(config, "case_revisions");
  return {
    async listFolderSets(projectId) {
      const { rows } = await db.query<{ sourceId: string; paths: string[] }>(
        `SELECT source_id AS "sourceId", paths FROM ${table(config, "case_folder_sets")} WHERE project_id=$1`,
        [projectId]
      );
      return rows;
    },
    async saveFolderSet(projectId, sourceId, paths) {
      await db.query(
        `INSERT INTO ${table(config, "case_folder_sets")}(project_id,source_id,paths) VALUES ($1,$2,$3::text[])
          ON CONFLICT (project_id,source_id) DO UPDATE SET paths=EXCLUDED.paths`,
        [projectId, sourceId, paths]
      );
    },
    async listRailFields(projectId) {
      const { rows } = await db.query<{ item: TestRailField }>(
        `SELECT item FROM ${railFields} WHERE project_id=$1 ORDER BY id`,
        [projectId]
      );
      return rows.map(({ item }) => item);
    },
    async saveRailFields(items) {
      if (!items.length) return;
      validateRailFields(items);
      const saved = await db.query(
        `INSERT INTO ${railFields}(project_id,id,source_project_id,field_id,item)
         SELECT $1,d.data->>'id',$2,(d.data->>'fieldId')::bigint,d.data
         FROM jsonb_array_elements($3::jsonb) AS d(data)
         ORDER BY d.data->>'id'
         ON CONFLICT (id) DO UPDATE SET item=EXCLUDED.item`,
        [items[0]!.projectId, items[0]!.sourceProjectId, stringifyJson(items)]
      );
      if (saved.rowCount !== items.length) throw new Error("TestRail field identity conflict");
    },
    async listLibrary(projectId) {
      const { rows } = await db.query<{ item: CaseLibraryItem }>(
        `SELECT item FROM ${library} WHERE project_id=$1 ORDER BY item->>'updatedAt' DESC, id`,
        [projectId]
      );
      return rows.map(({ item }) => item);
    },
    async saveLibrary(item, expectedUpdatedAt) {
      const params = [item.projectId, item.id, stringifyJson(item)];
      const saved =
        typeof expectedUpdatedAt === "string"
          ? await db.query(
              `UPDATE ${library} SET item=$3::jsonb
           WHERE project_id=$1 AND id=$2 AND item->>'updatedAt'=$4`,
              [...params, expectedUpdatedAt]
            )
          : await db.query(
              `INSERT INTO ${library}(project_id,id,item) VALUES ($1,$2,$3::jsonb)
           ON CONFLICT (project_id,id) DO ${expectedUpdatedAt === null ? "NOTHING" : "UPDATE SET item=EXCLUDED.item"}`,
              params
            );
      if (expectedUpdatedAt !== undefined && saved.rowCount !== 1)
        throw new Error("Library version conflict");
    },
    async hasRevisions(projectId, caseId) {
      const { rows } = await db.query(
        `SELECT 1 FROM ${revisions} WHERE project_id=$1 AND case_id=$2 LIMIT 1`,
        [projectId, caseId]
      );
      return rows.length > 0;
    },
    async listCoverageChanges(projectId, since, fields = []) {
      // Collapse old and same-day edits before reading potentially large JSON snapshots.
      const projection = fields.length
        ? `, coalesce((SELECT jsonb_object_agg(f.key, r.snapshot->f.key)
                      FROM unnest($3::text[]) AS f(key) WHERE r.snapshot ? f.key), '{}'::jsonb) AS metadata`
        : "";
      const { rows } = await db.query<CaseCoverageChange>(
        `WITH latest AS (
           SELECT r.case_id, GREATEST(left(r.info->>'createdAt', 10), $2::text) AS day,
                  max(r.seq) AS seq
             FROM ${revisions} r
             JOIN ${table(config, "test_cases")} t
               ON t.id = r.case_id AND t.project_id = r.project_id AND t.manual AND t.deleted_at IS NULL
            WHERE r.project_id = $1
            GROUP BY r.case_id, day
         )
         SELECT latest.case_id AS "testCaseId", latest.day AS date,
                coalesce(r.snapshot->>'workflowStatus', 'active') NOT IN ('archived', 'deprecated') AS "current",
                CASE WHEN jsonb_typeof(r.snapshot->'automationIds') = 'array'
                     THEN jsonb_array_length(r.snapshot->'automationIds') > 0
                     ELSE coalesce(r.snapshot->>'automationId', '') <> '' END AS linked${projection}
           FROM latest JOIN ${revisions} r ON r.seq = latest.seq
          ORDER BY latest.day`,
        fields.length ? [projectId, since, fields] : [projectId, since]
      );
      return rows;
    },
    async listRevisions(projectId, caseId) {
      const { rows } = await db.query<{ info: CaseRevisionInfo }>(
        `SELECT info FROM ${revisions}
      WHERE project_id=$1 AND case_id=$2 ORDER BY seq DESC`,
        [projectId, caseId]
      );
      return rows.map(({ info }) => info);
    },
    async getRevision(projectId, caseId, id) {
      const { rows } = await db.query<{
        info: CaseRevisionInfo;
        snapshot: CaseRevision["snapshot"];
      }>(
        `SELECT info,snapshot FROM ${revisions}
      WHERE project_id=$1 AND case_id=$2 AND id=$3`,
        [projectId, caseId, id]
      );
      const row = rows[0];
      return row ? { ...row.info, snapshot: row.snapshot } : undefined;
    },
    async appendRevisions(items) {
      for (const { snapshot, ...info } of items) {
        await db.query(
          `INSERT INTO ${revisions}(id,project_id,case_id,info,snapshot) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)`,
          [info.id, info.projectId, info.testCaseId, stringifyJson(info), stringifyJson(snapshot)]
        );
      }
    }
  };
}
