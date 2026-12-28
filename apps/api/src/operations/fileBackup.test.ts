import { parseArtifactStorageKey } from "@testhistory/artifacts";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, it, onTestFinished } from "vitest";
import { createApiApp } from "../app.js";
import { createLaunch } from "../appTestHelpers.js";
import { manualResultFileKey, railFileKey } from "../memoryInventory.js";
import { railAssetKey } from "../memoryRailMigration.js";
import { processUploadJob } from "../routes/uploadCore.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { caseObjectKey } from "../testManagement/caseObjectStorage.js";
import { createFileBackup, restoreFileBackup, verifyFileBackup } from "./fileBackup.js";

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "th-backup-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const file = join(root, "store.json");
  const backup = join(root, "backup");
  const restored = join(root, "restored");
  return {
    root,
    file,
    backup,
    restored,
    store: createFileBackedAppStore(file, { autosaveMs: 60000 })
  };
}

it("restores a real API report, reads the original compressed attachment and resumes a partial upload without duplicates", async () => {
  const { file, backup, restored, store } = await setup();
  const app = await createApiApp(store);
  const text = "line 1\n".repeat(12000);
  const launch = await createLaunch(app);
  const result = {
    uuid: "before-restore",
    name: "Original report",
    status: "passed",
    start: 100,
    stop: 109,
    attachments: [{ name: "log", source: "trace.log", type: "text/plain" }]
  };
  const next = JSON.stringify({ ...result, uuid: "after-restore", attachments: [] });
  const first = next.slice(0, 20);
  let id: string;
  try {
    const reply = await app.inject({
      method: "POST",
      url: "/api/v1/launches/" + launch.id + "/results/json",
      payload: {
        files: [
          { path: "example-result.json", content: JSON.stringify(result) },
          { path: "trace.log", content: text }
        ]
      }
    });
    expect(reply.statusCode).toBe(200);
    const opened = await app.inject({
      method: "POST",
      url: "/api/v1/launches/" + launch.id + "/uploads/chunked",
      payload: { path: "next-result.json", totalChunks: 2, totalBytes: Buffer.byteLength(next) }
    });
    expect(opened.statusCode).toBe(201);
    id = opened.json().id;
    const sent = await app.inject({
      method: "PUT",
      url: "/api/v1/uploads/" + id + "/chunks/0",
      payload: { content: first }
    });
    expect(sent.statusCode).toBe(200);
  } finally {
    await app.close();
  }
  const original = await readFile(file);
  const manifest = await createFileBackup(file, backup);
  expect(manifest.objects).toBe(3);
  expect(manifest.originalBytes).toBeGreaterThan(manifest.storedBytes);
  expect(await verifyFileBackup(backup)).toEqual(manifest);
  expect(await restoreFileBackup(backup, restored)).toEqual(manifest);
  const restoredFile = join(restored, "store.json");
  expect((await readFile(restoredFile)).equals(original)).toBe(true);
  const state = createFileBackedAppStore(restoredFile);
  const recovered = await createApiApp(state);
  try {
    const log = [...state.artifacts.values()].find((x) => x.path === "trace.log")!;
    expect(log.compression).toBe("gzip");
    const content = await recovered.inject({
      method: "GET",
      url: "/api/v1/artifacts/" + log.id + "/content"
    });
    expect(content.statusCode).toBe(200);
    expect(gunzipSync(content.rawPayload).toString()).toBe(text);
    expect(state.uploadSessions.get(id)?.receivedChunks).toBe(1);
    for (const [index, part] of [first, next.slice(first.length)].entries()) {
      const put = await recovered.inject({
        method: "PUT",
        url: "/api/v1/uploads/" + id + "/chunks/" + index,
        payload: { content: part }
      });
      expect(put.statusCode).toBe(200);
      expect(state.uploadSessions.get(id)?.receivedChunks).toBe(index + 1);
    }
    const completed = await recovered.inject({
      method: "POST",
      url: "/api/v1/uploads/" + id + "/complete"
    });
    expect(completed.statusCode).toBe(202);
    const job = state.uploadJobs.get(state.uploadSessions.get(id)!.completedJobId!)!;
    expect((await processUploadJob(state, job)).ok).toBe(true);
    expect((await processUploadJob(state, job)).ok).toBe(true);
    const results = await recovered.inject({
      method: "GET",
      url: "/api/v1/launches/" + launch.id + "/results"
    });
    expect(results.statusCode).toBe(200);
    expect(
      results
        .json()
        .items.map((r: { uuid: string }) => r.uuid)
        .sort()
    ).toEqual(["after-restore", "before-restore"]);
  } finally {
    await recovered.close();
  }
  expect((await readFile(file)).equals(original)).toBe(true);
  expect(await verifyFileBackup(backup)).toEqual(manifest);
});

