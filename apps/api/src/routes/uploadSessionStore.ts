import type { UploadSessionRepository } from "@testhistory/domain";
import type { AppStore, Launch, UploadJob, UploadSession } from "../store.js";
import { refreshCommittedUpload } from "./uploadRefresh.js";
import { openUpload } from "./uploadOpen.js";
import {
  toPersistentUploadJob,
  toPersistentUploadSession,
  toUploadJob,
  toUploadSession
} from "../storeMappers.js";

export type SessionChange = {
  session: UploadSession;
  job?: UploadJob;
  reservation?: "created" | "released";
  accepted?: { path: string; index: number };
  error?: {
    code: 400 | 404 | 409 | 413 | 503;
    body: Record<string, unknown>;
  };
};

export type SessionCommand = ((
  session: UploadSession,
  job: UploadJob | undefined
) => Promise<SessionChange>) & { chunkWrite?: true };

export type SessionAccess = (session: UploadSession) => boolean;

export { isAllureCtlSession } from "../uploadSessionKind.js";

export async function insertUploadSession(
  store: AppStore,
  session: UploadSession,
  replayable = false
) {
  const launch = store.launches.get(session.launchId) as Launch | undefined;
  return launch ? openUpload(store, { launch, session, replayable }) : false;
}

export async function findUploadJob(store: AppStore, id: string) {
  if (store.driver !== "postgres") return store.uploadJobs.get(id);
  // A queued or leased row may have changed on a different API process.
  const saved = await store.repositories.uploadJobs.findById(id);
  if (!saved) return;
  const job = toUploadJob(saved);
  const terminal = job.status !== "queued" && job.status !== "processing";
  const refresh = terminal && store.uploadJobs.get(id)?.status !== job.status;
  if (!(await refreshCommittedUpload(store, job.launchId, refresh))) return;
  if (terminal) store.uploadJobs.set(job.id, job);
  else rememberPendingJob(store, job);
  return store.uploadJobs.get(job.id) ?? job;
}

// A late read or claim response must never undo a successful import. Terminal
// jobs are published with their results by the worker or the launch close path.
export function rememberPendingJob(store: AppStore, job: UploadJob) {
  if (job.status !== "queued" && job.status !== "processing") return;
  const current = store.uploadJobs.get(job.id);
  if (
    !current ||
    (job.status === "processing" &&
      (current.status === "queued" ||
        (current.status === "processing" && job.updatedAt > current.updatedAt)))
  ) {
    store.uploadJobs.set(job.id, job);
  }
}

// The manifest is immutable and accepted parts are append-only until close.
// Reservations change only the locked header. If another worker accepted a
// part (including a zero-byte part), reload the entire manifest under lock.
async function lockedSession(repo: UploadSessionRepository, id: string, cached?: UploadSession) {
  if (cached?.status === "open" && repo.lockOpenHeader) {
    const header = await repo.lockOpenHeader(id);
    if (
      header &&
      header.status === "open" &&
      header.id === id &&
      cached.id === id &&
      header.launchId === cached.launchId &&
      header.path === cached.path &&
      header.createdAt === cached.createdAt &&
      header.updatedAt === cached.updatedAt &&
      header.totalChunks === cached.totalChunks &&
      header.receivedChunks === cached.receivedChunks &&
      header.totalBytes === cached.totalBytes &&
      header.receivedBytes === cached.receivedBytes &&
      !header.completedJobId &&
      (!header.cleanup || header.cleanup.reason === "pending-write")
    ) {
      return { ...toUploadSession({ ...header, files: [] }), files: cached.files };
    }
  }
  const row = await repo.findById(id, { forUpdate: true });
  return row && toUploadSession(row);
}

