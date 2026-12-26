import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArtifactStorageKey } from "@testhistory/artifacts";
import { expect, it, vi } from "vitest";
import { createApiApp } from "../app.js";
import { interruptedWriteWindowMs } from "../artifactObjectStore.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { caseObjectKey, sweepCaseFiles } from "./caseObjectStorage.js";
import { readCaseFile, saveTestCase } from "./casePersistence.js";

const file = { name: "test.txt", mediaType: "text/plain", base64: "YQ==" };
const log = { warn: vi.fn() };

function imported(version: number) {
  const updatedAt = new Date(version).toISOString();
  const record = newTestCaseRecord("project", "tr-test-C7", { name: "Case " + version }, updatedAt);
  record.manual = true;
  record.testRailImport = {
    sourceProjectId: 3,
    caseId: 7,
    sectionId: 4,
    updatedAt,
    digest: "scenario-" + version,
    fileDigests: ["attachment-" + version]
  };
  return record;
}

it("keeps the previous file and revision visible until replacement is durable", async () => {
  const store = createAppStore();
  const put = vi.spyOn(store.artifactObjects, "putObject");
  const before = imported(1);
  await saveTestCase(store, before, [file], log, "importer");
  const original = before.caseFiles![0]!;
  const read = () => readCaseFile(store, before.projectId, before.id, original.id);
  expect(await readCaseFile(store, "another", before.id, original.id)).toBeUndefined();
  expect(await readCaseFile(store, before.projectId, "another", original.id)).toBeUndefined();
  store.flushPersistence = () => {
    throw new Error("storage");
  };
  const replace = () =>
    saveTestCase(store, imported(2), [{ ...file, base64: "Yg==" }], log, "importer", before);
  await expect(replace()).rejects.toThrow("Cannot save test case files");
  expect(store.testCases.get(before.id)).toBe(before);
  expect(await read()).toEqual({ file: original, data: Buffer.from("a") });
  expect(store.caseRevisions.size).toBe(1);
  expect(await store.artifactObjects.headObject(put.mock.calls[1]![0].key)).toBeUndefined();
  delete store.flushPersistence;
  await expect(replace()).resolves.toBeUndefined();
  expect(await read()).toBeUndefined();
  expect(await store.artifactObjects.headObject(put.mock.calls[0]![0].key)).toBeUndefined();
  expect([...store.caseRevisions.values()].map((item) => item.action)).toEqual([
    "created",
    "edited"
  ]);
});

it("preserves exactly the committed set of files across generated import retries", async () => {
  const store = createAppStore();
  const put = vi.spyOn(store.artifactObjects, "putObject");
  let current = imported(1);
  const contents = new Map<string, number>();
  const liveKeys = new Set<ArtifactStorageKey>();
  await saveTestCase(store, current, [], log, "importer");
  let seed = 74689;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let version = 2; version <= 65; version++) {
    const before = current.caseFiles!;
    const draft = imported(version);
    const reuse = before
      .filter(() => next() % 3 !== 0)
      .slice(0, 9)
      .reverse();
    const data = Buffer.from([version]).toString("base64");
    const inputs = [...reuse.map(({ id }) => ({ id })), { ...file, base64: data }];
    const input = version % 11 === 0 ? [] : version % 5 === 0 ? undefined : inputs;
    const revisions = store.caseRevisions.size;
    const fail = next() % 4 === 0;
    if (fail)
      store.flushPersistence = () => {
        throw new Error("snapshot");
      };
    const write = saveTestCase(store, draft, input, log, "importer", current);
    if (fail) {
      await expect(write).rejects.toThrow("Cannot save test case files");
      delete store.flushPersistence;
      expect(store.caseRevisions.size).toBe(revisions);
    } else {
      await expect(write).resolves.toBeUndefined();
      current = draft;
      const saved = current.caseFiles!;
      if (input === undefined) expect(saved).toEqual(before);
      else if (!input.length) expect(saved).toEqual([]);
      else {
        expect(saved.slice(0, -1)).toEqual(reuse);
        contents.set(saved.at(-1)!.id, version);
      }
    }
    expect(store.testCases.get(current.id)).toBe(current);
    for (const [object] of put.mock.calls) liveKeys.add(object.key);
    put.mockClear();
    const expected = new Set(current.caseFiles!.map(({ id }) => "case-files/" + id));
    for (const key of liveKeys) {
      const object = await store.artifactObjects.headObject(key);
      expect(Boolean(object)).toBe(expected.has(key));
      if (!object) liveKeys.delete(key);
    }
    for (const { id } of current.caseFiles!) {
      const body = await readCaseFile(store, current.projectId, current.id, id);
      expect(body?.data).toEqual(Buffer.from([contents.get(id)!]));
    }
  }
});

