import pg from "pg";
import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { schemaMigrations } from "../persistence/migrations.js";
import type { PostgresPersistenceConfig } from "../persistence/postgres.js";
import { quoteIdentifier, table } from "../persistence/postgresRepositoryHelpers.js";
import { privateScratch, type Archive } from "./backupArchive.js";
import type { ObjectReferences } from "./backupObjects.js";
import { check } from "./snapshotReferences.js";

// This list comes exclusively from versioned application migrations, in dependency order.
// A backup never supplies SQL, schema objects or identifiers to execute.
export const backupTables = [
  ...new Set(
    schemaMigrations.flatMap((migration) =>
      Array.from(
        migration.sql.matchAll(/\bCREATE TABLE (?:IF NOT EXISTS )?([a-z0-9_]+)\s*\(/gi),
        (match) => match[1]!
      )
    )
  )
];
const serialTables = ["case_revisions", "test_run_results"];
const binaryTables = new Set([
  "test_run_result_files",
  "testrail_result_files",
  "testrail_assets",
  "test_case_files"
]);

async function transaction<T>(
  config: PostgresPersistenceConfig,
  mode: "read" | "drill" | "restore",
  fn: (client: pg.Client) => Promise<T>,
  beforeCommit?: () => void
) {
  const client = new pg.Client({
    connectionString: config.connectionString,
    ...(config.requireSsl ? { ssl: true } : {}),
    connectionTimeoutMillis: 10000,
    statement_timeout: 120000,
    query_timeout: 125000,
    idle_in_transaction_session_timeout: 600000,
    application_name: "testhistory-backup"
  });
  // A pg client can emit an out-of-band error while an archive stream is active.
  // Never publish that transaction, or let a disconnect terminate the API process.
  let disconnected = false;
  client.on("error", () => {
    disconnected = true;
  });
  try {
    await client.connect();
    await client.query(
      mode === "read" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN"
    );
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    await client.query("SET LOCAL bytea_output = 'hex'");
    await client.query("SET LOCAL DateStyle = 'ISO, YMD'");
    const result = await fn(client);
    check(!disconnected, "BACKUP_DISCONNECTED");
    if (mode === "restore") beforeCommit?.();
    await client.query(mode === "restore" ? "COMMIT" : "ROLLBACK");
    return result;
  } finally {
    await client.end();
  }
}

async function currentSchema(client: pg.Client, config: PostgresPersistenceConfig) {
  const { rows } = await client.query<{ id: string; checksum: string }>(
    "SELECT id,checksum FROM " + table(config, config.migrationsTable)
  );
  const versions = new Map(rows.map((row) => [row.id, row.checksum]));
  check(
    versions.size === schemaMigrations.length &&
      schemaMigrations.every((migration) => versions.get(migration.id) === migration.checksum),
    "BACKUP_SCHEMA_MISMATCH"
  );
}

async function* cursor(client: pg.Client, query: string, count: number) {
  await client.query("DECLARE backup_rows NO SCROLL CURSOR FOR " + query);
  for (;;) {
    const { rows } = await client.query("FETCH FORWARD " + count + " FROM backup_rows");
    for (const row of rows) yield row;
    if (rows.length < count) break;
  }
  await client.query("CLOSE backup_rows");
}

async function references(client: pg.Client, config: PostgresPersistenceConfig) {
  const refs: ObjectReferences = new Map();
  const from = (name: string) => table(config, name);
  const query =
    "SELECT storage_key AS key, sha256, original_bytes, stored_bytes, compression FROM " +
    from("artifacts") +
    " WHERE deleted_at IS NULL " +
    "UNION ALL SELECT c.object_key, c.sha256, c.bytes, c.bytes, 'none' FROM " +
    from("upload_session_chunks") +
    " c " +
    "JOIN " +
    from("upload_session_files") +
    " f ON f.id=c.upload_session_file_id " +
    "JOIN " +
    from("upload_sessions") +
    " s ON s.id=f.upload_session_id " +
    "LEFT JOIN " +
    from("upload_jobs") +
    " j ON j.id=s.completed_job_id " +
    "WHERE s.deleted_at IS NULL AND (s.status IN ('open','completing') OR " +
    "(s.status='completed' AND (j.status IS NULL OR j.status IN ('queued','processing'))))";
  for await (const row of cursor(client, query, 256)) {
    check(
      typeof row.key === "string" && row.key.length > 0 && !refs.has(row.key),
      "INVALID_OBJECT_REFERENCE"
    );
    refs.set(row.key, {
      originalBytes: Number(row.original_bytes),
      storedBytes: Number(row.stored_bytes),
      compression: row.compression,
      sha256: row.sha256
    });
  }
  return refs;
}

type Counts = Record<string, { rows: number; bytes: number }>;

export async function savePostgres(archive: Archive, config: PostgresPersistenceConfig) {
  return transaction(config, "read", async (client) => {
    await currentSchema(client, config);
    let snapshotBytes = 0;
    const counts: Counts = {};
    for (const name of backupTables) {
      let rows = 0;
      // Preserve 64-bit numbers and bytea verbatim, without a JSON round-trip through JS.
      async function* records() {
        const sql = "SELECT row_to_json(t)::text AS doc FROM " + table(config, name) + " t";
        for await (const row of cursor(client, sql, binaryTables.has(name) ? 1 : 64)) {
          rows++;
          yield Buffer.from(row.doc + "\n");
        }
      }
      const bytes = await archive.write("table-" + name, Readable.from(records()));
      counts[name] = { rows, bytes };
      snapshotBytes += bytes;
    }
    await archive.writeJson("tables", counts);
    return { snapshotBytes, refs: await references(client, config) };
  });
}

async function importTable(
  client: pg.Client,
  config: PostgresPersistenceConfig,
  name: string,
  path: string
) {
  const input = createReadStream(path);
  const lines = createInterface({ input, crlfDelay: Infinity });
  const target = table(config, name);
  let rows = 0;
  let bytes = 0;
  const batch: string[] = [];
  async function flush() {
    if (!batch.length) return;
    const result = await client.query(
      "INSERT INTO " +
        target +
        " AS imported SELECT * FROM json_populate_recordset(NULL::" +
        target +
        ",$1::json) RETURNING row_to_json(imported)::text AS doc",
      ["[" + batch.join(",") + "]"]
    );
    check(
      result.rows.length === batch.length &&
        result.rows.every((row, index) => row.doc === batch[index]),
      "RESTORED_ROW_MISMATCH"
    );
    rows += batch.length;
    bytes = 0;
    batch.length = 0;
  }
  try {
    for await (const line of lines) {
      batch.push(line);
      bytes += line.length;
      if (batch.length >= 128 || bytes >= 1048576) await flush();
    }
    await flush();
    return rows;
  } finally {
    lines.close();
    input.destroy();
  }
}

export async function recoverPostgres<T>(
  archive: Archive,
  config: PostgresPersistenceConfig,
  targetSchema: string | undefined,
  matchObjects: (refs: ObjectReferences, snapshotBytes: number) => T,
  beforeCommit?: () => void
) {
  const schema = targetSchema ?? "th_verify_" + randomUUID().replaceAll("-", "");
  check(
    /^[A-Za-z_][A-Za-z_0-9]{0,62}$/.test(schema) &&
      !/^pg_/i.test(schema) &&
      schema !== config.schema,
    "INVALID_RECOVERY_SCHEMA"
  );
  const dest = { ...config, schema };
  const counts = await archive.readJson<Counts>("tables", 65536);
  check(Object.keys(counts).length === backupTables.length, "BACKUP_SCHEMA_MISMATCH");
  return privateScratch((dir) =>
    transaction(
      dest,
      targetSchema ? "restore" : "drill",
      async (client) => {
        await client.query("CREATE SCHEMA " + quoteIdentifier(schema));
        await client.query("SET LOCAL search_path TO " + quoteIdentifier(schema));
        for (const migration of schemaMigrations) {
          if (migration.phase === "schema") await client.query(migration.sql);
        }
        let snapshotBytes = 0;
        for (const name of backupTables) {
          const count = counts[name];
          check(
            count &&
              Number.isSafeInteger(count.bytes) &&
              count.bytes >= 0 &&
              Number.isSafeInteger(count.rows) &&
              count.rows >= 0,
            "INVALID_TABLE_SUMMARY"
          );
          const path = join(dir, name);
          await archive.extract("table-" + name, count.bytes, path);
          const rows = await importTable(client, dest, name, path);
          check(rows === count.rows, "RESTORED_ROW_COUNT_MISMATCH");
          await rm(path);
          snapshotBytes += count.bytes;
        }
        for (const name of serialTables) {
          const full = table(dest, name);
          await client.query(
            "SELECT setval(pg_get_serial_sequence($1,'seq'), COALESCE(max(seq),1),max(seq) IS NOT NULL) FROM " +
              full,
            [full]
          );
        }
        await currentSchema(client, dest);
        await client.query("SET CONSTRAINTS ALL IMMEDIATE");
        return matchObjects(await references(client, dest), snapshotBytes);
      },
      beforeCommit
    )
  );
}
