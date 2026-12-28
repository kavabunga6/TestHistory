import { randomUUID } from "node:crypto";
import {
  defaultArtifactPolicy,
  mapWithConcurrency,
  type ArtifactStorageKey
} from "@testhistory/artifacts";
import type { AppStore, Launch, UploadChunkPayload, UploadJob, UploadSession } from "../store.js";
import {
  decodeChunk,
  getIncompleteFiles,
  normalizeOptionalChunkedPath,
  resolveSessionFile
} from "./uploadChunkValidation.js";
import {
  persistUploadChunk,
  sha256,
  uploadChunkAvailable,
  uploadChunkIntact,
  uploadChunkStorageKey
} from "./uploadChunked.js";
import { ensureLaunchAcceptsUploads } from "./uploadAdmission.js";
import { hasExpired, retireSession } from "./uploadSessionLifecycle.js";
import {
  isAllureCtlSession,
  type SessionChange,
  type SessionCommand
} from "./uploadSessionStore.js";
import type { ChunkEncoding } from "./uploadTypes.js";
import { compatibilityKindFromPath, metadataError, metadataUsage } from "./uploadMetadata.js";

export type ChunkRequest = {
  content: string;
  path?: string;
  contentEncoding?: ChunkEncoding;
  sha256?: string;
};

function chunkedUploadError(store: AppStore, session: UploadSession): SessionChange | undefined {
  if (isAllureCtlSession(session)) {
    return {
      session,
      error: { code: 409, body: { message: "Expected a chunked upload session" } }
    };
  }
  const launch = store.launches.get(session.launchId) as Launch | undefined;
  if (!launch) {
    return { session, error: { code: 404, body: { message: "Launch not found" } } };
  }
  const error = ensureLaunchAcceptsUploads(launch);
  if (error) return { session, error: { code: 409, body: error } };
}

// Another API can win this index between reservation and the actual write.
// Only release this command's own intent before its first object PUT. Other
// pending keys may still represent writes with a lost acknowledgement.
function unusedReservation(session: UploadSession, key?: ArtifactStorageKey): SessionChange {
  if (!key || !session.pendingChunkKeys?.includes(key)) return { session };
  const pendingChunkKeys = session.pendingChunkKeys.filter((item) => item !== key);
  const updated: UploadSession = { ...session, pendingChunkKeys };
  if (!pendingChunkKeys.length) delete updated.pendingChunkKeys;
  return { session: updated, reservation: "released" };
}