it("retries partial case file deletion on startup without deleting retained or new files", async () => {
  const directory = mkdtempSync(join(tmpdir(), "testhistory-case-cleanup-"));
  const snapshot = join(directory, "store.json");
  const store = createFileBackedAppStore(snapshot);
  try {
    const before = imported(1);
    await saveTestCase(store, before, [file, file, file], log, "importer");
    const [keep, drop1, drop2] = before.caseFiles!.map((item) => item.id);
    const current = imported(2);
    const remove = store.artifactObjects.deleteObjects.bind(store.artifactObjects);
    vi.spyOn(store.artifactObjects, "deleteObjects").mockImplementationOnce(async (keys) =>
      remove(keys.slice(0, 1))
    );
    await saveTestCase(store, current, [{ id: keep! }, file], log, "importer", before);
    expect(store.pendingCaseFileCleanup.get(current.id)).toEqual([{ id: drop2 }]);
    expect(await store.artifactObjects.headObject(caseObjectKey(drop1!))).toBeUndefined();
    expect(await store.artifactObjects.headObject(caseObjectKey(drop2!))).toBeDefined();
    // A replayed snapshot might also contain a stale reservation for a linked ID.
    store.pendingCaseFileCleanup.get(current.id)!.push({ id: keep! });
    await store.closePersistence?.();
    const restored = createFileBackedAppStore(snapshot);
    try {
      expect(restored.pendingCaseFileCleanup.get(current.id)).toHaveLength(2);
      const app = await createApiApp(restored);
      try {
        await app.ready();
        await vi.waitFor(() => expect(restored.pendingCaseFileCleanup.size).toBe(0));
        expect(await restored.artifactObjects.headObject(caseObjectKey(drop2!))).toBeUndefined();
        for (const item of current.caseFiles!) {
          expect(
            (await readCaseFile(restored, current.projectId, current.id, item.id))?.data
          ).toEqual(Buffer.from("a"));
        }
      } finally {
        await app.close();
      }
    } finally {
      await restored.closePersistence?.();
    }
    const checked = createFileBackedAppStore(snapshot);
    try {
      expect(checked.pendingCaseFileCleanup.size).toBe(0);
    } finally {
      await checked.closePersistence?.();
    }
  } finally {
    await store.closePersistence?.();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("protects in-flight file writes and retries a failed delete or failed acknowledgement", async () => {
  const store = createAppStore();
  store.driver = "file";
  const before = imported(1);
  await saveTestCase(store, before, [file], log, "importer");
  const original = caseObjectKey(before.caseFiles![0]!.id);
  const put = store.artifactObjects.putObject.bind(store.artifactObjects);
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let start!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  vi.spyOn(store.artifactObjects, "putObject").mockImplementationOnce(async (object) => {
    const result = await put(object);
    start();
    await hold;
    return result;
  });
  const remove = vi
    .spyOn(store.artifactObjects, "deleteObjects")
    .mockRejectedValueOnce(new Error("offline"));
  const current = imported(2);
  const update = saveTestCase(store, current, [file], log, "importer", before);
  await started;
  const pending = sweepCaseFiles(store);
  expect(store.testCases.get(before.id)).toBe(before);
  expect(store.pendingCaseFileCleanup.get(before.id)?.[0]?.id).toBe(current.caseFiles![0]!.id);
  expect(remove).not.toHaveBeenCalled();
  release();
  await update;
  await pending;
  expect(remove.mock.calls).toEqual([[[original]], [[original]]]);
  expect(await store.artifactObjects.headObject(original)).toBeUndefined();
  expect(
    await store.artifactObjects.headObject(caseObjectKey(current.caseFiles![0]!.id))
  ).toBeDefined();

  store.pendingCaseFileCleanup.set(current.id, [{ id: before.caseFiles![0]!.id }]);
  store.flushPersistence = () => {
    throw new Error("cannot persist acknowledgement");
  };
  expect(await sweepCaseFiles(store)).toBe(1);
  expect(store.pendingCaseFileCleanup.size).toBe(1);
  delete store.flushPersistence;
  expect(await sweepCaseFiles(store)).toBe(0);
  expect(store.pendingCaseFileCleanup.size).toBe(0);
});

it.each([0, 2, 4])("isolates one permanently unavailable file at offset %i", async (index) => {
  const store = createAppStore();
  const first = imported(1);
  await saveTestCase(
    store,
    first,
    Array.from({ length: 5 }, () => file),
    log,
    "importer"
  );
  const keys = first.caseFiles!.map((item) => caseObjectKey(item.id));
  const denied = keys[index]!;
  const remove = store.artifactObjects.deleteObjects.bind(store.artifactObjects);
  const spy = vi.spyOn(store.artifactObjects, "deleteObjects").mockImplementation(async (batch) => {
    if (batch.includes(denied)) throw new Error("unavailable object");
    return remove(batch);
  });
  const next = imported(2);
  await saveTestCase(store, next, [file], log, "importer", first);
  expect(spy).toHaveBeenCalledTimes(1);
  for (let n = 0; n < keys.length; n++) await sweepCaseFiles(store);
  expect(spy).toHaveBeenCalledTimes(1 + keys.length);
  for (const key of keys) {
    expect(Boolean(await store.artifactObjects.headObject(key))).toBe(key === denied);
  }
  expect(store.pendingCaseFileCleanup.get(first.id)).toEqual([
    { id: first.caseFiles![index]!.id, retryAlone: true }
  ]);
  expect(
    await store.artifactObjects.headObject(caseObjectKey(next.caseFiles![0]!.id))
  ).toBeDefined();
  spy.mockRestore();
  expect(await sweepCaseFiles(store)).toBe(0);
  expect(store.pendingCaseFileCleanup.size).toBe(0);
});

it.each([true, false])(
  "tracks interrupted writes through the final missing-object check (late PUT: %s)",
  async (late) => {
    const store = createAppStore();
    const put = store.artifactObjects.putObject.bind(store.artifactObjects);
    const writes = vi
      .spyOn(store.artifactObjects, "putObject")
      .mockRejectedValueOnce(new Error("write interrupted"));
    const now = vi.spyOn(Date, "now").mockReturnValue(100);
    try {
      await expect(saveTestCase(store, imported(1), [file], log, "importer")).rejects.toThrow(
        "Cannot save"
      );
      const [request] = writes.mock.calls[0]!;
      expect(store.testCases.size).toBe(0);
      now.mockReturnValue(99 + interruptedWriteWindowMs);
      expect(await sweepCaseFiles(store)).toBe(1);
      if (late) await put(request);
      now.mockReturnValue(100 + interruptedWriteWindowMs);
      expect(await sweepCaseFiles(store)).toBe(0);
      expect(store.pendingCaseFileCleanup.size).toBe(0);
      expect(await store.artifactObjects.headObject(request.key)).toBeUndefined();
    } finally {
      now.mockRestore();
    }
  }
);

it.each(["create", "update"] as const)(
  "checks the imported case version before PostgreSQL %s writes",
  async (mode) => {
    const store = createAppStore();
    store.driver = "postgres";
    const previous = mode === "create" ? undefined : imported(1);
    if (previous) store.testCases.set(previous.id, previous);
    const record = imported(2);
    const save = vi.fn(async () => {}).mockRejectedValueOnce(new Error("version conflict"));
    const replace = vi.fn(async () => {});
    const appendRevisions = vi.fn(async () => {});
    store.transaction = async (work) =>
      work({
        ...store.repositories,
        testCases: {
          ...store.repositories.testCases,
          save,
          files: { replace, read: async () => undefined }
        },
        caseAuthoring: { ...store.repositories.caseAuthoring, appendRevisions }
      });
    const write = () => saveTestCase(store, record, [file], log, "importer", previous);
    await expect(write()).rejects.toThrow("Cannot save test case and revision");
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ id: record.id, testRailImport: record.testRailImport }),
      mode === "create" ? null : previous!.updatedAt
    );
    expect(replace).not.toHaveBeenCalled();
    expect(appendRevisions).not.toHaveBeenCalled();
    expect(store.testCases.get(record.id)).toBe(previous);
    await expect(write()).resolves.toBeUndefined();
    expect(replace).toHaveBeenCalledOnce();
    expect(appendRevisions).toHaveBeenCalledOnce();
    expect(store.testCases.get(record.id)).toBe(record);
  }
);
