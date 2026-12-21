import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { TestRailAsset, TestRailJob } from "@testhistory/contracts";
import type { RailJobRecord } from "@testhistory/domain";
import { createMemoryRailMigration } from "../memoryRailMigration.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createPostgresRepositories, schemaMigrations, type PostgresQueryable } from "./index.js";
import { normalizeSql, testConfig } from "./postgresTestUtils.js";

const projectId = "277ad1ae-c35b-433f-911e-abdf3303119f";
const otherProject = "8f0430ab-8856-4169-b504-391f8ec55d37";
const createdAt = "2026-12-21T08:30:00.000Z";
const sourceId = "tr-" + "a".repeat(32);

// Synthetic opaque bytes exercise the storage format independently of the worker key.
function envelope(cipherBytes = 32, ivBytes = 12, tagBytes = 16) {
  const segment = (size: number) => Buffer.alloc(size, 255).toString("base64url");
  return ["v1", segment(ivBytes), segment(tagBytes), segment(cipherBytes)].join(".");
}

function record(
  id = "task",
  status: TestRailJob["status"] = "running",
  version = 1
): RailJobRecord {
  return {
    actorId: "operator",
    sourceId,
    version,
    position: { stage: "cases", offset: 250, cursor: { suiteId: 1, pageOffset: 250, skip: 0 } },
    job: {
      id,
      projectId,
      sourceProjectId: 5,
      deployment: "server",
      mode: "apply",
      stages: ["cases", "runs"],
      stage: "cases",
      status,
      createdAt,
      updatedAt: createdAt,
      batches: 1,
      reports: {},
      omitted: 0,
      log: [{ stage: "cases", batch: 1, caseId: 6, reason: "missing_case" }]
    }
  };
}

function asset(n: number, kind = "section"): TestRailAsset {
  return {
    id: sourceId + "-" + kind + "-" + n,
    projectId,
    sourceId,
    kind,
    sourceKey: String(n),
    ownerId: "suite-1",
    data: { name: "section-" + n },
    digest: "f".repeat(64)
  };
}

function file(body: Uint8Array): TestRailAsset {
  return {
    ...asset(1, "file"),
    name: "note.txt",
    size: body.byteLength,
    digest: createHash("sha256").update(body).digest("hex")
  };
}

it("matches a per-project version and running-slot model through generated operation sequences", async () => {
  for (let seed = 1; seed <= 4; seed++) {
    let state = seed;
    const random = (bound: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state >>> 8) % bound;
    };
    const repo = createAppStore().repositories.railMigration;
    const model = new Map<string, RailJobRecord>();
    for (let i = 0; i < 96; i++) {
      const target = random(2) ? projectId : otherProject;
      const id = "job-" + random(4);
      const key = target + id;
      const prev = model.get(key);
      const stale = random(4) === 0;
      const expected = stale ? (prev ? null : 1) : (prev?.version ?? null);
      const status = (["running", "paused", "running", "failed", "partial", "completed"] as const)[
        random(6)
      ]!;
      const item = record(id, status, (expected ?? 0) + 1);
      item.job.projectId = target;
      item.job.updatedAt = new Date(Date.parse(createdAt) + i).toISOString();
      if (i % 4 !== 3)
        item.leaseUntil = new Date(Date.parse(createdAt) + (i % 4) - 1).toISOString();
      if (status !== "completed" && status !== "partial" && (i + seed) % 2)
        item.encryptedConnection = envelope(i + 1);
      const busy =
        status === "running" &&
        [...model.values()].some(
          ({ job }) => job.projectId === target && job.id !== id && job.status === "running"
        );
      if (busy || stale)
        await expect(repo.saveJob(item, expected)).rejects.toThrow("Job version conflict");
      else {
        model.set(key, structuredClone(item));
        await repo.saveJob(item, expected);
      }
      item.position.offset++;
      item.job.log.length = 0;
      const found = await repo.findJob(target, id);
      expect(found).toEqual(model.get(key));
      if (found) found.job.log.length = 0;
      const newest = [...model.values()]
        .filter(({ job }) => job.projectId === target)
        .sort((a, b) => Date.parse(b.job.updatedAt) - Date.parse(a.job.updatedAt));
      expect(await repo.listJobs(target)).toEqual(newest);
      expect(await repo.listJobs(target, 1)).toEqual(newest.slice(0, 1));
      const due = [...model.values()]
        .filter(
          (row) => row.job.status === "running" && (!row.leaseUntil || row.leaseUntil <= createdAt)
        )
        .sort(
          (a, b) =>
            (a.leaseUntil ?? "").localeCompare(b.leaseUntil ?? "") ||
            a.job.id.localeCompare(b.job.id) ||
            a.job.projectId.localeCompare(b.job.projectId)
        );
      const limit = i % 3;
      expect(await repo.listExpiredJobs(createdAt, limit)).toEqual(due.slice(0, limit));
    }
  }
});