export function writeChunk(
  store: AppStore,
  index: number,
  body: ChunkRequest,
  binary?: Buffer
): SessionCommand {
  const policy = defaultArtifactPolicy();
  const path = normalizeOptionalChunkedPath(body.path);
  const bytes = binary ?? decodeChunk(body.content, body.contentEncoding ?? "utf8");
  const digest = sha256(bytes);
  let reservation: ArtifactStorageKey | undefined;

  const command: SessionCommand = async (session) => {
    const reject = (code: 400 | 409 | 413 | 503, message: string): SessionChange => ({
      ...unusedReservation(session, reservation),
      error: { code, body: { message } }
    });
    const error = chunkedUploadError(store, session);
    if (error) return { ...error, ...unusedReservation(session, reservation) };
    if (path === false) return reject(400, "Chunk path must be a safe relative path");
    const file = resolveSessionFile(session, path);
    if (!file) return reject(400, "Chunk path does not match this upload session");
    if (!Number.isInteger(index) || index < 0 || index >= file.totalChunks) {
      return reject(400, "Chunk index is out of range");
    }
    if (bytes.length > policy.chunkBytes) {
      return reject(413, `Chunk exceeds max chunk size of ${policy.chunkBytes} bytes`);
    }
    if (body.sha256 !== undefined && body.sha256 !== digest) {
      return reject(400, "Chunk checksum mismatch");
    }

    const existing = file.chunks.get(index);
    if (existing) {
      if (existing.sha256 !== digest || existing.bytes !== bytes.length) {
        return reject(409, "Chunk already received with different content");
      }
      try {
        if (!(await uploadChunkIntact(session.id, existing, store.artifactObjects))) {
          return reject(409, "Upload chunk payload is missing or invalid");
        }
      } catch {
        return reject(503, "Upload chunk storage is unavailable");
      }
      return hasExpired(session)
        ? { session: retireSession(session, "expired") }
        : unusedReservation(session, reservation);
    }

    const fileBytes = file.receivedBytes + bytes.length;
    const totalBytes = session.receivedBytes + bytes.length;
    if (
      file.totalBytes === undefined &&
      compatibilityKindFromPath(file.path) !== "unsupported" &&
      metadataUsage(session.files.values(), { file, bytes: bytes.length }) === undefined
    )
      return reject(413, metadataError);
    if (file.totalBytes !== undefined && fileBytes > file.totalBytes) {
      return reject(413, `Received bytes exceed declared total for ${file.path}`);
    }
    if (fileBytes > policy.maxArtifactBytes) {
      return reject(
        413,
        `${file.path} exceeds max artifact size of ${policy.maxArtifactBytes} bytes`
      );
    }
    if (totalBytes > policy.maxUploadSessionBytes) {
      return reject(
        413,
        `Upload session exceeds max size of ${policy.maxUploadSessionBytes} bytes`
      );
    }

    let key = reservation ?? uploadChunkStorageKey(session.id, file.path, index, digest);
    const pending = session.pendingChunkKeys ?? [];
    if (reservation && !pending.includes(reservation)) {
      return reject(409, "Upload chunk reservation is no longer available");
    }
    let recovered: UploadChunkPayload | undefined;
    if (store.driver !== "memory" && !reservation && pending.includes(key)) {
      // An earlier attempt may only have lost its acknowledgement. Adopt it
      // under the row lock if present, otherwise keep its reservation separate.
      const candidate: UploadChunkPayload = {
        storage: "object",
        storageKey: key,
        bytes: bytes.length,
        sha256: digest
      };
      try {
        if (await uploadChunkIntact(session.id, candidate, store.artifactObjects)) {
          recovered = candidate;
        } else {
          key = uploadChunkStorageKey(session.id, file.path, index, digest, randomUUID());
        }
      } catch {
        return reject(503, "Upload chunk storage is unavailable");
      }
    }
    if (store.driver !== "memory" && !recovered && !pending.includes(key)) {
      if (pending.length >= policy.maxUploadChunks) {
        return reject(
          413,
          "Too many interrupted writes; retry the original chunk or abort the session"
        );
      }
      reservation = key;
      return {
        session: { ...session, pendingChunkKeys: [...pending, key] },
        reservation: "created"
      };
    }

    reservation = undefined;
    const payload =
      recovered ?? (await persistUploadChunk(store, session, file, index, bytes, digest, key));
    const updatedFile = { ...file, chunks: new Map(file.chunks).set(index, payload) };
    const next = { ...session, files: new Map(session.files).set(file.path, updatedFile) };
    const remaining = pending.filter((item) => item !== key);
    if (remaining.length) next.pendingChunkKeys = remaining;
    else delete next.pendingChunkKeys;

    if (hasExpired(session)) return { session: retireSession(next, "expired") };
    updatedFile.receivedChunks++;
    updatedFile.receivedBytes = fileBytes;
    next.receivedChunks++;
    next.receivedBytes = totalBytes;
    next.updatedAt = new Date().toISOString();
    return { session: next, accepted: { path: file.path, index } };
  };
  command.chunkWrite = true;
  return command;
}

export function completeUpload(store: AppStore): SessionCommand {
  return async (session) => {
    const error = chunkedUploadError(store, session);
    if (error) return error;
    const missing = getIncompleteFiles(session);
    if (!session.files.size || missing.length || session.receivedChunks !== session.totalChunks) {
      return {
        session,
        error: { code: 409, body: { message: "Upload session is incomplete", missing } }
      };
    }
    const chunks = Array.from(session.files.values()).flatMap((file) => [...file.chunks.values()]);
    if (
      chunks.length !== session.totalChunks ||
      chunks.reduce((total, chunk) => total + chunk.bytes, 0) !== session.receivedBytes ||
      (session.totalBytes !== undefined && session.receivedBytes !== session.totalBytes)
    ) {
      return { session, error: { code: 409, body: { message: "Upload session is incomplete" } } };
    }
    let available = true;
    let failed = false;
    await mapWithConcurrency(
      chunks,
      defaultArtifactPolicy().maxUploadConcurrency,
      async (chunk) => {
        if (!available || failed || hasExpired(session)) return;
        try {
          if (!(await uploadChunkAvailable(session.id, chunk, store.artifactObjects)))
            available = false;
        } catch {
          failed = true;
        }
      }
    );
    if (hasExpired(session)) return { session: retireSession(session, "expired") };
    if (failed) {
      return {
        session,
        error: { code: 503, body: { message: "Upload chunk storage is unavailable" } }
      };
    }
    if (!available) {
      return {
        session,
        error: { code: 409, body: { message: "Upload chunk payload is missing or invalid" } }
      };
    }
    const changed = chunkedUploadError(store, session);
    if (changed) return changed;
    const job = createChunkedSessionJob(session);
    return {
      session: {
        ...session,
        status: "completed",
        updatedAt: job.createdAt,
        closedAt: job.createdAt,
        completedJobId: job.id
      },
      job
    };
  };
}

function createChunkedSessionJob(session: UploadSession): UploadJob {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    launchId: session.launchId,
    status: "queued",
    receivedFiles: session.files.size,
    importedResults: 0,
    duplicateResults: 0,
    storedArtifacts: 0,
    errors: [],
    createdAt: now,
    updatedAt: now,
    source: {
      mode: "chunked-session",
      sessionId: session.id,
      payloadAvailable: true
    }
  };
}
