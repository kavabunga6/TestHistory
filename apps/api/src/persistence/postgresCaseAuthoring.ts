import type {
  CaseAuthoringRepository,
  CaseLibraryItem,
  CaseRevision,
  CaseRevisionInfo
} from "@testhistory/domain";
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
    revisions = table(config, "case_revisions");
  return {
    async listLibrary(projectId) {
      const { rows } = await db.query<{ item: CaseLibraryItem }>(
        `SELECT item FROM ${library} WHERE project_id=$1 ORDER BY item->>'updatedAt' DESC, id`,
        [projectId]
      );
      return rows.map(({ item }) => item);
    },
    async saveLibrary(item) {
      await db.query(
        `INSERT INTO ${library}(project_id,id,item) VALUES ($1,$2,$3::jsonb)
     ON CONFLICT (project_id,id) DO UPDATE SET item=EXCLUDED.item`,
        [item.projectId, item.id, stringifyJson(item)]
      );
    },
    async hasRevisions(projectId, caseId) {
      const { rows } = await db.query(
        `SELECT 1 FROM ${revisions} WHERE project_id=$1 AND case_id=$2 LIMIT 1`,
        [projectId, caseId]
      );
      return rows.length > 0;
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