it("orders abandoned workers before timed leases and rejects a stale claim after renewal", async () => {
  const repo = createAppStore().repositories.railMigration;
  for (const [id, lease] of [
    ["c", createdAt],
    ["b", createdAt],
    ["d", "2026-12-21T09:29:59+01:00"],
    ["z", undefined],
    ["a", "2026-12-21T08:30:00.001Z"]
  ] as const) {
    const item = record(id);
    item.job.projectId = "project-" + id;
    if (lease) item.leaseUntil = lease;
    await repo.saveJob(item, null);
  }
  const due = await repo.listExpiredJobs(createdAt, 10);
  expect(due.map((entry) => entry.job.id)).toEqual(["z", "d", "b", "c"]);
  const stale = due[0]!;
  stale.job.log.length = 0;
  const [renewal] = await repo.listExpiredJobs(createdAt, 1);
  expect(renewal!.job.log).toHaveLength(1);
  await repo.saveJob({ ...renewal!, version: 2, leaseUntil: "2026-12-21T08:31:00.000Z" }, 1);
  await expect(repo.saveJob({ ...stale, version: 2 }, 1)).rejects.toThrow("Job version conflict");
  expect((await repo.listExpiredJobs(createdAt, 1))[0]?.job.id).toBe("d");
  await expect(repo.listExpiredJobs("invalid", 1)).rejects.toThrow("lease query");
  await expect(repo.listExpiredJobs(createdAt, -1)).rejects.toThrow("lease query");
});

it("accepts only canonical, bounded encrypted connection envelopes on resumable records", async () => {
  const repo = createAppStore().repositories.railMigration;
  for (const size of [1, 2, 3, 24543]) {
    const item = record("paused-" + size, "paused");
    item.encryptedConnection = envelope(size);
    await repo.saveJob(item, null);
    expect(await repo.findJob(projectId, item.job.id)).toEqual(item);
  }
  for (const encryptedConnection of [
    "plain-secret",
    envelope(0),
    envelope(24544),
    envelope().replace("v1", "v2"),
    envelope() + ".",
    envelope() + "=",
    envelope().replace("_", "/"),
    envelope(1).slice(0, -1) + "x",
    ...[11, 13].map((length) => envelope(1, length)),
    ...[15, 17].map((length) => envelope(1, 12, length))
  ]) {
    await expect(repo.saveJob({ ...record(), encryptedConnection }, null)).rejects.toThrow(
      "credentials"
    );
  }
  for (const status of ["completed", "partial"] as const) {
    await expect(
      repo.saveJob({ ...record("done", status), encryptedConnection: envelope() }, null)
    ).rejects.toThrow("credentials");
  }
  for (const field of ["apiKey", "password", "baseUrl", "email", "encryptedConnection"]) {
    const item = record();
    for (const destination of [item.job, item.position, item.job.log[0]!, item.position.cursor!]) {
      Object.assign(destination, {
        [field]: field === "encryptedConnection" ? envelope() : "plain-secret"
      });
      await expect(repo.saveJob(item, null)).rejects.toThrow("credentials");
      Reflect.deleteProperty(destination, field);
    }
  }
  expect(await repo.findJob(projectId, "task")).toBeUndefined();
});

