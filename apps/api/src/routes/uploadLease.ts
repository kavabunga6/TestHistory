import { toUploadJob } from "../storeMappers.js";
import type { AppStore, UploadJob } from "../store.js";
import { maxUploadJobLeaseMs } from "./uploadTypes.js";

function owns(job: UploadJob | undefined, token: string) {
  return job?.status === "processing" && job.lease?.claimToken === token;
}

// No file has been read or written on capacity refusal. Only the worker that
// still owns the claim may make the job immediately available at the next poll.
export async function deferBusyUpload(store: AppStore, job: UploadJob) {
  if (job.status !== "processing" || !job.lease) return job;
  const token = job.lease.claimToken;
  const updatedAt = new Date().toISOString();
  if (store.driver === "postgres") {
    const saved = await store.transaction(async (repositories) => {
      const current = await repositories.uploadJobs.findById(job.id, { forUpdate: true });
      if (!current || current.status !== "processing" || current.lease?.claimToken !== token)
        return current;
      const next = {
        ...current,
        status: "queued" as const,
        updatedAt,
        version: current.version + 1
      };
      delete next.lease;
      await repositories.uploadJobs.save(next);
      return next;
    });
    if (!saved) return job;
    const queued = toUploadJob(saved);
    if (queued.status === "queued" && owns(store.uploadJobs.get(job.id), token))
      store.uploadJobs.set(job.id, queued);
    return queued;
  }
  const current = store.uploadJobs.get(job.id);
  if (!current || !owns(current, token)) return current ?? job;
  const next = { ...current, status: "queued" as const, updatedAt };
  delete next.lease;
  store.uploadJobs.set(job.id, next);
  try {
    store.flushPersistence?.();
    return next;
  } catch (error) {
    store.uploadJobs.set(job.id, current);
    throw error;
  }
}

async function renew(store: AppStore, id: string, token: string, ttl: number) {
  const expires = () => new Date(Date.now() + ttl).toISOString();
  const saved =
    store.driver === "postgres"
      ? await store.transaction(async (repositories) => {
          const current = await repositories.uploadJobs.findById(id, { forUpdate: true });
          if (current?.status !== "processing" || current.lease?.claimToken !== token) return;
          const expiresAt = expires();
          await repositories.uploadJobs.save({
            ...current,
            lease: { ...current.lease, expiresAt }
          });
          return expiresAt;
        })
      : expires();
  if (!saved) return false;
  const cached = store.uploadJobs.get(id);
  // A file store has a single process owner. A restart can safely reuse the last
  // flushed expiry, without rewriting the entire snapshot on every heartbeat.
  if (cached?.lease && owns(cached, token)) {
    store.uploadJobs.set(id, { ...cached, lease: { ...cached.lease, expiresAt: saved } });
  }
  return true;
}

// Started only after the claim token and initial deadline have been checked.
// A delayed heartbeat must not resurrect a completed or reassigned job.
export async function underUploadLease<T>(
  store: AppStore,
  job: UploadJob,
  process: () => Promise<T>
): Promise<T> {
  if (job.status !== "processing" || !job.lease) return process();
  const { claimedAt, expiresAt, claimToken } = job.lease;
  const ttl = Math.max(
    1000,
    Math.min(maxUploadJobLeaseMs, Date.parse(expiresAt) - Date.parse(claimedAt))
  );
  let timer: NodeJS.Timeout;
  let active: Promise<void> | undefined;
  let stopped = false;
  function schedule(ms: number) {
    timer = setTimeout(
      () => {
        active = renew(store, job.id, claimToken, ttl)
          .catch(() => true) // Retry transient database errors. The final row lock checks ownership.
          .then((held) => {
            if (held && !stopped) schedule(ttl / 3);
          });
      },
      Math.max(0, ms)
    );
    timer.unref();
  }
  schedule(Math.min(ttl / 3, (Date.parse(expiresAt) - Date.now()) / 3));
  try {
    return await process();
  } finally {
    stopped = true;
    clearTimeout(timer!);
    await active;
  }
}
