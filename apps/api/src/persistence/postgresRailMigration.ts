import type { TestRailAsset } from "@testhistory/contracts";
import type {
  ConfigurationGroup,
  RailJobRecord,
  RailMigrationRepository,
  TestSuite
} from "@testhistory/domain";
import {
  matchesBlob,
  validateAssetWrite,
  validateInventoryId,
  validateJobWrite,
  validateLeaseQuery
} from "../railMigrationStorage.js";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import { stringifyJson, table } from "./postgresRepositoryHelpers.js";

export const railJobsMigration = {
  id: "202612210001_testrail_jobs",
  phase: "schema",
  description: "Persist TestRail migration checkpoints, progress, issues and archived source data.",
  sql: `
CREATE TABLE IF NOT EXISTS testrail_jobs (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL,
  updated_at timestamptz NOT NULL,
  entry jsonb NOT NULL,
  PRIMARY KEY (project_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS testrail_jobs_running
  ON testrail_jobs(project_id) WHERE entry #>> '{job,status}' = 'running';
CREATE INDEX IF NOT EXISTS testrail_jobs_recency ON testrail_jobs(project_id,updated_at DESC,id);

CREATE TABLE IF NOT EXISTS testrail_assets (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL,
  source_id text NOT NULL,
  kind text NOT NULL,
  owner_id text,
  item jsonb NOT NULL,
  content bytea,
  PRIMARY KEY (project_id,id),
  CONSTRAINT testrail_asset_identity CHECK (
    source_id = item->>'sourceId' AND kind = item->>'kind'
    AND owner_id IS NOT DISTINCT FROM (item->>'ownerId')
    AND id = source_id || '-' || kind || '-' || (item->>'sourceKey')
  )
);
CREATE INDEX IF NOT EXISTS testrail_assets_kind ON testrail_assets(project_id,source_id,kind,id);
CREATE INDEX IF NOT EXISTS testrail_assets_owner ON testrail_assets(project_id,owner_id,id);
`
} as const;

