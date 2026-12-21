import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { ManualResult, Milestone, RailFile, RailUser, TestRun } from "@testhistory/domain";
import { railFileId, railFileKey } from "../memoryInventory.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createPostgresRepositories, schemaMigrations, type PostgresQueryable } from "./index.js";
import { normalizeSql, testConfig } from "./postgresTestUtils.js";

const projectId = "277ad1ae-c35b-433f-911e-abdf3303119f";
const createdAt = "2026-12-20T08:30:00.000Z";
const user: RailUser = {
  id: "tr-team-U1",
  projectId,
  sourceProjectId: 3,
  userId: 1,
  name: "Original",
  active: true,
  email: "actor@example.test"
};
const milestone: Milestone = {
  id: "tr-team-M6",
  projectId,
  name: "Release",
  parentId: "tr-team-M1",
  status: "closed",
  createdAt,
  testRail: { sourceProjectId: 3, milestoneId: 6, parentId: 1, digest: "source" }
};
const run: TestRun = {
  id: "tr-team-R7",
  projectId,
  name: "Run",
  status: "closed",
  createdAt,
  cases: [{ id: "tr-team-C8", name: "Login", result: "passed" }],
  context: { testRail: { sourceProjectId: 3, runId: 7, tests: [{ testId: 15, caseId: 8 }] } }
};
const results: ManualResult[] = [1, 2].map((resultId) => ({
  id: run.id + "-A" + resultId,
  caseId: run.cases[0]!.id,
  kind: "result",
  result: resultId === 1 ? "failed" : "passed",
  testRail: { testId: 15, resultId }
}));

function attachment(n: number, version: number) {
  const attachmentId = String(n + 10);
  const bytes = Buffer.from([0, 0xff, version, 0xfe, n, 0, 0xb1]);
  const file: RailFile = {
    projectId,
    runId: run.id,
    id: railFileId(run.id, attachmentId),
    testId: 15,
    resultId: 1 + (n % 2),
    attachmentId,
    name: "same-name.bin",
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex")
  };
  return { file, bytes };
}

it("isolates imported identities and rejects the whole batch when an identity moves", async () => {
  const store = createAppStore();
  const { testInventory: repo } = store.repositories;
  const accounts = structuredClone(store.users);
  await repo.saveRailUsers([]);
  await repo.saveRailUsers([user]);
  const other = { ...user, id: "tr-other-U1", projectId: "other" };
  await repo.saveRailUsers([other]);
  for (let i = 0; i < 20; i++) {
    const next = { ...user, name: "Changed " + i, active: i % 2 === 0 };
    await repo.saveRailUsers([next]);
    const conflict = i % 2 ? { ...next, sourceProjectId: 4 } : { ...next, userId: 2 };
    await expect(repo.saveRailUsers([{ ...user, id: "new" }, conflict])).rejects.toThrow(
      "identity"
    );
    await expect(repo.saveRailUsers([next, other])).rejects.toThrow("batch");
    await expect(repo.saveRailUsers([next, next])).rejects.toThrow("batch");
    expect(await repo.listRailUsers(projectId)).toEqual([next]);
    expect(await repo.listRailUsers("other")).toEqual([other]);
  }
  expect(store.users).toEqual(accounts);
});

it("keeps the original event, scoped content and metadata after each generated operation", async () => {
  const store = createAppStore();
  const { testInventory: repo, testRuns } = store.repositories;
  await testRuns.saveImported(run, results, true);
  const model = new Map<number, ReturnType<typeof attachment>>();
  const actions = new Set<number>();
  let seed = 134892;
  for (let i = 0; i < 80; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const slot = (seed >>> 8) % 7;
    const previous = model.get(slot);
    const action = previous ? (seed >>> 16) % 6 : 0;
    actions.add(action);
    const next = attachment(slot, i);
    const { file, bytes } = next;
    switch (action) {
      case 0:
        await repo.saveRailFile(file, bytes);
        model.set(slot, next);
        break;
      case 1:
        await repo.saveRailFile(previous!.file, previous!.bytes);
        break;
      case 2:
        await expect(
          repo.saveRailFile({ ...file, resultId: 3 - file.resultId }, bytes)
        ).rejects.toThrow("identity");
        break;
      case 3:
        await expect(repo.saveRailFile(file, Buffer.alloc(bytes.length))).rejects.toThrow(
          "Invalid"
        );
        break;
      case 4:
        await testRuns.saveImported(run, results, false);
        break;
      default:
        await expect(repo.saveRailFile({ ...file, projectId: "other" }, bytes)).rejects.toThrow(
          "identity"
        );
    }
    const expected = [...model.values()]
      .map((item) => item.file)
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(await repo.listRailFiles(projectId, run.id)).toEqual(expected);
    expect(await repo.listRailFiles(projectId, run.id, [1])).toEqual(
      expected.filter((item) => item.resultId === 1)
    );
    expect(await repo.listRailFiles(projectId, run.id, [])).toEqual([]);
    expect(await repo.listRailFiles("other", run.id)).toEqual([]);
    expect(await repo.readFile(projectId, run.id, file.id)).toBe(
      model.get(slot)!.bytes.toString("base64")
    );
    expect(await repo.readFile("other", run.id, file.id)).toBeUndefined();
    expect(await repo.readFile(projectId, "other", file.id)).toBeUndefined();
    expect(await testRuns.listHistory(projectId, run.id)).toEqual(results);
  }
  expect(actions.size).toBe(6);
});

