import { describe, expect, it, vi } from "vitest";
import { createPostgresAppStore } from "../postgresAppStore.js";
import { toApiLaunch } from "../storeMappers.js";
import { schemaMigrations } from "./migrations.js";
import { normalizeSql, testConfig } from "./postgresTestUtils.js";

const poolFactory = vi.hoisted(() => vi.fn());
vi.mock("pg", () => ({
  default: {
    Pool: class {
      constructor() {
        return poolFactory();
      }
    }
  }
}));

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

// Model a forward-only PostgreSQL cursor. A client cannot issue a second
// declaration before closing the first or reuse a cursor after commit.
function recordingPool(tables: Tables, fault?: string) {
  const statements: string[] = [];
  const declarations = new Map<string, string>();
  const batchLengths: number[] = [];
  let relation: string | undefined;
  let offset = 0;
  const client = {
    release: vi.fn(),
    async query(sql: string) {
      const statement = normalizeSql(sql);
      statements.push(statement);
      if (statement.startsWith("DECLARE")) {
        if (relation) throw new Error("Cursor already open");
        relation = /FROM "testhistory"\."(\w+)"/.exec(statement)?.[1];
        if (!relation || declarations.has(relation)) throw new Error("Unexpected repeated scan");
        declarations.set(relation, statement);
        offset = 0;
      } else if (statement.startsWith("FETCH")) {
        if (!relation) throw new Error("Cursor is not open");
        const limit = Number(/^FETCH FORWARD (\d+) FROM startup_rows$/.exec(statement)?.[1]);
        if (limit !== 256) throw new Error("Unbounded read");
        if (fault === "fetch" || fault === "rollback") {
          throw new Error("Read failed at " + testConfig().connectionString);
        }
        const rows = (tables[relation] ?? []).slice(offset, offset + limit);
        batchLengths.push(rows.length);
        offset += rows.length;
        return { rows };
      } else if (statement === "CLOSE startup_rows") {
        if (!relation) throw new Error("Cursor was already closed");
        relation = undefined;
      } else if (statement === "COMMIT") {
        if (relation) throw new Error("Leaked cursor");
        if (fault === "commit") throw new Error("Commit failed");
      } else if (statement === "ROLLBACK") {
        if (fault === "rollback") throw new Error("Rollback failed");
        relation = undefined;
      } else if (statement !== "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY") {
        throw new Error("Unexpected query: " + statement);
      }
      return { rows: [] };
    }
  };
  const pool = {
    connect: vi.fn(async () => client),
    end: vi.fn(async () => {}),
    async query(sql: string) {
      if (fault === "migration") throw new Error("Migration failed");
      if (sql.includes("CREATE SCHEMA")) return { rows: [] };
      if (sql.includes("information_schema.tables")) return { rows: [{ exists: true }] };
      if (sql.includes("schema_migrations")) return { rows: schemaMigrations };
      throw new Error("Read outside snapshot: " + sql);
    }
  };
  poolFactory.mockReturnValueOnce(pool);
  return { pool, client, statements, declarations, batchLengths };
}

const timestamp = new Date("2026-03-01T10:00:00.000Z");
const base = { created_at: timestamp, updated_at: timestamp, deleted_at: null, version: 1 };

function generatedSnapshot(size: number) {
  const projects = size
    ? ["second", "first"].map((id) => ({
        ...base,
        id,
        key: id,
        name: id,
        access_settings: { members: [{ id, role: "owner" }] }
      }))
    : [];
  const launches = [];
  const cases = [];
  const results = [];
  const versions = [];
  const expected = [];
  let state = size + 117;
  for (let i = 0; i < size; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const project_id = projects[Math.floor((2 * i) / size)]!.id;
    const launch_id = "run-" + i;
    const test_case_id = "case-" + i;
    const count = (state >>> 12) % 5;
    launches.push({
      ...base,
      id: launch_id,
      project_id,
      name: launch_id,
      status: "closed",
      close_pipeline: { status: "closed", pendingUploadIds: [], processedTestCases: count }
    });
    cases.push({
      ...base,
      id: test_case_id,
      project_id,
      name: test_case_id,
      workflow_status: "active",
      tags: [],
      members: [],
      custom_fields: {},
      links: [],
      issues: [],
      test_keys: [],
      relations: []
    });
    const attempts: string[] = [];
    for (let j = 0; j < count; j++) {
      const result_uuid = "result-" + i + "-" + j;
      const history_id = j % 2 ? "history-" + i : null;
      const record = { launch_id, test_case_id, result_uuid, history_id, status: "passed" };
      results.push({
        ...record,
        name: result_uuid,
        parameters: [],
        labels: {},
        steps: [],
        attachments: [],
        raw: { attempt: j },
        duration_ms: j
      });
      versions.push({ ...record, seen_at: timestamp });
      attempts.push(result_uuid);
    }
    expected.push({ project_id, launch_id, test_case_id, attempts });
  }
  const tables = {
    projects,
    launches,
    test_cases: cases,
    launch_results: results,
    test_case_history_versions: versions
  };
  return { tables, expected };
}

