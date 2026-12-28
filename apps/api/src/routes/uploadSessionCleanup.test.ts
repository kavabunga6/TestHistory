import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArtifactStorageKey } from "@testhistory/artifacts";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { toPersistentUploadSession, toUploadSession } from "../storeMappers.js";
import { clearSessionChunks } from "./uploadChunked.js";
import { objectStoreFixture, uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => vi.restoreAllMocks());

describe("durable upload cleanup", () => {
  it("drains failed spool deletions, retries missing files and only removes empty session directories", async () => {
    const { open, put, state } = await uploadHarness(createAppStore());
    for (const foreign of [false, true]) {
      const count = 11;
      const id = await open({ path: "data", totalChunks: count });
      expect(id).toMatch(/^[a-z0-9-]+$/i);
      const root = join(".tmp", "testhistory-upload-buffer", id);
      onTestFinished(() => rm(root, { recursive: true, force: true }));
      for (let index = 0; index < count; index++) {
        expect((await put(id, index, "chunk" + index)).statusCode).toBe(200);
      }
      const session = state(id);
      const chunks = session.files.get("data")!.chunks;
      const blocked = join(
        ".tmp",
        "testhistory-upload-buffer",
        chunks.get(2)!.storageKey! + ".chunk"
      );
      const sibling = join(dirname(blocked), "unrelated");
      if (foreign) await writeFile(sibling, "leave in place");
      await unlink(blocked);
      await mkdir(blocked);
      await expect(clearSessionChunks(session, "aborted")).rejects.toThrow();
      expect(session.cleanup?.chunksClearedAt).toBeUndefined();
      expect(chunks.size).toBe(count);
      await rmdir(blocked);
      await clearSessionChunks(session, "aborted");
      expect(chunks.size).toBe(0);
      expect(session.cleanup?.chunksClearedAt).toBeDefined();
      if (foreign) expect(await readFile(sibling, "utf8")).toBe("leave in place");
      else await expect(readdir(root)).rejects.toMatchObject({ code: "ENOENT" });
    }
  });

  it.each(["readiness", "status", "launch", "close", "allure"] as const)(
    "expires and deletes stored objects through %s",
    async (operation) => {
      const { app, store, launch, open, put, state } = await uploadHarness();
      const id = await open({ path: "file", totalChunks: 2 });
      expect((await put(id, 0, "bytes")).statusCode).toBe(200);
      const session = state(id);
      const key = parseArtifactStorageKey(
        session.files.get("file")!.chunks.get(0)!.storageKey!
      ).storageKey;
      expect(await store.artifactObjects.headObject(key)).toBeDefined();
      session.expiresAt = new Date(0).toISOString();
      const url = {
        readiness: "/api/v1/ingestion/readiness",
        status: `/api/v1/uploads/${id}/status`,
        launch: `/api/v1/launches/${launch.id}/ingestion/status`,
        close: `/api/v1/launches/${launch.id}/close`,
        allure: `/api/rs/launch/${launch.id}/close`
      }[operation];
      const response = await app.inject({
        method: operation === "close" || operation === "allure" ? "POST" : "GET",
        url
      });
      expect(response.statusCode).toBe(200);
      expect(state(id)).toMatchObject({
        status: "expired",
        cleanup: { reason: "expired", chunksClearedAt: expect.any(String) }
      });
      expect(state(id).files.get("file")!.chunks.size).toBe(0);
      expect(await store.artifactObjects.headObject(key)).toBeUndefined();
    }
  );

  it("retains every key on a partial delete and resumes on startup from persisted session metadata", async () => {
    const { app, store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 2 });
    await put(id, 0, "one");
    await put(id, 1, "two");
    const keys = [...state(id).files.get("file")!.chunks.values()].map(
      (chunk) => parseArtifactStorageKey(chunk.storageKey!).storageKey
    );
    await expect(clearSessionChunks(state(id), "aborted")).rejects.toThrow("unavailable");
    const remove = store.artifactObjects.deleteObjects;
    const spy = vi
      .spyOn(store.artifactObjects, "deleteObjects")
      .mockImplementationOnce(async ([first]) => remove([first!]))
      .mockRejectedValueOnce(new Error("storage is temporarily unavailable"));
    expect((await post(id, "abort")).statusCode).toBe(200);
    expect(state(id).cleanup).toEqual({ reason: "aborted" });
    expect(state(id).files.get("file")!.chunks.size).toBe(2);
    const status = await app.inject({ method: "GET", url: `/api/v1/uploads/${id}/status` });
    expect(status.body).toContain("upload.session.cleanup_pending");
    expect(status.body).not.toContain("were cleared");
    expect(status.body).not.toContain(keys[0]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await store.artifactObjects.headObject(keys[1]!)).toBeDefined();

    const persisted = toPersistentUploadSession(state(id));
    await app.close();
    const restarted = objectStoreFixture();
    restarted.artifactObjects = store.artifactObjects;
    restarted.launches.set(
      persisted.launchId,
      structuredClone(store.launches.get(persisted.launchId)!)
    );
    restarted.uploadSessions.set(id, toUploadSession(persisted));
    const resumed = await uploadHarness(restarted);
    expect(resumed.state(id).cleanup?.chunksClearedAt).toBeDefined();
    expect(resumed.state(id).files.get("file")!.chunks.size).toBe(0);
    for (const key of keys) expect(await store.artifactObjects.headObject(key)).toBeUndefined();
    expect((await resumed.post(id, "abort")).statusCode).toBe(200);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("keeps a completed worker job intact when object cleanup fails", async () => {
    const { app, store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "one-result.json", totalChunks: 1 });
    const data = JSON.stringify({ uuid: "kept", name: "test", status: "passed" });
    await put(id, 0, data);
    const otherApi = await app.inject({ method: "POST", url: `/api/rs/session/${id}/close` });
    expect(otherApi.statusCode).toBe(404);
    expect((await post(id, "complete")).statusCode).toBe(202);
    const jobId = state(id).completedJobId!;
    vi.spyOn(store.artifactObjects, "deleteObjects").mockRejectedValueOnce(
      new Error("unavailable")
    );
    const worker = await post(jobId, "process");
    expect(worker.statusCode).toBe(200);
    expect(state(id).cleanup).toEqual({ reason: "completed" });
    expect(store.uploadJobs.get(jobId)).toMatchObject({ status: "completed", importedResults: 1 });
    const repeat = await post(jobId, "process");
    expect(repeat.json()).toMatchObject({ idempotent: true, job: { importedResults: 1 } });
    expect(state(id).cleanup?.chunksClearedAt).toBeDefined();
    expect(store.uploadJobs.size).toBe(1);
  });

  it("keeps the keys if marking a successful cleanup fails and retries missing objects", async () => {
    const { store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    await put(id, 0, "bytes");
    const save = store.repositories.uploadSessions.save;
    const spy = vi
      .spyOn(store.repositories.uploadSessions, "save")
      .mockImplementationOnce(save)
      .mockRejectedValueOnce(new Error("commit failed"));
    expect((await post(id, "abort")).statusCode).toBe(200);
    expect(state(id).cleanup).toEqual({ reason: "aborted" });
    expect(state(id).files.get("file")!.chunks.size).toBe(1);
    expect((await post(id, "abort")).statusCode).toBe(200);
    expect(state(id).cleanup?.chunksClearedAt).toBeDefined();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("blocks deletion of a closed launch until the last cleanup can finish", async () => {
    const { app, store, launch, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    await put(id, 0, "bytes");
    const fail = vi
      .spyOn(store.artifactObjects, "deleteObjects")
      .mockRejectedValue(new Error("offline"));
    await post(id, "abort");
    const url = `/api/v1/launches/${launch.id}`;
    expect((await app.inject({ method: "POST", url: url + "/close" })).statusCode).toBe(200);
    expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(409);
    expect(state(id).files.get("file")!.chunks.size).toBe(1);
    fail.mockRestore();
    expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(200);
    expect(store.uploadSessions.has(id)).toBe(false);
  });

  it("persists pending cleanup in a real file snapshot and removes the original object on restart", async () => {
    const directory = await mkdtemp(join(tmpdir(), "testhistory-upload-"));
    const file = join(directory, "state.json");
    const first = createFileBackedAppStore(file, { autosaveMs: 60_000 });
    try {
      const { app, open, put, post, state } = await uploadHarness(first);
      const id = await open({ path: "file", totalChunks: 1 });
      await put(id, 0, "bytes");
      const key = parseArtifactStorageKey(
        state(id).files.get("file")!.chunks.get(0)!.storageKey!
      ).storageKey;
      vi.spyOn(first.artifactObjects, "deleteObjects").mockRejectedValueOnce(new Error("offline"));
      await post(id, "abort");
      expect(state(id).cleanup).toEqual({ reason: "aborted" });
      await app.close();
      await first.closePersistence?.();

      const second = createFileBackedAppStore(file);
      try {
        expect(await second.artifactObjects.headObject(key)).toBeDefined();
        expect(second.uploadSessions.get(id)?.cleanup).toEqual({ reason: "aborted" });
        const resumed = await uploadHarness(second);
        expect(resumed.state(id).cleanup?.chunksClearedAt).toBeDefined();
        expect(await second.artifactObjects.headObject(key)).toBeUndefined();
        await resumed.app.close();
      } finally {
        await second.closePersistence?.();
      }
    } finally {
      await first.closePersistence?.();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
