import type { NormalizedTestResult } from "@testhistory/contracts";
import type {
  PersistentArtifact,
  PersistentLaunch,
  PersistentProject,
  PersistentTestCase,
  PersistentTestCaseHistoryVersion,
  PersistentUploadJob,
  PersistentUploadSession,
  TestCaseFile
} from "@testhistory/domain";
import type { PostgresPersistenceConfig, PostgresQueryable } from "./postgres.js";
import {
  artifactSelect,
  table,
  toIso,
  toLaunchFields,
  toNormalizedResult,
  toPersistentArtifact,
  toPersistentProject,
  toPersistentTestCase,
  toPersistentUploadChunk,
  toPersistentUploadJob,
  toPersistentUploadSession,
  toPersistentUploadSessionFile
} from "./postgresRepositoryHelpers.js";
import type {
  ArtifactRow,
  LaunchRow,
  ProjectRow,
  StartupHistoryRow,
  StartupResultRow,
  TestCaseRow,
  UploadJobRow,
  UploadSessionChunkRow,
  UploadSessionFileRow,
  UploadSessionRow
} from "./postgresRows.js";

type SessionFile = PersistentUploadSession["files"][number];
type History = Pick<
  PersistentTestCaseHistoryVersion,
  "launchId" | "resultUuid" | "status" | "seenAt" | "historyId"
>;

// Keep the runtime independent of SQL row types. Parents arrive before children.
export type StartupProjection = {
  project(value: PersistentProject): void;
  launch(value: Omit<PersistentLaunch, "resultCount">): void;
  result(launchId: string, value: NormalizedTestResult): void;
  job(value: PersistentUploadJob): void;
  session(value: PersistentUploadSession): void;
  file(sessionId: string, value: SessionFile): void;
  chunk(sessionId: string, path: string, value: SessionFile["chunks"][number]): void;
  testCase(value: PersistentTestCase): void;
  caseFile(testCaseId: string, value: TestCaseFile): void;
  history(testCaseId: string, value: History): void;
  artifact(value: PersistentArtifact): void;
};

const batchSize = 256;

// One forward-only cursor per relation. The enclosing repeatable-read transaction
// fixes the set of rows and closes any outstanding cursor on rollback.
async function scan<Row extends Record<string, unknown>>(
  client: PostgresQueryable,
  sql: string,
  accept: (row: Row) => void
): Promise<boolean> {
  await client.query(`DECLARE startup_rows NO SCROLL CURSOR FOR ${sql}`);
  let any = false;
  for (;;) {
    const { rows } = await client.query<Row>(`FETCH FORWARD ${batchSize} FROM startup_rows`);
    for (const row of rows) accept(row);
    if (rows.length) any = true;
    if (rows.length < batchSize) break;
  }
  await client.query("CLOSE startup_rows");
  return any;
}

export async function readStartupProjection(
  client: PostgresQueryable,
  config: PostgresPersistenceConfig,
  sink: StartupProjection
): Promise<void> {
  const projects = await scan<ProjectRow>(
    client,
    `SELECT p.* FROM ${table(config, "projects")} p
     WHERE p.deleted_at IS NULL ORDER BY p.created_at, p.id`,
    (row) => sink.project(toPersistentProject(row))
  );
  if (projects) {
    await readLaunches(client, config, sink);
    await readCases(client, config, sink);
  }
  // Artifact retention also applies to rows whose launch was soft-deleted.
  await scan<ArtifactRow>(
    client,
    `${artifactSelect(config)} WHERE deleted_at IS NULL ORDER BY created_at DESC, id`,
    (row) => sink.artifact(toPersistentArtifact(row))
  );
}

