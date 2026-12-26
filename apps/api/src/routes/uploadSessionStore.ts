import type { AppStore, Launch, UploadJob, UploadSession } from "../store.js";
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
  reservation?: true;
  error?: {
    code: 400 | 404 | 409 | 413 | 503;
    body: Record<string, unknown>;
  };
};

export type SessionCommand = (
  session: UploadSession,
  job: UploadJob | undefined
) => Promise<SessionChange>;

export type SessionAccess = (session: UploadSession) => boolean;

export function isAllureCtlSession(session: UploadSession): boolean {
  // The marker is also a legal filename. A native upload starts with at
  // least one declared chunk and must retain its payload until import.
  return (
    session.path === "__allurectl__" &&
    !session.completedJobId &&
    // A native upload named like the marker can also have no chunks after
    // cleanup. Do not expose that ambiguous terminal record via /api/rs.
    !(session.cleanup && session.files.size === 1 && session.files.has(session.path)) &&
    Array.from(session.files.values()).every(
      (file) => !file.chunks.size && file.receivedChunks === file.totalChunks
    )
  );
}

export async function insertUploadSession(store: AppStore, session: UploadSession) {
  const launch = store.launches.get(session.launchId) as Launch | undefined;
  return launch ? openUpload(store, { launch, session }) : false;
}

export async function findUploadJob(store: AppStore, id: string) {
  const cached = store.uploadJobs.get(id);
  if (cached || store.driver !== "postgres") return cached;
  const saved = await store.repositories.uploadJobs.findById(id);
  return saved && toUploadJob(saved);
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
        const current = await sessions.findById(id, { forUpdate: true });
        if (!current) return;
        const session = toUploadSession(current);
        if (authorize && !authorize(session)) return;
        const job = session.completedJobId
          ? await repositories.uploadJobs.findById(session.completedJobId)
          : undefined;
        const next = await command(session, job && toUploadJob(job));
        // upload_sessions.completed_job_id references upload_jobs.id immediately.
        if (next.job) await repositories.uploadJobs.save(toPersistentUploadJob(next.job));
        if (next.reservation && sessions.reserveChunkKeys && next.session.pendingChunkKeys) {
          await sessions.reserveChunkKeys(id, next.session.pendingChunkKeys);
        } else if (next.session !== session) {
          await sessions.save(toPersistentUploadSession(next.session));
        }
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
