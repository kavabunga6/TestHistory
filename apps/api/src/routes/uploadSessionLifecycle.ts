import { serializeWrites } from "../serializeWrites.js";
import type { AppStore, UploadJob, UploadSession } from "../store.js";
import { clearSessionChunks } from "./uploadChunked.js";
import {
  changeUploadSession,
  type SessionAccess,
  type SessionChange,
  type SessionCommand
} from "./uploadSessionStore.js";

type CleanupReason = NonNullable<UploadSession["cleanup"]>["reason"];

export function hasExpired(session: UploadSession) {
  return session.status === "open" && Date.parse(session.expiresAt) <= Date.now();
}

export function retireSession(session: UploadSession, reason: CleanupReason): UploadSession {
  const now = new Date().toISOString();
  return {
    ...session,
    status: reason,
    closedAt: session.closedAt ?? now,
    updatedAt: now,
    cleanup: { reason }
  };
}

function cleanupReason(session: UploadSession, job?: UploadJob): CleanupReason | undefined {
  if (session.cleanup?.chunksClearedAt) return;
  if (session.cleanup) return session.cleanup.reason;
  if (hasExpired(session)) return "expired";
  if (session.status === "open" || session.status === "completing") return;
  if (session.status !== "completed") return session.status;
  // A completed session is still the worker's input while its job is queued
  // or processing. A crash can also leave a terminal job without a marker.
  if (job?.status === "completed" || job?.status === "completed_with_errors") return "completed";
  if (job?.status === "failed") return "failed";
}

export async function runUploadSession(
  store: AppStore,
  id: string,
  command?: SessionCommand,
  authorize?: SessionAccess
): Promise<SessionChange | undefined> {
  return serializeWrites(store.uploadSessions, [id], async () => {
    const apply: SessionCommand = async (session, job) => {
      const reason = cleanupReason(session, job);
      if (reason) {
        return { session: session.cleanup ? session : retireSession(session, reason) };
      }
      if (!command || session.status !== "open") return { session };
      return command(session, job);
    };

    if (command?.chunkWrite) apply.chunkWrite = true;
    let change = await changeUploadSession(store, id, apply, authorize);
    // The intent is durable before the object write. Check the latest state
    // again after reacquiring the row, including TTL, totals and duplicates.
    if (change?.reservation === "created")
      change = await changeUploadSession(store, id, apply, authorize);
    const session = change?.session;
    if (!session?.cleanup || session.cleanup.chunksClearedAt) return change;

    // Never delete bytes until the terminal state and its keys are durable.
    // The store reports missing objects on a retry after partial deletion.
    try {
      const cleared: UploadSession = {
        ...session,
        files: new Map(
          Array.from(session.files, ([path, file]) => [
            path,
            { ...file, chunks: new Map(file.chunks) }
          ])
        )
      };
      const progress = await clearSessionChunks(
        cleared,
        session.cleanup.reason,
        store.artifactObjects
      );
      if (!progress) return change;
      return await changeUploadSession(store, id, async (current) => ({
        session: current.cleanup?.chunksClearedAt || !current.cleanup ? current : cleared
      }));
    } catch {
      // Cleanup is independent of the import outcome. Keep the durable intent
      // and the original keys for the next sweep or status/abort request.
      return change;
    }
  });
}

export async function sweepUploadSessions(store: AppStore, launchId?: string) {
  let deferred = 0;
  for (const session of store.uploadSessions.values()) {
    if (launchId !== undefined && session.launchId !== launchId) continue;
    const job = session.completedJobId ? store.uploadJobs.get(session.completedJobId) : undefined;
    if (!cleanupReason(session, job)) continue;
    try {
      const result = await runUploadSession(store, session.id);
      if (result?.session.cleanup && !result.session.cleanup.chunksClearedAt) deferred++;
    } catch {
      // One unavailable row must not prevent recovery of unrelated sessions.
      deferred++;
    }
  }
  return deferred;
}