async function readLaunches(
  client: PostgresQueryable,
  config: PostgresPersistenceConfig,
  sink: StartupProjection
) {
  const project = `JOIN ${table(config, "projects")} p ON p.id = l.project_id AND p.deleted_at IS NULL`;
  const order = "p.created_at, p.id, l.created_at DESC, l.id";
  const launches = await scan<Omit<LaunchRow, "result_count">>(
    client,
    `SELECT l.* FROM ${table(config, "launches")} l ${project}
     WHERE l.deleted_at IS NULL ORDER BY ${order}`,
    (row) => sink.launch(toLaunchFields(row))
  );
  if (!launches) return;

  const launch = `JOIN ${table(config, "launches")} l ON l.id = item.launch_id AND l.deleted_at IS NULL
                  ${project}`;
  await scan<StartupResultRow>(
    client,
    `SELECT item.launch_id, item.result_uuid, item.history_id, item.test_case_id,
            item.full_name, item.name, item.status, item.duration_ms, item.labels,
            item.parameters, item.attachments, item.steps, item.raw
     FROM ${table(config, "launch_results")} item ${launch}
     WHERE item.deleted_at IS NULL
     ORDER BY item.launch_id, item.created_at, item.id`,
    (row) => sink.result(row.launch_id, toNormalizedResult(row))
  );
  const byLaunch = `${launch} WHERE item.deleted_at IS NULL
                    ORDER BY ${order}, item.created_at DESC, item.id`;
  await scan<UploadJobRow>(
    client,
    `SELECT item.* FROM ${table(config, "upload_jobs")} item ${byLaunch}`,
    (row) => sink.job(toPersistentUploadJob(row))
  );
  const sessions = await scan<UploadSessionRow>(
    client,
    `SELECT item.* FROM ${table(config, "upload_sessions")} item ${byLaunch}`,
    (row) => sink.session(toPersistentUploadSession(row, []))
  );
  if (!sessions) return;

  const session = `JOIN ${table(config, "upload_sessions")} item
                   ON item.id = f.upload_session_id AND item.deleted_at IS NULL ${launch}`;
  const files = await scan<UploadSessionFileRow>(
    client,
    `SELECT f.* FROM ${table(config, "upload_session_files")} f ${session}
     ORDER BY f.upload_session_id, f.created_at, f.path`,
    (row) => sink.file(row.upload_session_id, toPersistentUploadSessionFile(row, []))
  );
  if (!files) return;

  await scan<UploadSessionChunkRow & { upload_session_id: string; path: string }>(
    client,
    `SELECT c.*, f.upload_session_id, f.path FROM ${table(config, "upload_session_chunks")} c
     JOIN ${table(config, "upload_session_files")} f ON f.id = c.upload_session_file_id ${session}
     ORDER BY c.upload_session_file_id, c.chunk_index`,
    (row) => sink.chunk(row.upload_session_id, row.path, toPersistentUploadChunk(row))
  );
}

async function readCases(
  client: PostgresQueryable,
  config: PostgresPersistenceConfig,
  sink: StartupProjection
) {
  const project = `JOIN ${table(config, "projects")} p ON p.id = t.project_id AND p.deleted_at IS NULL`;
  const cases = await scan<Omit<TestCaseRow, "case_files">>(
    client,
    `SELECT t.* FROM ${table(config, "test_cases")} t ${project}
     WHERE t.deleted_at IS NULL ORDER BY p.created_at, p.id, t.name, t.id`,
    (row) => sink.testCase(toPersistentTestCase({ ...row, case_files: null }))
  );
  if (!cases) return;

  const testCase = `JOIN ${table(config, "test_cases")} t
                    ON t.id = item.test_case_id AND t.deleted_at IS NULL ${project}`;
  await scan<{ test_case_id: string; file: TestCaseFile }>(
    client,
    `SELECT item.test_case_id, jsonb_strip_nulls(jsonb_build_object(
       'id', item.id, 'name', item.name, 'mediaType', item.media_type,
       'size', octet_length(item.content), 'stepIndex', item.step_index
     )) AS file FROM ${table(config, "test_case_files")} item ${testCase}
     WHERE item.project_id = t.project_id ORDER BY item.test_case_id, item.position`,
    (row) => sink.caseFile(row.test_case_id, row.file)
  );
  // Attempt parameters, status details and timing remain repository reads.
  await scan<StartupHistoryRow>(
    client,
    `SELECT item.test_case_id, item.launch_id, item.result_uuid, item.status, item.seen_at, item.history_id
     FROM ${table(config, "test_case_history_versions")} item ${testCase}
     WHERE item.deleted_at IS NULL
     ORDER BY item.test_case_id, item.seen_at, item.attempt_index, item.id`,
    (row) =>
      sink.history(row.test_case_id, {
        launchId: row.launch_id,
        resultUuid: row.result_uuid,
        status: row.status,
        seenAt: toIso(row.seen_at),
        ...(row.history_id !== null ? { historyId: row.history_id } : {})
      })
  );
}
