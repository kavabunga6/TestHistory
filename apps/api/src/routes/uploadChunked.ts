import { createHash } from "node:crypto";
import { mkdir, readFile, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { interruptedWriteWindowMs, readFileInto, unlinkIfPresent } from "../artifactObjectStore.js";
import {
  createArtifactStorageKey,
  defaultArtifactPolicy,
  mapWithConcurrency,
  parseArtifactStorageKey,
  type ArtifactObject,
  type ArtifactObjectStorePort,
  type ArtifactStorageKey
} from "@testhistory/artifacts";
import {
  type AppStore,
  type UploadChunkPayload,
  type UploadSession,
  type UploadSessionFile
} from "../store.js";

export function sha256(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

export async function persistUploadChunk(
  store: AppStore,
  session: UploadSession,
  file: UploadSessionFile,
  chunkIndex: number,
  content: Buffer,
  digest = sha256(content),
  storageKey = uploadChunkStorageKey(session.id, file.path, chunkIndex, digest)
): Promise<UploadChunkPayload> {
  if (store.driver !== "memory") {
    await store.artifactObjects.putObject({
      key: storageKey,
      body: content,
      originalBytes: content.byteLength,
      storedBytes: content.byteLength,
      sha256: digest,
      compression: "none",
      contentType: "application/octet-stream"
    });
    return {
      storage: "object",
      bytes: content.byteLength,
      sha256: digest,
      storageKey
    };
  }
  const fullPath = uploadChunkStoragePath(storageKey);
  // All chunks in this session share one spool directory. Only create it
  // when missing, including after an interrupted first write.
  try {
    await writeFile(fullPath, content, { mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(dirname(fullPath), { recursive: true, mode: 0o700 });
    await writeFile(fullPath, content, { mode: 0o600 });
  }
  return {
    storage: "filesystem",
    bytes: content.byteLength,
    sha256: digest,
    storageKey
  };
}

export async function readUploadChunk(
  chunk: UploadChunkPayload,
  objectStore?: ArtifactObjectStorePort,
  destination?: Buffer,
  sessionId?: string
): Promise<Buffer> {
  const body = await verifiedChunkBody(chunk, objectStore, sessionId, destination);
  if (!body) throw new Error("Upload chunk payload is missing or invalid");
  return body;
}

function matchesChunk(
  object: Omit<ArtifactObject, "body"> | undefined,
  key: ArtifactStorageKey,
  chunk: UploadChunkPayload
) {
  return (
    object?.key === key &&
    object.storedBytes === chunk.bytes &&
    object.originalBytes === chunk.bytes &&
    object.compression === "none" &&
    object.sha256 === chunk.sha256
  );
}

// A HEAD can validate metadata before queueing. Before reusing bytes or
// importing them, compare the body itself with the accepted session record.
async function verifiedChunkBody(
  chunk: UploadChunkPayload,
  objectStore?: ArtifactObjectStorePort,
  sessionId?: string,
  destination?: Buffer
): Promise<Buffer | undefined> {
  let body: Buffer | undefined;
  if (chunk.storage === "memory") {
    body = chunk.buffer;
  } else {
    if (!chunk.storageKey) return;
    const key =
      sessionId === undefined
        ? parseArtifactStorageKey(chunk.storageKey).storageKey
        : sessionChunkKey(sessionId, chunk.storageKey);
    if (chunk.storage === "object") {
      const object = await objectStore?.getObject(key, destination);
      if (!object || !matchesChunk(object, key, chunk)) return;
      body = object.body;
    } else {
      const path = uploadChunkStoragePath(key);
      body = destination ? await readFileInto(path, destination) : await readFile(path);
    }
  }
  if (body && body.byteLength === chunk.bytes && sha256(body) === chunk.sha256) return body;
}

export async function uploadChunkIntact(
  sessionId: string,
  chunk: UploadChunkPayload,
  objectStore: ArtifactObjectStorePort
) {
  try {
    return (await verifiedChunkBody(chunk, objectStore, sessionId)) !== undefined;
  } catch (error) {
    if (chunk.storage === "filesystem" && (error as NodeJS.ErrnoException).code === "ENOENT")
      return false;
    throw error;
  }
}

export function uploadChunkStorageKey(
  sessionId: string,
  filePath: string,
  chunkIndex: number,
  digest: string,
  attempt?: string
): ArtifactStorageKey {
  // Keep the original address for first attempts. A retry while that write
  // is unaccounted for must have its own address, even for identical bytes.
  const parts = ["upload-chunk", sessionId, filePath, String(chunkIndex), digest];
  if (attempt) parts.push(attempt);
  const artifactId = createHash("sha256").update(parts.join("\0")).digest("hex");
  return createArtifactStorageKey({ launchId: sessionId, kind: "unknown", artifactId });
}

function uploadChunkStoragePath(storageKey: string): string {
  return join(".tmp", "testhistory-upload-buffer", `${storageKey}.chunk`);
}

function sessionChunkKey(sessionId: string, raw: string): ArtifactStorageKey {
  const key = parseArtifactStorageKey(raw);
  if (key.launchId !== sessionId || key.kind !== "unknown") {
    throw new Error("Upload chunk does not belong to this session");
  }
  return key.storageKey;
}

export async function uploadChunkAvailable(
  sessionId: string,
  chunk: UploadChunkPayload,
  objectStore: ArtifactObjectStorePort
): Promise<boolean> {
  if (chunk.storage === "memory") return chunk.buffer?.byteLength === chunk.bytes;
  if (!chunk.storageKey) return false;
  const key = sessionChunkKey(sessionId, chunk.storageKey);
  if (chunk.storage === "filesystem") {
    try {
      const info = await stat(uploadChunkStoragePath(key));
      return info.isFile() && info.size === chunk.bytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }
  return matchesChunk(await objectStore.headObject(key), key, chunk);
}

export async function assembleFile(
  file: UploadSessionFile,
  objectStore?: ArtifactObjectStorePort
): Promise<Buffer> {
  const [assembled] = await assembleSessionFiles([file], objectStore);
  return assembled!.content;
}

export class UploadPolicyMismatch extends Error {}

export async function assembleSessionFiles(
  files: UploadSessionFile[],
  objectStore?: ArtifactObjectStorePort,
  policy = defaultArtifactPolicy()
) {
  return planSessionAssembly(files, policy).assemble(objectStore);
}

// Calculate the actual reservation from the chunks, never from a client-supplied total.
export function planSessionAssembly(files: UploadSessionFile[], policy = defaultArtifactPolicy()) {
  const reads: { fileIndex: number; chunk: UploadChunkPayload; offset: number }[] = [];
  let total = 0;
  for (const [fileIndex, file] of files.entries()) {
    if (
      !Number.isSafeInteger(file.totalChunks) ||
      file.totalChunks < 1 ||
      file.totalChunks !== file.chunks.size ||
      file.totalChunks !== file.receivedChunks
    )
      throw new Error("Upload chunk is missing or invalid");
    if (reads.length + file.totalChunks > policy.maxUploadChunks) throw new UploadPolicyMismatch();
    let offset = 0;
    for (let index = 0; index < file.totalChunks; index++) {
      const chunk = file.chunks.get(index);
      if (!chunk || !Number.isSafeInteger(chunk.bytes) || chunk.bytes < 0) {
        throw new Error("Upload chunk is missing or invalid");
      }
      if (chunk.bytes > policy.chunkBytes) throw new UploadPolicyMismatch();
      reads.push({ fileIndex, chunk, offset });
      offset += chunk.bytes;
    }
    total += offset;
    if (
      !Number.isSafeInteger(total) ||
      offset !== file.receivedBytes ||
      (file.totalBytes !== undefined && file.totalBytes !== offset)
    )
      throw new Error("Upload byte counts are inconsistent");
    if (total > policy.maxUploadSessionBytes || offset > policy.maxArtifactBytes)
      throw new UploadPolicyMismatch();
  }
  return { bytes: total, assemble };

  async function assemble(objectStore?: ArtifactObjectStorePort, sessionId?: string) {
    const output = files.map(({ path, receivedBytes }) => ({
      path,
      content: Buffer.alloc(receivedBytes)
    }));
    await mapWithConcurrency(
      reads,
      policy.maxUploadConcurrency,
      async ({ fileIndex, chunk, offset }) => {
        const target = output[fileIndex]!.content.subarray(offset, offset + chunk.bytes);
        const body = await readUploadChunk(chunk, objectStore, target, sessionId);
        if (body !== target) body.copy(target);
      }
    );
    return output;
  }
}

export async function clearSessionChunks(
  session: UploadSession,
  reason: NonNullable<UploadSession["cleanup"]>["reason"],
  objectStore?: ArtifactObjectStorePort
) {
  const pending = (session.pendingChunkKeys ?? []).map((key) => sessionChunkKey(session.id, key));
  const keys = new Set(pending);
  const spoolFiles: string[] = [];
  for (const file of session.files.values()) {
    for (const chunk of file.chunks.values()) {
      if (chunk.storage === "memory") continue;
      if (chunk.storageKey === undefined) throw new Error("Upload chunk key is missing");
      const key = sessionChunkKey(session.id, chunk.storageKey);
      if (chunk.storage === "object") {
        keys.add(key);
      } else {
        spoolFiles.push(uploadChunkStoragePath(key));
      }
    }
  }

  if (spoolFiles.length) {
    await mapWithConcurrency(
      spoolFiles,
      defaultArtifactPolicy().maxUploadConcurrency,
      unlinkIfPresent
    );
    // Remove only empty, session-specific directories. A concurrent or
    // untracked file must never be removed as a side effect of cleanup.
    const directory = dirname(spoolFiles[0]!);
    for (const dir of [directory, dirname(directory)]) {
      try {
        await rmdir(dir);
      } catch (error) {
        if (
          !["ENOENT", "ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")
        )
          throw error;
      }
    }
  }
  let unresolved: string[] = [];
  if (keys.size > 0) {
    if (!objectStore) throw new Error("Upload chunk storage is unavailable");
    const started = Date.now();
    const { deleted, missing } = await objectStore.deleteObjects([...keys]);
    const confirmed = new Set([...deleted, ...missing]);
    if ([...keys].some((key) => !confirmed.has(key))) {
      throw new Error("Upload chunk deletion is unconfirmed");
    }
    if (
      pending.length &&
      started < Date.parse(session.closedAt ?? session.updatedAt) + interruptedWriteWindowMs
    ) {
      const absent = new Set(missing);
      unresolved = pending.filter((key) => absent.has(key));
    }
  }
  const unchanged =
    unresolved.length > 0 &&
    unresolved.length === pending.length &&
    Array.from(session.files.values()).every((file) => !file.chunks.size);
  for (const file of session.files.values()) file.chunks.clear();
  if (unresolved.length) {
    session.pendingChunkKeys = unresolved;
    session.cleanup = { reason };
    return !unchanged;
  }
  delete session.pendingChunkKeys;
  session.cleanup = { reason, chunksClearedAt: new Date().toISOString() };
  return true;
}
