import type {
  ConfigurationGroup,
  ManualResult,
  RailFile,
  RailUser,
  SuiteBaseline,
  TestInventoryRepository,
  TestSuite
} from "@testhistory/domain";
import { matchesRailFile, validateRailUsers } from "../railInventory.js";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import { stringifyJson, table } from "./postgresRepositoryHelpers.js";

export const inventoryMigration = {
  id: "202612200001_test_inventory",
  phase: "schema",
  description: "Suites, baselines, run configurations and append-only manual result history.",
  sql: `
CREATE TABLE test_suites (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL, item jsonb NOT NULL,
  PRIMARY KEY (project_id,id)
);
CREATE TABLE test_configuration_groups (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  id text NOT NULL, item jsonb NOT NULL,
  PRIMARY KEY (project_id,id)
);
CREATE TABLE suite_baselines (
  project_id uuid NOT NULL, id text NOT NULL, suite_id text NOT NULL,
  item jsonb NOT NULL, cases jsonb NOT NULL,
  PRIMARY KEY (project_id,id),
  FOREIGN KEY(project_id,suite_id) REFERENCES test_suites(project_id,id) ON DELETE CASCADE
);
CREATE INDEX suite_baselines_lookup ON suite_baselines(project_id,suite_id);
ALTER TABLE test_runs ADD COLUMN context jsonb;
ALTER TABLE test_run_cases DROP CONSTRAINT test_run_cases_result_check;
ALTER TABLE test_run_cases ADD CONSTRAINT test_run_cases_result_check
  CHECK(result IN ('untested','passed','failed','blocked','skipped','retest'));
CREATE TABLE test_run_results (
  seq bigserial PRIMARY KEY,
  run_id text NOT NULL, position integer NOT NULL, item jsonb NOT NULL,
  FOREIGN KEY(run_id,position) REFERENCES test_run_cases(run_id,position) ON DELETE CASCADE
);
CREATE INDEX test_run_results_lookup ON test_run_results(run_id,position,seq DESC);
CREATE TABLE test_run_result_files (
  id text PRIMARY KEY, result_seq bigint NOT NULL REFERENCES test_run_results(seq) ON DELETE CASCADE,
  content bytea NOT NULL
);
CREATE INDEX test_run_files_result ON test_run_result_files(result_seq);
`
} as const;