it("commits one concurrent checkpoint and restores the previous record after a failing flush", async () => {
  const store = createAppStore();
  const repo = store.repositories.railMigration;
  const failing = createMemoryRailMigration(store, () => {
    throw new Error("storage full");
  });
  await expect(failing.saveJob(record(), null)).rejects.toThrow("storage full");
  expect(await repo.listJobs(projectId)).toEqual([]);
  await repo.saveJob(record(), null);
  const pause = record("task", "paused", 2);
  await expect(failing.saveJob(pause, 1)).rejects.toThrow("storage full");
  expect(await repo.findJob(projectId, "task")).toEqual(record());
  await expect(repo.saveJob({ ...pause, sourceId: "other" }, 1)).rejects.toThrow(
    "Job version conflict"
  );
  await expect(repo.saveJob({ ...pause, version: 3 }, 1)).rejects.toThrow("Job version conflict");
  for (const offset of [-1, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(
      repo.saveJob({ ...pause, position: { ...pause.position, offset } }, 1)
    ).rejects.toThrow("Invalid TestRail job");
  }
  const results = await Promise.allSettled([
    repo.saveJob(pause, 1),
    repo.saveJob(record("task", "completed", 2), 1)
  ]);
  expect(results.map((x) => x.status)).toEqual(["fulfilled", "rejected"]);
  expect(await repo.findJob(projectId, "task")).toEqual(pause);
});

it("opens a v1 snapshot without TestRail jobs, commits progress before close and reads the matching binary after restart", async () => {
  const temp = mkdtempSync(join(tmpdir(), "testrail-jobs-"));
  const path = join(temp, "store.json");
  const body = Buffer.from("source attachment bytes");
  const item = file(body);
  const checkpoint = record("task", "paused");
  const interrupted = {
    ...record("interrupted"),
    leaseUntil: createdAt,
    encryptedConnection: envelope()
  };
  checkpoint.position = {
    stage: "extras",
    offset: 7,
    extras: { phase: "changes", caseIds: [9, 17], sectionIds: [2], index: 1 }
  };
  checkpoint.job.stages.push("extras");
  checkpoint.job.stage = "extras";
  try {
    writeFileSync(path, JSON.stringify({ version: 1, maps: {}, arrays: {} }));
    const first = createFileBackedAppStore(path);
    try {
      await first.transaction(async ({ railMigration: repo }) => {
        await expect(
          repo.saveJob(Object.assign(record(), { apiKey: "example-secret" }), null)
        ).rejects.toThrow("credentials");
        await expect(
          repo.saveJob({ ...interrupted, encryptedConnection: "example-secret" }, null)
        ).rejects.toThrow("credentials");
        await repo.saveBlob(item, body);
        await repo.saveJob(checkpoint, null);
        await repo.saveJob(interrupted, null);
      });
      const contents = readFileSync(path, "utf8");
      expect(contents).toContain("missing_case");
      expect(contents).toContain(interrupted.encryptedConnection);
      expect(contents).not.toContain("example-secret");
      expect(contents).not.toContain(body.toString("base64"));
    } finally {
      first.closePersistence?.();
    }
    const second = createFileBackedAppStore(path);
    try {
      const repo = second.repositories.railMigration;
      expect(await repo.findJob(projectId, "task")).toEqual(checkpoint);
      const abandoned = await repo.listExpiredJobs(createdAt, 1);
      expect(abandoned).toEqual([interrupted]);
      expect(JSON.stringify(abandoned[0]!.job)).not.toContain(interrupted.encryptedConnection);
      await repo.saveJob(record("interrupted", "completed", 2), 1);
      expect(readFileSync(path, "utf8")).not.toContain(interrupted.encryptedConnection);
      expect(await repo.listExpiredJobs(createdAt, 1)).toEqual([]);
      expect(await repo.findAsset(projectId, item.id)).toEqual(item);
      expect(await repo.readBlob(otherProject, item.id)).toBeUndefined();
      await expect(repo.saveBlob(item, Buffer.alloc(body.length))).rejects.toThrow("Invalid");
      expect(await repo.readBlob(projectId, item.id)).toEqual(body);
    } finally {
      second.closePersistence?.();
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

it("replays metadata in bounded pages without cross-project reads, identity changes or partial writes", async () => {
  const repo = createAppStore().repositories.railMigration;
  const input = Array.from({ length: 35 }, (_, i) => asset(i));
  for (let pass = 0; pass < 3; pass++) {
    for (const entry of input) entry.data.pass = pass;
    await repo.saveAssets(input);
  }
  const expected = structuredClone(input).sort((a, b) => (a.id < b.id ? -1 : 1));
  const first = input[0]!;
  first.data.pass = -1;
  await repo.saveAssets([{ ...first, projectId: otherProject }]);
  await expect(repo.saveAssets([first, first])).rejects.toThrow("batch");
  await expect(repo.saveAssets([first, { ...asset(1), ownerId: "other" }])).rejects.toThrow(
    "identity"
  );
  await expect(repo.saveAssets([first, { ...asset(1), projectId: otherProject }])).rejects.toThrow(
    "batch"
  );
  expect(await repo.findAssets(projectId, [first.id, first.id, "absent"])).toEqual([expected[0]]);
  expect(
    await repo.listAssets(projectId, { kind: "section", ownerId: "suite-1", sourceId }, 0, 50)
  ).toEqual(expected);
  expect(await repo.listAssets(projectId, {}, 6, 7)).toEqual(expected.slice(6, 13));
  expect(await repo.listAssets(projectId, { ownerId: "other" }, 0, 50)).toEqual([]);
  expect(await repo.listAssets(otherProject, {}, 0, 50)).toEqual([
    { ...first, projectId: otherProject }
  ]);
});

it("upserts native inventory and links only the matching imported run without replacing its grades", async () => {
  const store = createAppStore();
  const { railMigration: repo, testInventory } = store.repositories;
  const suite = { id: sourceId + "-SU1", projectId, createdAt, name: "S", caseIds: ["c"] };
  const group = {
    id: sourceId + "-G1",
    projectId,
    createdAt,
    name: "G",
    values: [{ id: sourceId + "-V1", name: "V" }]
  };
  const baseline = {
    id: sourceId + "-B1",
    projectId,
    createdAt,
    name: "B",
    suiteId: suite.id,
    cases: []
  };
  await expect(repo.upsertBaseline(baseline)).rejects.toThrow("Missing suite");
  await expect(repo.upsertSuite({ ...suite, id: "local" })).rejects.toThrow("Invalid");
  for (const name of ["old", "new"]) {
    await repo.upsertSuite({ ...suite, name });
    await repo.upsertGroup({ ...group, name });
    await repo.upsertBaseline({ ...baseline, name });
  }
  expect(await testInventory.listGroups(projectId)).toEqual([{ ...group, name: "new" }]);
  expect(await testInventory.listSuites(projectId)).toEqual([{ ...suite, name: "new" }]);
  expect(await testInventory.findBaseline(projectId, baseline.id)).toEqual({
    ...baseline,
    name: "new"
  });
  const id = sourceId + "-R5";
  const testRail = { runId: 5, sourceProjectId: 1, tests: [{ testId: 6, caseId: 2 }] };
  const run = {
    id,
    projectId,
    createdAt,
    name: "run",
    context: { testRail },
    status: "open" as const,
    cases: [{ id: "c", name: "C", result: "passed" as const }]
  };
  store.testRuns.set(id, run);
  const context = { testRail, suiteId: suite.id, baselineId: baseline.id };
  await expect(repo.linkRun(otherProject, id, context)).rejects.toThrow("identity");
  await expect(
    repo.linkRun(projectId, id, { testRail: { ...testRail, runId: 7 } })
  ).rejects.toThrow("identity");
  await repo.linkRun(projectId, id, context);
  expect(store.testRuns.get(id)).toEqual({ ...run, context });
});

it("limits PostgreSQL recovery to expired running jobs and refuses plaintext before querying", async () => {
  const entry = { ...record(), encryptedConnection: envelope() };
  const query = vi.fn(async (_sql: string, _params: unknown[]) => ({
    rows: [{ entry }],
    rowCount: 1
  }));
  const repo = createPostgresRepositories(
    { query } as unknown as PostgresQueryable,
    testConfig()
  ).railMigration;
  await expect(
    repo.saveJob({ ...entry, encryptedConnection: "example-secret" }, null)
  ).rejects.toThrow("credentials");
  await expect(
    repo.saveJob(
      { ...entry, job: { ...entry.job, encryptedConnection: envelope() } } as RailJobRecord,
      null
    )
  ).rejects.toThrow("credentials");
  expect(query).not.toHaveBeenCalled();
  await repo.saveJob(entry, null);
  const [insert, params] = query.mock.calls[0]!;
  expect(insert).not.toContain(entry.encryptedConnection);
  expect(JSON.parse(String(params[3]))).toEqual(entry);
  expect(await repo.listExpiredJobs(createdAt, 5)).toEqual([entry]);
  const [sql, args] = query.mock.calls[1]!;
  expect(sql).toContain("WHERE entry #>> '{job,status}' = 'running'");
  expect(sql).toContain("<= $1::timestamptz");
  expect(sql).toContain('NULLS FIRST, id COLLATE "C"');
  expect(sql).toContain("LIMIT $2");
  expect(args).toEqual([createdAt, 5]);
});

it("uses a partial unique index and atomic compare-and-set in PostgreSQL, including lost resume races", async () => {
  const sql = normalizeSql(
    schemaMigrations.find((m) => m.id === "202612210001_testrail_jobs")!.sql
  );
  expect(sql).toContain(
    "UNIQUE INDEX IF NOT EXISTS testrail_jobs_running ON testrail_jobs(project_id) WHERE entry #>> '{job,status}' = 'running'"
  );
  expect(sql).toContain("REFERENCES projects(id) ON DELETE CASCADE");
  const query = vi.fn(async (_sql: string, _params: unknown[]) => ({ rows: [], rowCount: 1 }));
  const repo = createPostgresRepositories(
    { query } as unknown as PostgresQueryable,
    testConfig()
  ).railMigration;
  await repo.saveJob(record(), null);
  expect(query.mock.calls[0]![0]).toContain("ON CONFLICT DO NOTHING");
  query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
  const resumed = record("task", "running", 2);
  await expect(repo.saveJob(resumed, 1)).rejects.toThrow("Job version conflict");
  const [update, params] = query.mock.calls[1]!;
  expect(update).toContain(
    "project_id=$1 AND id=$2 AND entry->>'version'=$5::text AND entry->>'sourceId'=$6"
  );
  expect(params).toEqual([projectId, "task", createdAt, JSON.stringify(resumed), 1, sourceId]);
  query.mockRejectedValueOnce({ code: "23505" });
  await expect(repo.saveJob(resumed, 1)).rejects.toThrow("Job version conflict");
  query.mockRejectedValueOnce(new Error("db offline"));
  await expect(repo.saveJob(resumed, 1)).rejects.toThrow("db offline");
  const body = Buffer.from("test");
  const item = file(body);
  await repo.saveBlob(item, body);
  expect(query.mock.calls.at(-1)![1]).toEqual([projectId, JSON.stringify([item]), body]);
  await repo.listAssets(projectId, { ownerId: "input' --" }, 5, 12);
  const [select, values] = query.mock.calls.at(-1)!;
  expect(select).not.toContain("content");
  expect(select).not.toContain("input");
  expect(values).toEqual([projectId, null, null, "input' --", 5, 12]);
});