it("checks file references, byte corruption and stale metadata across generated backup operations", async () => {
  const { root, store, file, restored, backup } = await setup();
  const bytes = Buffer.from("synthetic bytes");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const size = bytes.length;
  const rail = {
    id: "example",
    name: "rail",
    projectId: "p",
    runId: "r",
    attachmentId: "1",
    testId: 1,
    resultId: 2,
    size,
    sha256
  };
  const asset = {
    id: "test-archive",
    sourceId: "s",
    projectId: "p",
    sourceKey: "case",
    data: {},
    kind: "attachment",
    digest: sha256,
    size
  };
  const fileId = "ac682587-7760-4262-9481-a7623f1785d2";
  const record = newTestCaseRecord("p", "c", { name: "Manual" });
  record.caseFiles = [{ id: fileId, mediaType: "text/plain", name: "one.txt", size }];
  store.testCases.set(record.id, record);
  store.railFiles.set(rail.id, rail);
  store.railAssets.set(asset.id, asset);
  store.manualResultFiles.set("scope", sha256);
  const keys = [
    railFileKey(rail),
    railAssetKey(asset),
    caseObjectKey(fileId),
    manualResultFileKey("scope")
  ];
  try {
    for (const key of keys) {
      await store.artifactObjects.putObject({
        key,
        body: bytes,
        compression: "none",
        sha256,
        storedBytes: size,
        originalBytes: size
      });
    }
  } finally {
    store.closePersistence?.();
  }
  const manifest = await createFileBackup(file, backup);
  expect(manifest.objects).toBe(keys.length);
  for (const key of keys) {
    const hash = createHash("sha256").update(key).digest("hex");
    const prefix = join(backup, "objects", hash.slice(0, 2), hash);
    for (const ext of [".json", ".bin"]) {
      const target = prefix + ext;
      const original = await readFile(target);
      for (const mutate of ["missing", "short", "flipped", "extended"]) {
        const bad = Buffer.from(original);
        bad[0] = bad[0]! ^ 1;
        if (mutate === "missing") await rm(target);
        else
          await writeFile(
            target,
            mutate === "short"
              ? original.subarray(1)
              : mutate === "extended"
                ? Buffer.concat([original, Buffer.of(1)])
                : bad
          );
        await expect(restoreFileBackup(backup, restored)).rejects.toThrow();
        await expect(readFile(join(restored, "store.json"))).rejects.toMatchObject({
          code: "ENOENT"
        });
        await writeFile(target, original);
        expect(await verifyFileBackup(backup)).toEqual(manifest);
      }
    }
    await store.artifactObjects.deleteObjects([key]);
    await expect(createFileBackup(file, join(root, "invalid"))).rejects.toThrow(
      "MISSING_REFERENCED_OBJECT"
    );
    await store.artifactObjects.putObject({
      key,
      body: bytes,
      compression: "none",
      sha256,
      storedBytes: size,
      originalBytes: size
    });
  }
  expect(await restoreFileBackup(backup, restored)).toEqual(manifest);
  for (const operation of [
    () => restoreFileBackup(backup, restored),
    () => createFileBackup(file, backup)
  ]) {
    await expect(operation()).rejects.toMatchObject({ code: "EEXIST" });
    expect(await verifyFileBackup(backup)).toEqual(manifest);
  }
}, 20000);