export function createPostgresInventory(
  db: PostgresQueryable,
  config: PostgresPersistenceConfig
): TestInventoryRepository {
  const groups = table(config, "test_configuration_groups"),
    suites = table(config, "test_suites"),
    baselines = table(config, "suite_baselines"),
    results = table(config, "test_run_results"),
    files = table(config, "test_run_result_files"),
    railUsers = table(config, "testrail_users"),
    railFiles = table(config, "testrail_result_files"),
    runs = table(config, "test_runs"),
    cases = table(config, "test_run_cases");
  async function list<T>(relation: string, projectId: string) {
    const { rows } = await db.query<{ item: T }>(
      `SELECT item FROM ${relation} WHERE project_id=$1 ORDER BY item->>'createdAt',id`,
      [projectId]
    );
    return rows.map((r) => r.item);
  }
  async function insert(relation: string, value: TestSuite | ConfigurationGroup) {
    await db.query(`INSERT INTO ${relation}(project_id,id,item) VALUES ($1,$2,$3::jsonb)`, [
      value.projectId,
      value.id,
      stringifyJson(value)
    ]);
  }
  return {
    async listRailUsers(projectId) {
      const { rows } = await db.query<{ item: RailUser }>(
        `SELECT item FROM ${railUsers} WHERE project_id=$1 ORDER BY id`,
        [projectId]
      );
      return rows.map(({ item }) => item);
    },
    async saveRailUsers(items) {
      if (!items.length) return;
      validateRailUsers(items);
      const saved = await db.query(
        `INSERT INTO ${railUsers} AS existing (project_id,id,item)
         SELECT $1, entry.data->>'id', entry.data FROM jsonb_array_elements($2::jsonb) AS entry(data)
         ORDER BY entry.data->>'id'
         ON CONFLICT (id) DO UPDATE SET item=EXCLUDED.item
         WHERE existing.project_id=EXCLUDED.project_id
           AND existing.item->>'sourceProjectId'=EXCLUDED.item->>'sourceProjectId'
           AND existing.item->>'userId'=EXCLUDED.item->>'userId'`,
        [items[0]!.projectId, stringifyJson(items)]
      );
      if (saved.rowCount !== items.length) throw new Error("TestRail user identity conflict");
    },
    async listRailFiles(projectId, runId, resultIds) {
      const byResult = Array.isArray(resultIds);
      const ids = byResult ? resultIds.map(String) : resultIds?.ids;
      if (ids?.length === 0) return [];
      const { rows } = await db.query<{ item: RailFile }>(
        `SELECT f.item FROM ${railFiles} f JOIN ${runs} r ON r.id=f.run_id
         WHERE r.project_id=$1 AND f.run_id=$2
         ${byResult ? "AND f.item->>'resultId'=ANY($3::text[])" : ids ? "AND f.id=ANY($3::text[])" : ""}
         ORDER BY f.id`,
        ids ? [projectId, runId, ids] : [projectId, runId]
      );
      return rows.map(({ item }) => item);
    },
    async saveRailFile(file, body) {
      if (!matchesRailFile(file, body)) throw new Error("Invalid TestRail attachment");
      const saved = await db.query(
        `INSERT INTO ${railFiles} AS existing (id,run_id,item,content)
         SELECT $3,r.id,$4::jsonb,$5::bytea
         FROM ${runs} r JOIN ${results} h ON r.id=h.run_id
         WHERE r.project_id=$1 AND r.id=$2 AND h.item ? 'testRail'
           AND h.item #>> '{testRail,resultId}'=$6 AND h.item #>> '{testRail,testId}'=$7
         ON CONFLICT (id) DO UPDATE SET item=EXCLUDED.item, content=EXCLUDED.content
         WHERE existing.run_id=EXCLUDED.run_id
           AND existing.item->>'attachmentId'=EXCLUDED.item->>'attachmentId'
           AND existing.item->>'resultId'=EXCLUDED.item->>'resultId'
           AND existing.item->>'testId'=EXCLUDED.item->>'testId'`,
        [
          file.projectId,
          file.runId,
          file.id,
          stringifyJson(file),
          Buffer.from(body),
          String(file.resultId),
          String(file.testId)
        ]
      );
      if (saved.rowCount !== 1) throw new Error("TestRail attachment identity conflict");
    },
    listGroups: (projectId) => list<ConfigurationGroup>(groups, projectId),
    addGroup: (value) => insert(groups, value),
    listSuites: (projectId) => list<TestSuite>(suites, projectId),
    addSuite: (value) => insert(suites, value),
    async findSuite(projectId, id) {
      const { rows } = await db.query<{ item: TestSuite }>(
        `SELECT item FROM ${suites} WHERE project_id=$1 AND id=$2`,
        [projectId, id]
      );
      return rows[0]?.item;
    },
    async addBaseline({ cases: snapshot, ...value }) {
      await db.query(
        `INSERT INTO ${baselines}(project_id,id,suite_id,item,cases) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)`,
        [value.projectId, value.id, value.suiteId, stringifyJson(value), stringifyJson(snapshot)]
      );
    },
    async listBaselines(projectId, suiteId) {
      const { rows } = await db.query<{ item: Omit<SuiteBaseline, "cases"> }>(
        `SELECT item FROM ${baselines} WHERE project_id=$1 AND suite_id=$2 ORDER BY item->>'createdAt',id`,
        [projectId, suiteId]
      );
      return rows.map((r) => r.item);
    },
    async findBaseline(projectId, id) {
      const { rows } = await db.query<{ item: SuiteBaseline }>(
        `SELECT item || jsonb_build_object('cases',cases) AS item FROM ${baselines} WHERE project_id=$1 AND id=$2`,
        [projectId, id]
      );
      return rows[0]?.item;
    },
    async listResults(projectId, runId, caseId, limit, offset) {
      const { rows } = await db.query<{ item: ManualResult }>(
        `SELECT h.item FROM ${runs} r JOIN ${cases} c ON r.id=c.run_id
       JOIN ${results} h ON h.run_id=c.run_id AND h.position=c.position
       WHERE r.project_id=$1 AND r.id=$2 AND c.case_id=$3 ORDER BY h.seq DESC LIMIT $4 OFFSET $5`,
        [projectId, runId, caseId, limit, offset]
      );
      return rows.map((r) => r.item);
    },
    async appendResults(projectId, runId, items, bodies) {
      for (const item of items) {
        const { rows } = await db.query<{ seq: string }>(
          `INSERT INTO ${results}(run_id,position,item)
          SELECT r.id,c.position,$4::jsonb FROM ${runs} r JOIN ${cases} c ON r.id=c.run_id
          WHERE r.project_id=$1 AND r.id=$2 AND c.case_id=$3 RETURNING seq`,
          [projectId, runId, item.caseId, stringifyJson(item)]
        );
        if (rows.length !== 1) throw new Error("Missing or ambiguous run case");
        for (const file of item.files ?? []) {
          await db.query(
            `INSERT INTO ${files}(id,result_seq,content) VALUES ($1,$2,decode($3,'base64'))`,
            [file.id, rows[0]!.seq, bodies.get(file.id)]
          );
        }
      }
    },
    async readFile(projectId, runId, id) {
      const { rows } = await db.query<{ content: Buffer; item: RailFile | null }>(
        `SELECT f.content, NULL::jsonb AS item FROM ${files} f JOIN ${results} h ON h.seq=f.result_seq
         JOIN ${runs} r ON r.id=h.run_id WHERE r.project_id=$1 AND r.id=$2 AND f.id=$3
         UNION ALL
         SELECT f.content, f.item FROM ${railFiles} f JOIN ${runs} r ON r.id=f.run_id
         WHERE r.project_id=$1 AND r.id=$2 AND f.id=$3`,
        [projectId, runId, id]
      );
      if (rows.length !== 1) return undefined;
      const { item, content } = rows[0]!;
      if (
        item &&
        (item.id !== id ||
          item.runId !== runId ||
          item.projectId !== projectId ||
          !matchesRailFile(item, content))
      )
        return undefined;
      return Buffer.from(content).toString("base64");
    }
  };
}
