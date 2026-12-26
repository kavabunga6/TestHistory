import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { interruptedWriteWindowMs } from "../artifactObjectStore.js";
import {
  createArtifactStorageKey,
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
  // Artifact storage keys are intentionally hierarchical (launch/kind/id).
  // Keep the same opaque key shape for the local spool, but create its full
  // parent tree before writing the chunk.
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content);
  return {
    storage: "filesystem",
    bytes: content.byteLength,
    sha256: digest,
    storageKey
  };
}

export async function readUploadChunk(
  chunk: UploadChunkPayload,
  objectStore?: ArtifactObjectStorePort
): Promise<Buffer> {
  const body = await verifiedChunkBody(chunk, objectStore);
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
  sessionId?: string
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
      const object = await objectStore?.getObject(key);
      if (!object || !matchesChunk(object, key, chunk)) return;
      body = object.body;
    } else {
      body = await readFile(uploadChunkStoragePath(key));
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
  const chunks = await Promise.all(
    Array.from({ length: file.totalChunks }, async (_, index) => {
      const chunk = file.chunks.get(index);
      if (chunk === undefined) throw new Error("Upload chunk is missing");
      return readUploadChunk(chunk, objectStore);
    })
  );
  return Buffer.concat(chunks);
}

export async function clearSessionChunks(
  session: UploadSession,
  reason: NonNullable<UploadSession["cleanup"]>["reason"],
  objectStore?: ArtifactObjectStorePort
) {
  const pending = (session.pendingChunkKeys ?? []).map((key) => sessionChunkKey(session.id, key));
  const keys = new Set(pending);
  for (const file of session.files.values()) {
    for (const chunk of file.chunks.values()) {
      if (chunk.storage === "memory") continue;
      if (chunk.storageKey === undefined) throw new Error("Upload chunk key is missing");
      const key = sessionChunkKey(session.id, chunk.storageKey);
      if (chunk.storage === "object") {
        keys.add(key);
      } else {
        await rm(uploadChunkStoragePath(key), { force: true });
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