export function createPostgresRailMigration(
  db: PostgresQueryable,
  config: PostgresPersistenceConfig
): RailMigrationRepository {
  const jobs = table(config, "testrail_jobs");
  const assets = table(config, "testrail_assets");
  const suites = table(config, "test_suites");
  const groups = table(config, "test_configuration_groups");
  const baselines = table(config, "suite_baselines");
  const runs = table(config, "test_runs");

  async function save(items: TestRailAsset[], body?: Uint8Array) {
    if (!items.length) return;
    validateAssetWrite(items, body);
    // Keep the identity columns immutable. The check constraint rejects an
    // ownership change atomically, including all other rows in this batch.
    try {
      await db.query(
        `INSERT INTO ${assets}(project_id,id,source_id,kind,owner_id,item,content)
         SELECT $1,asset->>'id',asset->>'sourceId',asset->>'kind',asset->>'ownerId',asset,$3::bytea
         FROM jsonb_array_elements($2::jsonb) AS entries(asset)
         ORDER BY asset->>'id'
         ON CONFLICT(project_id,id) DO UPDATE SET item=EXCLUDED.item, content=EXCLUDED.content`,
        [items[0]!.projectId, stringifyJson(items), body === undefined ? null : Buffer.from(body)]
      );
    } catch (error) {
      if ((error as { code?: string }).code === "23514")
        throw new Error("TestRail asset identity conflict");
      throw error;
    }
  }

  async function upsert(relation: string, item: TestSuite | ConfigurationGroup) {
    validateInventoryId(item.id);
    await db.query(
      `INSERT INTO ${relation}(project_id,id,item) VALUES($1,$2,$3::jsonb)
       ON CONFLICT(project_id,id) DO UPDATE SET item=EXCLUDED.item`,
      [item.projectId, item.id, stringifyJson(item)]
    );
  }

  return {
    async listJobs(projectId, limit) {
      const { rows } = await db.query<{ entry: RailJobRecord }>(
        `SELECT entry FROM ${jobs} WHERE project_id=$1 ORDER BY updated_at DESC,id COLLATE "C" LIMIT $2`,
        [projectId, limit ?? null]
      );
      return rows.map(({ entry }) => entry);
    },
    async listExpiredJobs(before, limit) {
      validateLeaseQuery(before, limit);
      if (!limit) return [];
      // Match the partial index predicate verbatim. Claiming a returned
      // checkpoint still requires saveJob with the observed version.
      const { rows } = await db.query<{ entry: RailJobRecord }>(
        `SELECT entry FROM ${jobs}
         WHERE entry #>> '{job,status}' = 'running'
           AND COALESCE(NULLIF(entry->>'leaseUntil','')::timestamptz, '-infinity') <= $1::timestamptz
         ORDER BY NULLIF(entry->>'leaseUntil','')::timestamptz NULLS FIRST, id COLLATE "C", project_id
         LIMIT $2`,
        [before, limit]
      );
      return rows.map(({ entry }) => entry);
    },
    async findJob(projectId, id) {
      const { rows } = await db.query<{ entry: RailJobRecord }>(
        `SELECT entry FROM ${jobs} WHERE project_id=$1 AND id=$2`,
        [projectId, id]
      );
      return rows[0]?.entry;
    },
    async saveJob(value, expected) {
      validateJobWrite(value, expected);
      const { job } = value;
      const params = [job.projectId, job.id, job.updatedAt, stringifyJson(value)];
      try {
        const result =
          expected === null
            ? await db.query(
                `INSERT INTO ${jobs}(project_id,id,updated_at,entry) VALUES ($1,$2,$3,$4::jsonb)
             ON CONFLICT DO NOTHING`,
                params
              )
            : await db.query(
                `UPDATE ${jobs} SET updated_at=$3,entry=$4::jsonb
             WHERE project_id=$1 AND id=$2 AND entry->>'version'=$5::text AND entry->>'sourceId'=$6`,
                [...params, expected, value.sourceId]
              );
        if (result.rowCount !== 1) throw new Error("Job version conflict");
      } catch (error) {
        // A paused job can lose the running slot to another process on resume.
        if ((error as { code?: string }).code === "23505") throw new Error("Job version conflict");
        throw error;
      }
    },
    async listAssets(projectId, filter, offset, limit) {
      const { rows } = await db.query<{ item: TestRailAsset }>(
        `SELECT item FROM ${assets} WHERE project_id=$1
         AND ($2::text IS NULL OR source_id=$2) AND ($3::text IS NULL OR kind=$3)
         AND ($4::text IS NULL OR owner_id=$4) ORDER BY id COLLATE "C" OFFSET $5 LIMIT $6`,
        [
          projectId,
          filter.sourceId ?? null,
          filter.kind ?? null,
          filter.ownerId ?? null,
          offset,
          limit
        ]
      );
      return rows.map(({ item }) => item);
    },
    async findAsset(projectId, id) {
      const { rows } = await db.query<{ item: TestRailAsset }>(
        `SELECT item FROM ${assets} WHERE project_id=$1 AND id=$2`,
        [projectId, id]
      );
      return rows[0]?.item;
    },
    async findAssets(projectId, ids) {
      if (!ids.length) return [];
      const { rows } = await db.query<{ item: TestRailAsset }>(
        `SELECT item FROM ${assets} WHERE project_id=$1 AND id=ANY($2::text[]) ORDER BY id COLLATE "C"`,
        [projectId, ids]
      );
      return rows.map(({ item }) => item);
    },
    saveAssets: (items) => save(items),
    saveBlob: (item, body) => save([item], body),
    async readBlob(projectId, id) {
      const { rows } = await db.query<{ item: TestRailAsset; content: Buffer }>(
        `SELECT item,content FROM ${assets} WHERE project_id=$1 AND id=$2 AND content IS NOT NULL`,
        [projectId, id]
      );
      const row = rows[0];
      return row && matchesBlob(row.item, row.content) ? row.content : undefined;
    },
    upsertSuite: (item) => upsert(suites, item),
    upsertGroup: (item) => upsert(groups, item),
    async upsertBaseline({ cases, ...item }) {
      validateInventoryId(item.id);
      await db.query(
        `INSERT INTO ${baselines}(project_id,id,suite_id,item,cases) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)
         ON CONFLICT(project_id,id) DO UPDATE SET suite_id=EXCLUDED.suite_id,item=EXCLUDED.item,cases=EXCLUDED.cases`,
        [item.projectId, item.id, item.suiteId, stringifyJson(item), stringifyJson(cases)]
      );
    },
    async linkRun(projectId, id, context) {
      const { rowCount } = await db.query(
        `UPDATE ${runs} SET context=$3::jsonb WHERE project_id=$1 AND id=$2
         AND context #>> '{testRail,runId}'=$4 AND context #>> '{testRail,sourceProjectId}'=$5`,
        [
          projectId,
          id,
          stringifyJson(context),
          context.testRail?.runId,
          context.testRail?.sourceProjectId
        ]
      );
      if (rowCount !== 1) throw new Error("TestRail run identity conflict");
    }
  };
}
