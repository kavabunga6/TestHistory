import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import { normalizeArtifactPolicy, type ArtifactObjectStorePort } from "@testhistory/artifacts";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  createFileArtifactObjectStore,
  createMemoryArtifactObjectStore
} from "../artifactObjectStore.js";
import type { UploadSessionFile } from "../store.js";
import { assembleSessionFiles, sha256, uploadChunkStorageKey } from "./uploadChunked.js";

async function fileFromParts(path: string, parts: Buffer[], provider: ArtifactObjectStorePort) {
  const size = parts.reduce((n, b) => n + b.length, 0);
  const file: UploadSessionFile = {
    path,
    totalChunks: parts.length,
    receivedChunks: parts.length,
    totalBytes: size,
    receivedBytes: size,
    chunks: new Map()
  };
  // Insert in reverse order. Byte offsets must be computed in index order.
  for (let i = parts.length - 1; i >= 0; i--) {
    const body = parts[i]!;
    const digest = sha256(body);
    const key = uploadChunkStorageKey("assembly", path, i, digest);
    await provider.putObject({
      key,
      body,
      originalBytes: body.length,
      storedBytes: body.length,
      compression: "none",
      sha256: digest
    });
    file.chunks.set(i, { storage: "object", bytes: body.length, sha256: digest, storageKey: key });
  }
  return file;
}

describe("bounded session assembly", () => {
  it("preserves arbitrary partitions, empty parts, file order and concurrent read bounds on retries", async () => {
    let seed = 21729;
    const pick = (max: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max;
    for (let n = 0; n < 28; n++) {
      const storage = createMemoryArtifactObjectStore();
      const policy = normalizeArtifactPolicy({ maxUploadConcurrency: 1 + pick(6) });
      const inputs = Array.from({ length: 1 + pick(8) }, () =>
        Array.from({ length: 1 + pick(13) }, () => Buffer.alloc(pick(47), pick(256)))
      );
      const files = await Promise.all(
        inputs.map((parts, i) => fileFromParts("file-" + i, parts, storage))
      );
      const get = storage.getObject;
      let active = 0,
        peak = 0;
      storage.getObject = async (key) => {
        peak = Math.max(peak, ++active);
        await tick();
        if (key.endsWith("a")) await tick();
        active--;
        return get(key);
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        const assembled = await assembleSessionFiles(files, storage, policy);
        expect(assembled.map((f) => f.path)).toEqual(files.map((f) => f.path));
        for (const [i, output] of assembled.entries()) {
          expect(output.content.equals(Buffer.concat(inputs[i]!))).toBe(true);
          output.content.fill(0);
        }
        expect(active).toBe(0);
        expect(peak).toBeLessThanOrEqual(policy.maxUploadConcurrency);
      }
    }
  });

  it("drains started work on failure, validates actual bytes and retries without losing input", async () => {
    const storage = createMemoryArtifactObjectStore();
    const parts = Array.from({ length: 22 }, (_, i) => Buffer.alloc(10, i));
    const file = await fileFromParts("sample", parts, storage);
    const get = storage.getObject;
    let active = 0,
      calls = 0;
    storage.getObject = async (key) => {
      const call = ++calls;
      active++;
      await tick();
      if (call !== 1) await tick();
      active--;
      const value = await get(key);
      if (call === 1) value!.body.fill(42);
      return value;
    };
    await expect(
      assembleSessionFiles([file], storage, normalizeArtifactPolicy({ maxUploadConcurrency: 3 }))
    ).rejects.toThrow("invalid");
    expect(active).toBe(0);
    expect(calls).toBe(3);
    expect(file.chunks.size).toBe(parts.length);
    expect((await assembleSessionFiles([file], storage))[0]!.content).toEqual(Buffer.concat(parts));
  });

  it("rejects malformed or oversized byte layouts before reserving buffers or touching storage", async () => {
    const provider = createMemoryArtifactObjectStore();
    const file = await fileFromParts("parts", [Buffer.alloc(2), Buffer.alloc(3)], provider);
    const read = vi.spyOn(provider, "getObject");
    const policy = normalizeArtifactPolicy({
      chunkBytes: 3,
      maxArtifactBytes: 5,
      maxUploadSessionBytes: 9
    });
    for (const delta of [-1, 1, 1e12, NaN, Infinity, 0.5]) {
      for (const prop of [
        "receivedBytes",
        "totalBytes",
        "totalChunks",
        "receivedChunks"
      ] as const) {
        const bad = { ...file, [prop]: file[prop]! + delta };
        await expect(assembleSessionFiles([bad], provider, policy)).rejects.toThrow();
      }
    }
    await expect(assembleSessionFiles([file, file], provider, policy)).rejects.toThrow();
    await expect(
      assembleSessionFiles([file], provider, { ...policy, maxUploadChunks: 1 })
    ).rejects.toThrow();
    file.chunks.delete(0);
    await expect(assembleSessionFiles([file], provider, policy)).rejects.toThrow("missing");
    expect(read).not.toHaveBeenCalled();
  });

  it("reads file objects straight into disjoint regions and refuses truncated or extended chunks", async () => {
    const root = await mkdtemp(join(tmpdir(), "th-assemble-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const storage = createFileArtifactObjectStore(root);
    const parts = [Buffer.from("one"), Buffer.alloc(0), Buffer.from("two")];
    const file = await fileFromParts("parts", parts, storage);
    const read = vi.spyOn(storage, "getObject");
    const [assembled] = await assembleSessionFiles([file], storage);
    expect(assembled!.content.toString()).toBe("onetwo");
    expect(read.mock.calls.map(([, dest]) => dest?.byteOffset)).toEqual([0, 3, 3]);
    for (const [, dest] of read.mock.calls) expect(dest?.buffer).toBe(assembled!.content.buffer);
    const id = sha256(Buffer.from(file.chunks.get(0)!.storageKey!));
    for (const body of ["on", "ones", "bad"]) {
      await writeFile(join(root, id.slice(0, 2), id + ".bin"), body);
      await expect(assembleSessionFiles([file], storage)).rejects.toThrow();
    }
  });
});
