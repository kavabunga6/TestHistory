import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { parseArtifactStorageKey } from "@testhistory/artifacts";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import * as postgres from "../persistence/postgres.js";
import { hydratePostgresAppStore } from "../postgresAppStore.js";
import { createRuntimeAppStore } from "../runtimeStore.js";
import { createAppStore } from "../store.js";
import { toPersistentLaunch, toPersistentProject } from "../storeMappers.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { assembleFile, readUploadChunk, sha256 } from "./uploadChunked.js";
import { sweepUploadSessions } from "./uploadSessionLifecycle.js";
import { uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => vi.restoreAllMocks());

// Keep the bucket across new S3 clients, but give each read a fresh copy.
function mockBucket() {
  const bucket = new Map<string, { bytes: Buffer; Metadata: Record<string, string> }>();
  const send = async (command: unknown, options: unknown) => {
    expect(options).toMatchObject({ abortSignal: expect.any(AbortSignal) });
    if (command instanceof PutObjectCommand) {
      const { Key, Body, Metadata } = command.input;
      if (!Key || !Metadata || !Buffer.isBuffer(Body)) throw new Error("Missing S3 payload");
      bucket.set(Key, { bytes: Buffer.from(Body), Metadata });
      return {};
    }
    if (command instanceof DeleteObjectsCommand) {
      const Deleted = command.input.Delete!.Objects!;
      for (const { Key } of Deleted) bucket.delete(Key!);
      return { Deleted };
    }
    if (command instanceof GetObjectCommand || command instanceof HeadObjectCommand) {
      const object = bucket.get(command.input.Key!);
      if (!object) throw Object.assign(new Error("Missing"), { name: "NoSuchKey" });
      return {
        Metadata: object.Metadata,
        ContentLength: object.bytes.length,
        Body: { transformToByteArray: async () => Buffer.from(object.bytes) }
      };
    }
    throw new Error("Unexpected S3 command");
  };
  vi.spyOn(S3Client.prototype, "send").mockImplementation(send);
  return bucket;
}