describe("PostgreSQL startup snapshot", () => {
  it.each([0, 1, 2, 255, 256, 257, 511, 512, 513, 2049])(
    "preserves parents, ordered attempts and permissions for %i cases and launches",
    async (size) => {
      const { tables, expected } = generatedSnapshot(size);
      const recording = recordingPool(tables);
      const store = await createPostgresAppStore(testConfig());
      try {
        expect([...store.projects.keys()]).toEqual(tables.projects.map((p) => p.id));
        for (const project of tables.projects) {
          expect(store.projects.get(project.id)?.accessSettings).toEqual(project.access_settings);
        }
        const launches = [...store.launches.values()].map((item) => toApiLaunch(item));
        const cases = [...store.testCases.values()];
        expect(launches.length).toBe(size);
        expect(cases.length).toBe(size);
        expect(
          launches.map((l, i) => ({
            project_id: l.projectId,
            launch_id: l.id,
            test_case_id: cases[i]?.id,
            attempts: l.results.map((r) => r.uuid)
          }))
        ).toEqual(expected);
        expect(launches.map((l) => l.closePipeline?.summary.totalResults)).toEqual(
          expected.map((e) => e.attempts.length)
        );
        expect(cases.map((c) => c.historyVersions.map((h) => h.resultUuid))).toEqual(
          expected.map((e) => e.attempts)
        );
        const first = cases.find((c) => c.historyVersions.length > 1);
        if (first) {
          expect(first.historyVersions[0]).not.toHaveProperty("historyId");
          expect(first.historyVersions[1]).toMatchObject({
            status: "passed",
            historyId: expect.any(String),
            seenAt: timestamp.toISOString()
          });
        }
        expect(recording.pool.connect).toHaveBeenCalledTimes(1);
        expect(recording.client.release).toHaveBeenCalledWith(false);
        expect(recording.statements.at(-1)).toBe("COMMIT");
        // DECLARE, FETCH and CLOSE per relation, one more FETCH per full page,
        // plus the transaction boundaries. No query depends on a parent ID.
        const pages = Object.values(tables).reduce(
          (n, rows) => n + Math.floor(rows.length / 256),
          0
        );
        const relations = size === 0 ? 2 : 9;
        expect(recording.declarations.size).toBe(relations);
        expect(recording.statements.length).toBe(2 + 3 * relations + pages);
        expect(Math.max(...recording.batchLengths)).toBeLessThanOrEqual(256);
        expect(recording.batchLengths.reduce((n, len) => n + len, 0)).toBe(
          Object.values(tables).reduce((n, rows) => n + rows.length, 0)
        );
      } finally {
        await store.closePersistence?.();
      }
      expect(recording.pool.end).toHaveBeenCalledTimes(1);
    }
  );

  it("scans only active parents and compact fields, preserving repository sort keys", async () => {
    const { tables } = generatedSnapshot(3);
    const { declarations } = recordingPool(tables);
    const store = await createPostgresAppStore(testConfig());
    try {
      expect(declarations.get("launches")).toContain(
        "ORDER BY p.created_at, p.id, l.created_at DESC, l.id"
      );
      expect(declarations.get("launch_results")).toContain(
        "ORDER BY item.launch_id, item.created_at, item.id"
      );
      expect(declarations.get("launch_results")).toContain("l.deleted_at IS NULL");
      expect(declarations.get("test_cases")).toContain("ORDER BY p.created_at, p.id, t.name, t.id");
      expect(declarations.get("test_case_files")).toContain("octet_length(item.content)");
      expect(declarations.get("test_case_files")).toContain("item.project_id = t.project_id");
      const history = declarations.get("test_case_history_versions");
      expect(history).toContain("t.deleted_at IS NULL");
      expect(history).toContain("p.deleted_at IS NULL");
      expect(history).toContain("item.deleted_at IS NULL");
      expect(history).toContain(
        "ORDER BY item.test_case_id, item.seen_at, item.attempt_index, item.id"
      );
      expect(history).not.toMatch(/parameters|status_details|item\.\*/);
      for (const relation of [
        "security_audit_events",
        "defect_mute_audit_events",
        "defect_disposition_events",
        "automation_jobs",
        "test_plans",
        "integration_deliveries",
        "cleanup_rules"
      ]) {
        expect(declarations.has(relation)).toBe(false);
      }
    } finally {
      await store.closePersistence?.();
    }
  });

  it("assembles pending cleanup, legacy chunks and attachment metadata across pages", async () => {
    const { tables } = generatedSnapshot(1);
    const chunks = Array.from({ length: 513 }, (_, i) => ({
      upload_session_id: "s",
      path: "input",
      chunk_index: i,
      received_at: timestamp,
      bytes: i,
      sha256: i ? "hash-" + i : null,
      object_key: i ? "key-" + i : null
    }));
    const { declarations } = recordingPool({
      ...tables,
      test_case_files: [
        {
          test_case_id: "case-0",
          file: { id: "f", name: "image", size: 2, mediaType: "image/png", stepIndex: 0 }
        }
      ],
      upload_jobs: [{ ...base, id: "j", launch_id: "run-0", status: "completed", errors: [] }],
      upload_sessions: [
        {
          ...base,
          id: "s",
          launch_id: "run-0",
          path: "input",
          status: "expired",
          total_chunks: chunks.length,
          received_chunks: chunks.length,
          total_bytes: null,
          received_bytes: "131328",
          expires_at: timestamp,
          completed_job_id: "j",
          cleanup: { reason: "expired" }
        }
      ],
      upload_session_files: [
        {
          upload_session_id: "s",
          path: "input",
          total_chunks: chunks.length,
          received_chunks: chunks.length,
          received_bytes: "131328",
          total_bytes: null
        }
      ],
      upload_session_chunks: chunks
    });
    const store = await createPostgresAppStore(testConfig());
    try {
      const session = store.uploadSessions.get("s");
      expect(session?.cleanup).toEqual({ reason: "expired" });
      expect(store.uploadJobs.get(session!.completedJobId!)?.launchId).toBe("run-0");
      const file = session?.files.get("input");
      expect(file?.receivedBytes).toBe(131328);
      expect(file?.chunks.size).toBe(513);
      expect(file?.chunks.get(0)).toEqual({ storage: "memory", bytes: 0, sha256: "" });
      expect(file?.chunks.get(512)).toMatchObject({ storage: "object", storageKey: "key-512" });
      expect(declarations.get("upload_session_chunks")).toContain(
        "ORDER BY c.upload_session_file_id, c.chunk_index"
      );
      expect(store.testCases.get("case-0")?.caseFiles).toMatchObject([{ id: "f", stepIndex: 0 }]);
    } finally {
      await store.closePersistence?.();
    }
  });

  it.each(["migration", "fetch", "rollback", "commit"])(
    "releases resources and rejects a partial store after %s failure",
    async (fault) => {
      const { tables } = generatedSnapshot(2);
      const { pool, client, statements } = recordingPool(tables, fault);
      const startup = createPostgresAppStore(testConfig());
      await expect(startup).rejects.toThrow(/PostgreSQL (migration|transaction) failed/);
      await expect(startup).rejects.not.toThrow("supersecret");
      expect(pool.end).toHaveBeenCalledTimes(1);
      if (fault === "migration") {
        expect(pool.connect).not.toHaveBeenCalled();
      } else {
        expect(statements.at(-1)).toBe("ROLLBACK");
        expect(client.release).toHaveBeenCalledWith(fault === "rollback");
      }
    }
  );
});