async function persistChange(
  repo: UploadSessionRepository,
  session: UploadSession,
  next: SessionChange
) {
  const updated = next.session;
  if (next.reservation && repo.reserveChunkKeys)
    return repo.reserveChunkKeys(session.id, updated.pendingChunkKeys ?? []);
  if (next.accepted && repo.acceptChunk && updated.status === "open") {
    const { path, index } = next.accepted;
    const file = updated.files.get(path);
    const payload = file?.chunks.get(index);
    if (!file || !payload?.storageKey || payload.storage !== "object")
      throw new Error("Missing stored chunk descriptor");
    return repo.acceptChunk({
      sessionId: session.id,
      path,
      index,
      bytes: payload.bytes,
      sha256: payload.sha256,
      objectKey: payload.storageKey,
      receivedAt: updated.updatedAt,
      receivedChunks: updated.receivedChunks,
      receivedBytes: updated.receivedBytes,
      fileChunks: file.receivedChunks,
      fileBytes: file.receivedBytes
    });
  }
  if (updated !== session) await repo.save(toPersistentUploadSession(updated));
}

// Called under the local session lock. Commands return a replacement snapshot
// so reads never observe counters or job IDs from a failed transaction.
export async function changeUploadSession(
  store: AppStore,
  id: string,
  command: SessionCommand,
  authorize?: SessionAccess
): Promise<SessionChange | undefined> {
  if (store.driver === "postgres") {
    let submitted: UploadJob | undefined;
    const execute = () =>
      store.transaction(async (repositories) => {
        const sessions = repositories.uploadSessions;
        // Lock before loading files and chunks. Another API process can have
        // acknowledged a write or closed the session since our last read.
        const session = await lockedSession(
          sessions,
          id,
          command.chunkWrite ? store.uploadSessions.get(id) : undefined
        );
        if (!session) return;
        if (authorize && !authorize(session)) return;
        const job = session.completedJobId
          ? await repositories.uploadJobs.findById(session.completedJobId)
          : undefined;
        const next = await command(session, job && toUploadJob(job));
        // upload_sessions.completed_job_id references upload_jobs.id immediately.
        if (next.job) await repositories.uploadJobs.save(toPersistentUploadJob(next.job));
        await persistChange(sessions, session, next);
        submitted = next.job;
        return { next, observed: job && toUploadJob(job) };
      });
    const change = await execute().catch(async (error: unknown) => {
      const expected = submitted;
      if (!expected) throw error;
      // Re-read both sides of the FK after an ambiguous COMMIT. Never run
      // the command again, since that would allocate another job.
      return store.transaction(async (repositories) => {
        const saved = await repositories.uploadSessions.findById(id, { forUpdate: true });
        if (
          saved?.completedJobId !== expected.id ||
          saved.launchId !== expected.launchId ||
          (authorize && !authorize(toUploadSession(saved)))
        )
          throw error;
        const job = await repositories.uploadJobs.findById(expected.id);
        if (
          job?.source?.mode !== "chunked-session" ||
          job.source.sessionId !== saved.id ||
          job.launchId !== saved.launchId
        )
          throw error;
        const observed = toUploadJob(job);
        const next: SessionChange = { session: toUploadSession(saved) };
        if (job.status === "queued" || job.status === "processing") next.job = observed;
        return { next, observed };
      });
    });
    if (!change) return;
    store.uploadSessions.set(change.next.session.id, change.next.session);
    const job = change.observed ?? change.next.job;
    if (job) rememberPendingJob(store, job);
    return change.next;
  }

  const session = store.uploadSessions.get(id);
  if (!session || (authorize && !authorize(session))) return;
  const job = session.completedJobId ? store.uploadJobs.get(session.completedJobId) : undefined;
  const next = await command(session, job);
  if (next.session !== session || next.job) {
    publish(store, next);
    try {
      store.flushPersistence?.();
    } catch (error) {
      store.uploadSessions.set(id, session);
      if (next.job) {
        if (job) store.uploadJobs.set(job.id, job);
        else store.uploadJobs.delete(next.job.id);
      }
      throw new Error("Could not save upload session", { cause: error });
    }
  }
  return next;
}

function publish(store: AppStore, change: SessionChange) {
  store.uploadSessions.set(change.session.id, change.session);
  if (change.job) store.uploadJobs.set(change.job.id, change.job);
}