describe("chunk durability and integrity", () => {
  it.each(["directory", "s3"])(
    "keeps PostgreSQL bytes across fresh API stores using %s",
    async (backend) => {
      const directory = await mkdtemp(join(tmpdir(), "testhistory-pg-objects-"));
      onTestFinished(() => rm(directory, { recursive: true, force: true }));
      const bucket = mockBucket();
      const env = {
        TESTHISTORY_DATABASE_URL: "postgres://db.internal/testhistory",
        TESTHISTORY_ARTIFACT_DIR: "  " + directory + "  ",
        ...(backend === "s3" ? { S3_BUCKET: "evidence" } : {})
      };
      const source = createAppStore();
      const projectId = "test-upload-session";
      ensureAllureCtlProject(source, projectId);
      const launch = createAllureCtlLaunch(source, projectId, {});
      vi.spyOn(postgres, "createPostgresPersistence").mockResolvedValue({
        ...source,
        async readStartup(sink) {
          sink.project(toPersistentProject(source.projects.get(projectId)!));
          sink.launch(toPersistentLaunch(launch));
        }
      });
      const first = await uploadHarness(await createRuntimeAppStore(env));
      const restart = () => hydratePostgresAppStore(source, env);
      const path = "restart-result.json";
      const parts = ["", '{"uuid":"restart",', '"name":"тест 🧪",', '"status":"passed"}'];
      const bytes = Buffer.from(parts.join(""));
      const id = await first.open({ path, totalChunks: parts.length, totalBytes: bytes.length });
      for (const index of [2, 0, 3, 1]) {
        expect((await first.put(id, index, parts[index]!)).statusCode).toBe(200);
      }
      expect(bucket.size).toBe(backend === "s3" ? parts.length : 0);
      expect((await readdir(directory)).length > 0).toBe(backend === "directory");
      await first.app.close();

      const retry = await uploadHarness(await restart());
      const objects = retry.store.artifactObjects;
      const file = retry.state(id).files.get(path)!;
      expect(await assembleFile(file, objects)).toEqual(bytes);
      const writes = vi.spyOn(objects, "putObject");
      const reads = vi.spyOn(objects, "getObject");
      for (const [index, part] of parts.entries()) {
        expect((await retry.put(id, index, part + "!")).statusCode).toBe(409);
        expect((await retry.put(id, index, part)).statusCode).toBe(200);
        expect(retry.state(id)).toMatchObject({
          receivedBytes: bytes.length,
          receivedChunks: parts.length
        });
      }
      expect((await retry.post(id, "complete")).statusCode).toBe(202);
      expect(writes).not.toHaveBeenCalled();
      expect(reads).toHaveBeenCalledTimes(parts.length);
      await retry.app.close();

      const worker = await uploadHarness(await restart());
      const job = worker.state(id).completedJobId!;
      const get = vi.spyOn(worker.store.artifactObjects, "getObject");
      expect((await worker.post(job, "process")).json().job).toMatchObject({ importedResults: 1 });
      expect(get).toHaveBeenCalledTimes(parts.length);
      await worker.app.close();
      const restored = await restart();
      expect(restored.uploadSessions.get(id)?.cleanup?.chunksClearedAt).toBeDefined();
      for (const chunk of file.chunks.values()) {
        const key = parseArtifactStorageKey(chunk.storageKey!).storageKey;
        expect(await restored.artifactObjects.headObject(key)).toBeUndefined();
      }
      const [artifact] = restored.artifacts.values();
      expect((await restored.artifactObjects.getObject(artifact!.storageKey))?.body).toEqual(bytes);
    }
  );

  it("rejects a damaged body on retry and import until the accepted bytes are restored", async () => {
    const { store, open, put, post, state, launch } = await uploadHarness();
    const objects = store.artifactObjects;
    const putObject = objects.putObject;
    const writes = vi.spyOn(objects, "putObject");
    const reads = vi.spyOn(objects, "getObject");
    const path = "valid-result.json";
    let imported = 0;
    for (const fault of ["same-length", "truncated", "extended", "missing", "offline"]) {
      const data = JSON.stringify({ uuid: "original-" + fault, name: "test", status: "passed" });
      const id = await open({ path, totalChunks: 1 });
      expect((await put(id, 0, data)).statusCode).toBe(200);
      const chunk = state(id).files.get(path)!.chunks.get(0)!;
      const key = parseArtifactStorageKey(chunk.storageKey!).storageKey;
      const original = (await objects.getObject(key))!;
      const damage = async () => {
        if (fault === "offline") {
          reads.mockRejectedValueOnce(new Error("private provider details"));
        } else if (fault === "missing") {
          await objects.deleteObjects([key]);
        } else {
          const body =
            fault === "same-length"
              ? Buffer.from(data.replace("original", "tampered"))
              : fault === "truncated"
                ? original.body.subarray(1)
                : Buffer.from(data + " ");
          await putObject({ ...original, body });
        }
      };
      await damage();
      writes.mockClear();
      const rejected = await put(id, 0, data);
      expect(rejected.statusCode, fault).toBe(fault === "offline" ? 503 : 409);
      expect(rejected.body).not.toContain(key);
      expect(rejected.body).not.toContain("private provider details");
      expect(writes).not.toHaveBeenCalled();
      expect(state(id)).toMatchObject({ receivedChunks: 1, receivedBytes: original.body.length });
      if (fault === "missing") await putObject(original);
      expect((await post(id, "complete")).statusCode, fault).toBe(202);
      const job = state(id).completedJobId!;
      if (fault === "missing" || fault === "offline") await damage();
      const failure = await post(job, "process");
      expect(failure.statusCode, fault).toBe(409);
      expect(failure.json()).toMatchObject({ retryable: true, job: { status: "queued" } });
      expect(failure.body).not.toContain(key);
      expect(await sweepUploadSessions(store)).toBe(0);
      expect(store.uploadJobs.get(job)).toMatchObject({ status: "queued", importedResults: 0 });
      expect(state(id).cleanup).toBeUndefined();
      expect(state(id).files.get(path)?.chunks.get(0)).toEqual(chunk);
      expect(store.launches.get(launch.id)?.results).toHaveLength(imported);
      expect(writes).not.toHaveBeenCalled();
      await putObject(original);
      expect((await post(job, "process")).json().job.importedResults).toBe(1);
      expect(store.launches.get(launch.id)?.results).toHaveLength(++imported);
      expect(state(id).cleanup?.chunksClearedAt).toBeDefined();
    }
  });

  it("checks raw length and SHA-256 for generated binary payloads including empty chunks", async () => {
    for (const size of [0, 1, 2, 3, 31, 32, 63, 64, 255, 256, 4097]) {
      const buffer = Buffer.from(Array.from({ length: size }, (_, i) => (size + 31 * i) % 256));
      const chunk = { storage: "memory" as const, bytes: size, sha256: sha256(buffer), buffer };
      expect(await readUploadChunk(chunk)).toEqual(buffer);
      await expect(readUploadChunk({ ...chunk, bytes: size + 1 })).rejects.toThrow("invalid");
      for (const offset of new Set([0, Math.floor(size / 2), size - 1])) {
        if (!size) break;
        const changed = Buffer.from(buffer);
        changed[offset] = changed[offset]! ^ 1;
        await expect(readUploadChunk({ ...chunk, buffer: changed })).rejects.toThrow("invalid");
      }
    }
  });

  it("does not adopt corrupted bytes from a timed-out PUT with intact metadata", async () => {
    const { store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    const objects = store.artifactObjects;
    const write = objects.putObject;
    const writes = vi.spyOn(objects, "putObject").mockImplementationOnce(async (input) => {
      await write({ ...input, body: Buffer.from("wrong") });
      throw new Error("acknowledgement lost");
    });
    expect((await put(id, 0, "right")).statusCode).toBe(500);
    const pending = writes.mock.calls[0]![0].key;
    expect((await put(id, 0, "right")).statusCode).toBe(200);
    expect(state(id).pendingChunkKeys).toEqual([pending]);
    const file = state(id).files.get("file")!;
    expect(file.chunks.get(0)?.storageKey).not.toBe(pending);
    expect(await assembleFile(file, objects)).toEqual(Buffer.from("right"));
    expect((await post(id, "abort")).statusCode).toBe(200);
    expect(await objects.headObject(pending)).toBeUndefined();
  });
});
