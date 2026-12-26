import { setImmediate } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppStore } from "../store.js";
import { assembleFile } from "./uploadChunked.js";
import { gate, uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("chunked upload interleavings", () => {
  it.each(["same", "other"])(
    "keeps the first PUT readable when the second sends %s data",
    async (content) => {
      const { store, open, put, state } = await uploadHarness();
      const id = await open({ path: "file", totalChunks: 1 });
      const writing = gate();
      const release = gate();
      const original = store.artifactObjects.putObject;
      const writes = vi
        .spyOn(store.artifactObjects, "putObject")
        .mockImplementation(async (object) => {
          writing.open();
          await release.wait;
          return original(object);
        });
      const first = put(id, 0, "same");
      await writing.wait;
      const second = put(id, 0, content);
      await setImmediate();
      release.open();
      const replies = await Promise.all([first, second]);

      expect(replies.map((reply) => reply.statusCode)).toEqual([
        200,
        content === "same" ? 200 : 409
      ]);
      expect(writes).toHaveBeenCalledTimes(1);
      expect(state(id)).toMatchObject({ receivedBytes: 4, receivedChunks: 1 });
      expect(state(id).pendingChunkKeys).toBeUndefined();
      await expect(
        assembleFile(state(id).files.get("file")!, store.artifactObjects)
      ).resolves.toEqual(Buffer.from("same"));
    }
  );

  it("uses the same lock for filesystem spooling and assembles out-of-order chunks", async () => {
    const { store, open, put, post, state } = await uploadHarness(createAppStore());
    const id = await open({ path: "file", totalChunks: 3 });
    const responses = await Promise.all([
      put(id, 1, "b"),
      put(id, 0, "a"),
      put(id, 0, "a"),
      put(id, 2, "c")
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200, 200]);
    const file = state(id).files.get("file")!;
    expect(file).toMatchObject({ receivedChunks: 3, receivedBytes: 3 });
    await expect(assembleFile(file, store.artifactObjects)).resolves.toEqual(Buffer.from("abc"));
    expect((await post(id, "abort")).statusCode).toBe(200);
    await expect(assembleFile(file, store.artifactObjects)).rejects.toMatchObject({
      code: "ENOENT"
    });
  });

  it("enforces declared, file and session limits over simultaneous chunks", async () => {
    vi.stubEnv("UPLOAD_CHUNK_BYTES", "3");
    vi.stubEnv("ARTIFACT_MAX_BYTES", "5");
    vi.stubEnv("UPLOAD_SESSION_MAX_BYTES", "7");
    const { open, put, state } = await uploadHarness();
    const id = await open({
      files: [
        { path: "file", totalChunks: 3 },
        { path: "declared", totalChunks: 3, totalBytes: 4 },
        { path: "other", totalChunks: 1 }
      ]
    });
    const overDeclared = await Promise.all([
      put(id, 0, "abc", "declared"),
      put(id, 1, "ef", "declared")
    ]);
    expect(overDeclared.map((r) => r.statusCode).sort()).toEqual([200, 413]);
    const overFile = await Promise.all([put(id, 0, "123", "file"), put(id, 1, "456", "file")]);
    expect(overFile.map((r) => r.statusCode).sort()).toEqual([200, 413]);
    const remaining = 7 - state(id).receivedBytes;
    const overSession = await Promise.all([
      put(id, 2, "x".repeat(remaining), "file"),
      put(id, 0, "z".repeat(remaining), "other")
    ]);
    expect(overSession.map((r) => r.statusCode).sort()).toEqual([200, 413]);
    expect(state(id)).toMatchObject({ receivedChunks: 3, receivedBytes: 7 });
    expect(state(id).pendingChunkKeys).toBeUndefined();
  });

  it.each(["abort", "complete", "expire"] as const)(
    "serializes %s with an in-flight write",
    async (action) => {
      const { app, store, open, put, post, state } = await uploadHarness();
      const id = await open({ path: "file", totalChunks: 1 });
      const writing = gate();
      const release = gate();
      const original = store.artifactObjects.putObject;
      const now = Date.now();
      const clock = vi.spyOn(Date, "now").mockReturnValue(now);
      const writes = vi
        .spyOn(store.artifactObjects, "putObject")
        .mockImplementationOnce(async (object) => {
          writing.open();
          await release.wait;
          return original(object);
        });

      const first = put(id, 0, "value");
      await writing.wait;
      if (action === "expire") clock.mockReturnValue(Date.parse(state(id).expiresAt));
      const finish =
        action === "expire"
          ? app
              .inject({ method: "GET", url: `/api/v1/uploads/${id}/session` })
              .then((reply) => reply)
          : post(id, action);
      await setImmediate();
      release.open();
      const [written, terminal] = await Promise.all([first, finish]);
      clock.mockRestore();

      expect(written.statusCode).toBe(action === "expire" ? 409 : 200);
      expect(terminal.statusCode).toBe(action === "complete" ? 202 : 200);
      const key = writes.mock.calls[0]![0].key;
      if (action === "complete") {
        expect(state(id).status).toBe("completed");
        expect((await post(id, "abort")).statusCode).toBe(409);
        expect((await post(id, "complete")).statusCode).toBe(409);
        expect(store.uploadJobs.size).toBe(1);
        expect(await store.artifactObjects.headObject(key)).toBeDefined();
        const worker = await post(state(id).completedJobId!, "process");
        expect(worker.statusCode).toBe(200);
      } else {
        expect(state(id).status).toBe(action === "abort" ? "aborted" : "expired");
      }
      expect(state(id).cleanup?.chunksClearedAt).toBeDefined();
      expect(state(id).files.get("file")?.chunks.size).toBe(0);
      expect(await store.artifactObjects.headObject(key)).toBeUndefined();
      expect((await put(id, 0, "value")).statusCode).toBe(409);
    }
  );
});