it("rejects orphan files, failed writes and corrupted bytes", async () => {
  const store = createAppStore();
  const { testInventory: repo, testRuns } = store.repositories;
  const { file, bytes } = attachment(3, 0);
  await expect(repo.saveRailFile(file, bytes)).rejects.toThrow("Missing");
  await testRuns.saveImported(run, results, true);
  for (const invalid of [
    { testId: 1 },
    { resultId: 3 },
    { id: "bad" },
    { size: 0 },
    { sha256: "bad" }
  ])
    await expect(repo.saveRailFile({ ...file, ...invalid }, bytes)).rejects.toThrow();
  const failed = vi
    .spyOn(store.artifactObjects, "putObject")
    .mockRejectedValueOnce(new Error("storage"));
  await expect(repo.saveRailFile(file, bytes)).rejects.toThrow("storage");
  failed.mockRestore();
  expect(await repo.listRailFiles(projectId, run.id)).toEqual([]);
  await repo.saveRailFile(file, bytes);
  const stored = await store.artifactObjects.getObject(railFileKey(file));
  await store.artifactObjects.putObject({ ...stored!, body: Buffer.alloc(bytes.length) });
  expect(await repo.readFile(projectId, run.id, file.id)).toBeUndefined();
});

it("rehydrates the directory and metadata independently from the binary object", async () => {
  const temp = mkdtempSync(join(tmpdir(), "rail-details-"));
  const path = join(temp, "store.json");
  const { file, bytes } = attachment(1, 7);
  const base64 = bytes.toString("base64");
  try {
    const first = createFileBackedAppStore(path);
    try {
      const { testInventory: repo, testRuns } = first.repositories;
      await testRuns.saveImported(run, results, true);
      await repo.saveRailUsers([user]);
      await repo.saveRailFile(file, bytes);
    } finally {
      first.closePersistence?.();
    }
    expect(readFileSync(path, "utf8")).not.toContain(base64);
    const second = createFileBackedAppStore(path);
    try {
      const repo = second.repositories.testInventory;
      expect(await repo.listRailUsers(projectId)).toEqual([user]);
      expect(await repo.listRailFiles(projectId, run.id)).toEqual([file]);
      expect(await repo.readFile(projectId, run.id, file.id)).toBe(base64);
    } finally {
      second.closePersistence?.();
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

function postgres(rows: object[] = [], rowCount = 1) {
  const query = vi.fn(async (_sql: string, _params: unknown[] = []) => ({ rows, rowCount }));
  return {
    ...createPostgresRepositories({ query } as unknown as PostgresQueryable, testConfig()),
    log: () => query.mock.calls.map(([sql, params = []]) => ({ sql: normalizeSql(sql), params }))
  };
}

it("migrates existing milestones and keeps files independent of transient history sequences", async () => {
  const entry = schemaMigrations.find((m) => m.id === "202612200004_testrail_details");
  const sql = normalizeSql(entry?.sql ?? "");
  expect(sql).toContain(
    "FOREIGN KEY (project_id, parent_id) REFERENCES milestones(project_id, id)"
  );
  expect(sql).toContain("DEFERRABLE INITIALLY DEFERRED");
  expect(sql).toContain("REFERENCES test_runs(id) ON DELETE CASCADE");
  expect(sql).toContain("UNIQUE INDEX testrail_result_files_identity");
  expect(sql).not.toContain("REFERENCES test_run_results");
  const { milestones, log } = postgres([
    {
      id: milestone.id,
      project_id: projectId,
      name: milestone.name,
      status: milestone.status,
      created_at: new Date(createdAt),
      due_date: null,
      description: null,
      parent_id: milestone.parentId,
      testrail_import: milestone.testRail
    }
  ]);
  expect(await milestones.findById(projectId, milestone.id, true)).toEqual(milestone);
  await milestones.save({ ...milestone, name: "Changed" });
  expect(log()[1]!.params.slice(-2)).toEqual([
    milestone.parentId,
    JSON.stringify(milestone.testRail)
  ]);
  await expect(postgres([], 0).milestones.save(milestone)).rejects.toThrow("identity");
});

it("parameterizes scoped directory, attachment and integrity checks in PostgreSQL", async () => {
  const { file, bytes } = attachment(0, 255);
  const { testInventory: repo, log } = postgres();
  await repo.saveRailUsers([user]);
  await repo.saveRailFile(file, bytes);
  await repo.listRailFiles(projectId, run.id, [1, 2]);
  expect(log()[0]!.params).toEqual([projectId, JSON.stringify([user])]);
  expect(log()[0]!.sql).toContain("existing.project_id=EXCLUDED.project_id");
  expect(log()[1]!.params).toEqual([
    projectId,
    run.id,
    file.id,
    JSON.stringify(file),
    bytes,
    "1",
    "15"
  ]);
  expect(log()[1]!.sql).toContain("h.item #>> '{testRail,resultId}'=$6");
  expect(log()[1]!.sql).toContain("existing.item->>'testId'=EXCLUDED.item->>'testId'");
  expect(log()[2]!.params).toEqual([projectId, run.id, ["1", "2"]]);
  expect(log()[2]!.sql).not.toContain("content");
  await expect(postgres([], 0).testInventory.saveRailFile(file, bytes)).rejects.toThrow("identity");
  await expect(postgres([], 0).testInventory.saveRailUsers([user])).rejects.toThrow("identity");
  const read = (content: Buffer) =>
    postgres([{ item: file, content }]).testInventory.readFile(projectId, run.id, file.id);
  expect(await read(bytes)).toBe(bytes.toString("base64"));
  expect(await read(Buffer.alloc(bytes.length))).toBeUndefined();
});
