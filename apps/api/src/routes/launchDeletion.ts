import type { Launch as DomainLaunch, LaunchDeletionCounts } from "@testhistory/domain";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore, UploadSession } from "../store.js";
import { sweepUploadSessions } from "./uploadSessionLifecycle.js";

const missing = { statusCode: 404, message: "Launch not found" } as const;
const pending = { statusCode: 409, message: "Upload cleanup is pending" } as const;

function active(status: string) {
  if (status === "open" || status === "processing") {
    return {
      statusCode: 409,
      message: `Active launch cannot be deleted; current status is ${status}`
    } as const;
  }
}

export function deleteLaunch(store: AppStore, authorized: DomainLaunch) {
  return serializeWrites(store.launches, [authorized.id], async () => {
    const launch = store.launches.get(authorized.id);
    if (!launch || launch.projectId !== authorized.projectId) return missing;
    const conflict = active(launch.status);
    if (conflict) return conflict;
    if (await sweepUploadSessions(store, launch.id)) return pending;
    return removeLaunchRecords(store, launch.id);
  });
}

async function deleteInPostgres(store: AppStore, launch: DomainLaunch) {
  let submitted: { counts: LaunchDeletionCounts | void } | undefined;
  try {
    return await store.transaction(async (repositories) => {
      // AllureCtl imports lock the session before its parent. A cascading
      // delete must follow the same order, including for uncached sessions.
      const sessions = await repositories.uploadSessions.listByLaunch(launch.id, {
        forUpdate: true
      });
      const current = await repositories.launches.findById(launch.id, { forUpdate: true });
      if (!current || current.projectId !== launch.projectId) return missing;
      const conflict = active(current.status);
      if (conflict) return conflict;
      if (
        sessions.items.some(
          (s) => s.cleanup?.pendingChunkKeys?.length || s.files.some((file) => file.chunks.length)
        )
      )
        return pending;
      submitted = { counts: await repositories.launches.deleteById(launch.id) };
      return submitted.counts;
    });
  } catch (error) {
    // A lost COMMIT reply is only success after a fresh read confirms the
    // deletion. The cleanup record lives in that very same transaction.
    if (!submitted || (await store.repositories.launches.findById(launch.id))) throw error;
    return submitted.counts;
  }
}

function owned<T extends { launchId: string }>(records: Map<string, T>, launchId: string) {
  return [...records.values()].filter((item) => item.launchId === launchId);
}

// The HTTP command holds the launch lock. Also wait for any in-flight
// session cleanup or case edit before taking the snapshots used for rollback.
function withLaunchRecords<T>(
  store: AppStore,
  launchId: string,
  work: (sessions: UploadSession[], caseIds: string[]) => Promise<T>
) {
  const sessionIds = owned(store.uploadSessions, launchId).map((s) => s.id);
  const caseIds = [...store.testCases.values()]
    .filter((record) => record.historyVersions.some((version) => version.launchId === launchId))
    .map((record) => record.id);
  return serializeWrites(store.uploadSessions, sessionIds, () =>
    serializeWrites(store.testCases, caseIds, () =>
      work(owned(store.uploadSessions, launchId), caseIds)
    )
  );
}

// The connection can fail both on COMMIT and on the immediate confirmation
// read. A later cleanup sweep may evict stale records, but never issue another
// delete on the strength of a pending cleanup entry.
export function reconcileDeletedLaunch(store: AppStore, launchId: string) {
  return serializeWrites(store.launches, [launchId], async () => {
    const launch = store.launches.get(launchId);
    if (!launch) return true;
    if (await store.repositories.launches.findById(launchId)) return false;
    await withLaunchRecords(store, launchId, async (sessions, caseIds) => {
      publishDeletion(store, launch, sessions, caseIds);
    });
    return true;
  });
}

export function removeLaunchRecords(store: AppStore, launchId: string) {
  return withLaunchRecords(store, launchId, async (sessions, caseIds) => {
    const launch = store.launches.get(launchId);
    if (!launch) return missing;
    if (
      sessions.some(
        (s) => s.pendingChunkKeys?.length || [...s.files.values()].some((file) => file.chunks.size)
      )
    )
      return pending;
    const outcome = store.driver === "postgres" ? await deleteInPostgres(store, launch) : undefined;
    if (outcome && "statusCode" in outcome && outcome.statusCode === 409) return outcome;
    // A repeat may find that another API already removed the row. Evict
    // that stale cache without reporting a second successful deletion.
    const removed = publishDeletion(store, launch, sessions, caseIds);
    return outcome ?? removed;
  });
}

function publishDeletion(
  store: AppStore,
  launch: DomainLaunch,
  sessions: UploadSession[],
  caseIds: string[]
) {
  const artifacts = owned(store.artifacts, launch.id);
  const jobs = owned(store.uploadJobs, launch.id);
  const cases = caseIds.flatMap((id) => store.testCases.get(id) ?? []);
  let historyVersions = 0;
  for (const record of cases) {
    const retained = record.historyVersions.filter((version) => version.launchId !== launch.id);
    historyVersions += record.historyVersions.length - retained.length;
    // The automatic history cascade does not change the case edit timestamp.
    store.testCases.set(record.id, { ...record, historyVersions: retained });
  }
  for (const artifact of artifacts) store.artifacts.delete(artifact.id);
  for (const job of jobs) store.uploadJobs.delete(job.id);
  for (const session of sessions) store.uploadSessions.delete(session.id);
  store.launches.delete(launch.id);
  if (artifacts.length && !store.repositories.launches.artifactCleanup) {
    store.pendingLaunchArtifactCleanup.set(
      launch.id,
      artifacts.map((a) => a.storageKey)
    );
  }
  try {
    store.flushPersistence?.();
  } catch (error) {
    store.pendingLaunchArtifactCleanup.delete(launch.id);
    store.launches.set(launch.id, launch);
    for (const record of cases) store.testCases.set(record.id, record);
    for (const session of sessions) store.uploadSessions.set(session.id, session);
    for (const job of jobs) store.uploadJobs.set(job.id, job);
    for (const artifact of artifacts) store.artifacts.set(artifact.id, artifact);
    throw error;
  }
  return {
    artifacts: artifacts.length,
    historyVersions,
    launches: 1,
    uploadJobs: jobs.length,
    uploadSessions: sessions.length
  };
}
