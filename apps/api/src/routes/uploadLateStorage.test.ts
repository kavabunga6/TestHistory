import { type ArtifactObject } from "@testhistory/artifacts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toPersistentUploadSession, toUploadSession } from "../storeMappers.js";
import { interruptedWriteWindowMs } from "../artifactObjectStore.js";
import { assembleFile } from "./uploadChunked.js";
import { sweepUploadSessions } from "./uploadSessionLifecycle.js";
import { objectStoreFixture, uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("reconciling interrupted upload writes", () => {
  it("recovers a timed-out PUT that first becomes visible after abort and restart", async () => {
    const first = await uploadHarness();
    const id = await first.open({ path: "file", totalChunks: 1 });
    const objects = first.store.artifactObjects;
    const write = objects.putObject;
    const attempt = vi.spyOn(objects, "putObject").mockRejectedValueOnce(new Error("timeout"));
    expect((await first.put(id, 0, "delayed")).statusCode).toBe(500);
    const late = attempt.mock.calls[0]![0];
    const aborted = await first.post(id, "abort");
    expect(aborted.json().cleanup).toEqual({ reason: "aborted" });
    expect(aborted.body).not.toContain(late.key);
    const saved = toPersistentUploadSession(first.state(id));
    await first.app.close();

    const store = objectStoreFixture();
    store.artifactObjects = objects;
    store.uploadSessions.set(id, toUploadSession(saved));
    const restarted = await uploadHarness(store);
    expect(restarted.state(id).pendingChunkKeys).toEqual([late.key]);
    expect(restarted.state(id).cleanup?.chunksClearedAt).toBeUndefined();
    await write(late);
    expect(await sweepUploadSessions(store)).toBe(0);
    expect(await objects.headObject(late.key)).toBeUndefined();
    expect(restarted.state(id).pendingChunkKeys).toBeUndefined();
    expect(restarted.state(id).cleanup?.chunksClearedAt).toBeDefined();
  });

  it("preserves accepted bytes and reconciles every ordering of retry, close and late PUT", async () => {
    const { store, open, put, post, state } = await uploadHarness();
    const objects = store.artifactObjects;
    const write = objects.putObject;
    const attempts = vi.spyOn(objects, "putObject");
    let trial = 0;
    for (const retry of ["identical", "different"]) {
      for (const close of ["abort", "expire", "process"]) {
        for (const arrive of ["before-close", "after-close"]) {
          const label = [retry, close, arrive].join("/");
          const id = await open({ path: "sample-result.json", totalChunks: 1 });
          const original = JSON.stringify({
            uuid: `original-${trial}`,
            name: label,
            status: "passed"
          });
          const accepted = retry === "identical" ? original : original.replace("original", "other");
          trial++;
          attempts.mockRejectedValueOnce(new Error("timeout"));
          expect((await put(id, 0, original)).statusCode, label).toBe(500);
          const late = attempts.mock.lastCall![0];
          expect(state(id).receivedBytes, label).toBe(0);
          expect((await put(id, 0, accepted)).statusCode, label).toBe(200);
          const winner = attempts.mock.lastCall![0];
          expect(winner.key, label).not.toBe(late.key);
          if (arrive === "before-close") await write(late);
          if (close === "process") expect((await post(id, "complete")).statusCode, label).toBe(202);
          expect(await sweepUploadSessions(store), label).toBe(0);
          expect(state(id).pendingChunkKeys, label).toEqual([late.key]);
          const file = state(id).files.get("sample-result.json")!;
          expect((await assembleFile(file, objects)).toString(), label).toBe(accepted);
          expect(state(id).receivedChunks, label).toBe(1);
          if (close === "process") {
            const job = state(id).completedJobId!;
            expect((await post(job, "process")).statusCode, label).toBe(200);
            expect(store.uploadJobs.get(job)?.importedResults, label).toBe(1);
          } else if (close === "abort") {
            expect((await post(id, "abort")).statusCode, label).toBe(200);
          } else {
            state(id).expiresAt = new Date(0).toISOString();
            await sweepUploadSessions(store);
          }
          expect(await objects.headObject(winner.key), label).toBeUndefined();
          if (arrive === "after-close") {
            expect(state(id).cleanup?.chunksClearedAt, label).toBeUndefined();
            store.uploadSessions.set(id, toUploadSession(toPersistentUploadSession(state(id))));
            expect(await sweepUploadSessions(store), label).toBe(1);
            await write(late);
            expect(await sweepUploadSessions(store), label).toBe(0);
          }
          expect(await objects.headObject(late.key), label).toBeUndefined();
          expect(state(id).pendingChunkKeys, label).toBeUndefined();
          expect(state(id).cleanup?.chunksClearedAt, label).toBeDefined();
        }
      }
    }
  });

  it("bounds unresolved attempts and requires a successful final probe at the grace boundary", async () => {
    vi.stubEnv("UPLOAD_MAX_CHUNKS", "3");
    const { store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    const objects = store.artifactObjects;
    const write = objects.putObject;
    const outstanding: ArtifactObject[] = [];
    vi.spyOn(objects, "putObject").mockImplementation(async (object) => {
      outstanding.push(object);
      throw new Error("timeout");
    });
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await put(id, 0, "")).statusCode).toBe(attempt < 3 ? 500 : 413);
      expect(state(id).pendingChunkKeys).toHaveLength(Math.min(3, attempt + 1));
    }
    expect(new Set(outstanding.map((object) => object.key)).size).toBe(3);
    await write(outstanding[1]!);
    await post(id, "abort");
    expect(state(id).pendingChunkKeys).toEqual([outstanding[0]!.key, outstanding[2]!.key]);
    const finalProbe = Date.parse(state(id).closedAt!) + interruptedWriteWindowMs;
    const now = vi.spyOn(Date, "now").mockReturnValue(finalProbe - 1);
    const save = vi.spyOn(store.repositories.uploadSessions, "save");
    expect(await sweepUploadSessions(store)).toBe(1);
    expect(save).not.toHaveBeenCalled();
    store.uploadSessions.set(id, toUploadSession(toPersistentUploadSession(state(id))));
    now.mockReturnValue(finalProbe);
    const remove = vi.spyOn(objects, "deleteObjects").mockRejectedValueOnce(new Error("offline"));
    expect(await sweepUploadSessions(store)).toBe(1);
    expect(state(id).cleanup?.chunksClearedAt).toBeUndefined();
    await write(outstanding[0]!);
    expect(await sweepUploadSessions(store)).toBe(0);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(state(id).pendingChunkKeys).toBeUndefined();
    expect(state(id).cleanup?.chunksClearedAt).toBeDefined();
    for (const object of outstanding) expect(await objects.headObject(object.key)).toBeUndefined();
  });
});