it.each(["open", "completed"] as const)(
  "round-trips an %s AllureCtl session without treating imported files as pending chunks",
  async (status) => {
    const { file, backup, restored, store } = await setup();
    const app = await createApiApp(store);
    const launch = await createLaunch(app);
    let id: string;
    try {
      const opened = await app.inject({
        method: "POST",
        url: "/api/rs/session",
        payload: { launchId: launch.id }
      });
      id = opened.json().sessionId;
      const sent = await app.inject({
        method: "POST",
        url: "/api/rs/session/" + id + "/file",
        payload: {
          path: "report-result.json",
          content: JSON.stringify({ name: "Result", uuid: "ctl", status: "passed" })
        }
      });
      expect(sent.statusCode).toBe(200);
      if (status === "completed") {
        const closed = await app.inject({
          method: "POST",
          url: "/api/rs/session/" + id + "/close"
        });
        expect(closed.statusCode).toBe(200);
      }
    } finally {
      await app.close();
    }
    const manifest = await createFileBackup(file, backup);
    expect(manifest.objects).toBe(1);
    await restoreFileBackup(backup, restored);
    const state = createFileBackedAppStore(join(restored, "store.json"));
    try {
      expect(state.uploadSessions.get(id)).toMatchObject({ status, receivedChunks: 1 });
      expect(state.launches.get(launch.id)?.results.map((r) => r.uuid)).toEqual(["ctl"]);
    } finally {
      state.closePersistence?.();
    }
  }
);

it("still requires chunks for a native session with the AllureCtl marker as its filename", async () => {
  const { file, backup, store } = await setup();
  const app = await createApiApp(store);
  const launch = await createLaunch(app);
  const path = "__allurectl__";
  try {
    const opened = await app.inject({
      method: "POST",
      url: "/api/v1/launches/" + launch.id + "/uploads/chunked",
      payload: { path, totalChunks: 2, totalBytes: 2 }
    });
    const id = opened.json().id;
    const sent = await app.inject({
      method: "PUT",
      url: "/api/v1/uploads/" + id + "/chunks/0",
      payload: { content: "x" }
    });
    expect(sent.statusCode).toBe(200);
    const missing = store.uploadSessions.get(id)!.files.get(path)!.chunks.get(0)!;
    await store.artifactObjects.deleteObjects([
      parseArtifactStorageKey(missing.storageKey!).storageKey
    ]);
  } finally {
    await app.close();
  }
  await expect(createFileBackup(file, backup)).rejects.toThrow("MISSING_REFERENCED_OBJECT");
});

it("supports an empty store and rejects partial, altered, nested and linked sources", async () => {
  const { file, backup, root, store, restored } = await setup();
  store.closePersistence?.();
  expect((await createFileBackup(file, backup)).objects).toBe(0);
  await expect(restoreFileBackup(backup, join(backup, "recovery"))).rejects.toThrow(
    "NESTED_DESTINATION"
  );
  const original = await readFile(join(backup, "snapshot.json"));
  await writeFile(join(backup, "snapshot.json"), Buffer.concat([original, Buffer.from("\n")]));
  await expect(verifyFileBackup(backup)).rejects.toThrow("BACKUP_CHECKSUM_MISMATCH");
  await writeFile(join(backup, "snapshot.json"), original);
  const other = join(root, "other");
  await mkdir(other);
  await expect(restoreFileBackup(backup, other)).rejects.toMatchObject({ code: "EEXIST" });
  await symlink(
    other,
    join(backup, "objects", "ab"),
    process.platform === "win32" ? "junction" : "dir"
  );
  await expect(restoreFileBackup(backup, restored)).rejects.toThrow("UNSAFE_DIRECTORY");
  await rm(join(backup, "manifest.json"));
  await expect(verifyFileBackup(backup)).rejects.toThrow();
});
