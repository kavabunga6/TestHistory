import {
  mapWithConcurrency,
  toArtifactDescriptor,
  type ArtifactDescriptor,
  type ArtifactStorageKey
} from "@testhistory/artifacts";
import type { Launch as DomainLaunch, Project } from "@testhistory/domain";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore, Launch, UploadJob, UploadSession } from "../store.js";
import {
  hydrateArtifact,
  toPersistentArtifact,
  toPersistentLaunch,
  toPersistentLaunchResult,
  toPersistentProject,
  toPersistentUploadJob,
  toPersistentUploadSession,
  toUploadJob,
  toUploadSession
} from "../storeMappers.js";
import type { CompatibilityFileImport, UploadArtifact } from "./uploadTypes.js";
import { loadCommittedData } from "./uploadRefresh.js";
import { hasExpired } from "./uploadSessionLifecycle.js";

export type UploadContext = {
  newLaunch?: { launch: Launch; project: Project };
  session?: { id: string; update(current: UploadSession): UploadSession };
};

type UploadDraft = {
  launch: Launch;
  job: UploadJob;
  existingJob: UploadJob | undefined;
  prepared: UploadArtifact[];
  concurrency: number;
  imported: Array<{ path: string; uuid: string; warnings: string[] }>;
  compatibilityFiles: CompatibilityFileImport[];
};

function assertOpen<T extends { status: string }>(launch: T | undefined): asserts launch is T {
  if (launch?.status !== "open") {
    throw Object.assign(new Error("Launch no longer accepts uploads"), { statusCode: 409 });
  }
}

// A claim must be live at process admission. At commit the row is locked (or
// publication is synchronous), so the token decides whether another worker
// reclaimed it, even when a long storage write delayed the next heartbeat.
function checkOwner(expected: UploadJob, current: UploadJob | undefined) {
  if (
    !current ||
    current.launchId !== expected.launchId ||
    current.source?.sessionId !== expected.source?.sessionId ||
    current.status !== expected.status ||
    (current.status !== "queued" &&
      (current.status !== "processing" ||
        !current.lease ||
        current.lease.claimToken !== expected.lease?.claimToken))
  ) {
    throw new Error("Upload job ownership changed");
  }
}

export function commitUpload(
  store: AppStore,
  launchId: string,
  prepare: (launch: Launch) => Promise<UploadDraft>,
  context?: UploadContext
) {
  return serializeWrites(store.launches, [launchId], async () => {
    const launch =
      context?.newLaunch?.launch ?? (store.launches.get(launchId) as Launch | undefined);
    if (!launch) throw new Error("Launch not found");
    assertOpen(launch);
    const run = () => importUnderLock(store, launch, prepare, context);
    return context?.session
      ? serializeWrites(store.uploadSessions, [context.session.id], run)
      : run();
  });
}

async function importUnderLock(
  store: AppStore,
  launch: Launch,
  prepare: (launch: Launch) => Promise<UploadDraft>,
  context?: UploadContext
) {
  let draft = await prepare(launch);
  let session: UploadSession | undefined;
  let prior: ArtifactDescriptor[] = [];
  let batch: ReturnType<typeof resolveArtifacts> | undefined;
  const created = new Map<string, ArtifactStorageKey>();
  const updateSession = (current?: UploadSession) => {
    if (
      !current ||
      current.launchId !== launch.id ||
      current.status !== "open" ||
      hasExpired(current)
    ) {
      throw Object.assign(new Error("Upload session is no longer open"), { statusCode: 409 });
    }
    return context?.session?.update(current);
  };

  if (store.driver === "postgres") {
    let readyToCommit = false;
    try {
      await store.transaction(async (repositories) => {
        // Match session completion/close lock order. Chunked processing never
        // holds the session lock while waiting for the launch or job.
        if (context?.session) {
          const current = await repositories.uploadSessions.findById(context.session.id, {
            forUpdate: true
          });
          session = updateSession(current && toUploadSession(current));
        }
        if (context?.newLaunch) {
          await repositories.projects.save(toPersistentProject(context.newLaunch.project), {
            insertOnly: true
          });
          await repositories.launches.save(toPersistentLaunch(launch));
        } else {
          const current = await repositories.launches.findById(launch.id, { forUpdate: true });
          assertOpen(current);
          if (current.resultCount !== launch.results.length) {
            const data = await loadCommittedData(repositories, launch.id);
            prior = data.artifacts;
            draft = await prepare({ ...launch, results: data.results });
          }
        }
        if (draft.existingJob) {
          const current = await repositories.uploadJobs.findById(draft.job.id, { forUpdate: true });
          checkOwner(draft.existingJob, current && toUploadJob(current));
        }

        const ids = draft.prepared.map((file) => file.id);
        const saved =
          prior.length || !ids.length || context?.newLaunch
            ? prior
            : (await repositories.artifacts.list({ launchId: launch.id, ids })).items.map(
                hydrateArtifact
              );
        batch = resolveArtifacts(draft, new Map(saved.map((item) => [item.id, item])));
        // Persist only this batch. Rewriting all cached results can resurrect
        // stale rows and overwrite unrelated changes from another worker.
        const added = draft.launch.results.slice(
          draft.launch.results.length - draft.imported.length
        );
        await repositories.artifacts.saveMany(batch.fresh.map(toPersistentArtifact));
        await repositories.launchResults.saveMany(
          added.map((result, index) =>
            toPersistentLaunchResult(
              draft.launch as DomainLaunch,
              result,
              draft.imported[index]?.path
            )
          )
        );
        if (session) await repositories.uploadSessions.save(toPersistentUploadSession(session));
        await repositories.uploadJobs.save(toPersistentUploadJob(draft.job));
        // No object write on a rejected metadata batch. The row lock also
        // prevents concurrent importers from creating the same key.
        await writeObjects(store, batch.unique, draft.concurrency, created);
        readyToCommit = true;
      });
    } catch (error) {
      if (!readyToCommit && !created.size) throw error;
      const committed = await reconcileImport(store, draft.job, created, readyToCommit);
      if (!committed) throw error;
    }
    if (!batch) throw new Error("Missing committed artifact batch");
    publish(
      store,
      launch,
      draft,
      [...prior, ...batch.unique.map(toArtifactDescriptor)],
      session,
      context?.newLaunch?.project
    );
  } else {
    if (context?.session) session = updateSession(store.uploadSessions.get(context.session.id));
    try {
      batch = resolveArtifacts(draft, store.artifacts);
      await writeObjects(store, batch.unique, draft.concurrency, created);
      if (draft.existingJob) checkOwner(draft.existingJob, store.uploadJobs.get(draft.job.id));
      publish(
        store,
        launch,
        draft,
        batch.unique.map(toArtifactDescriptor),
        session,
        context?.newLaunch?.project
      );
    } catch (error) {
      const unused = [...created].filter(([id]) => !store.artifacts.has(id)).map(([, key]) => key);
      if (unused.length) await store.artifactObjects.deleteObjects(unused);
      throw error;
    }
  }

  return { ...draft, prepared: batch.items };
}

// Identity is based on the unencoded bytes. A retry after a settings change
// must not rewrite a live object or extend/shorten its original retention.
function resolveArtifacts(draft: UploadDraft, saved: ReadonlyMap<string, ArtifactDescriptor>) {
  const items = draft.prepared.map((file) => {
    const previous = saved.get(file.id);
    if (!previous) return file;
    if (
      previous.storageKey !== file.storageKey ||
      previous.path !== file.path ||
      previous.originalBytes !== file.originalBytes ||
      previous.sha256 !== file.sha256 ||
      previous.launchId !== file.launchId ||
      (previous.projectId && previous.projectId !== file.projectId)
    )
      throw new Error("Upload artifact identity mismatch");
    return previous;
  });
  const unique = [...new Map(items.map((item) => [item.id, item])).values()];
  return { items, unique, fresh: unique.filter((item) => !saved.has(item.id)) };
}

async function writeObjects(
  store: AppStore,
  artifacts: (UploadArtifact | ArtifactDescriptor)[],
  concurrency: number,
  created: Map<string, ArtifactStorageKey>
) {
  // Wait for every started PUT before compensating a partial failure.
  let failed = false;
  await mapWithConcurrency(artifacts, concurrency, async (artifact) => {
    if (failed) return;
    try {
      const existing = await store.artifactObjects.headObject(artifact.storageKey);
      if (existing) {
        if (
          existing.sha256 !== artifact.sha256 ||
          existing.originalBytes !== artifact.originalBytes ||
          existing.storedBytes !== artifact.storedBytes ||
          existing.compression !== artifact.compression
        ) {
          failed = true;
        }
        return;
      }
      if (!("openBody" in artifact) && !("payload" in artifact))
        throw new Error("Stored upload object missing");
      created.set(artifact.id, artifact.storageKey);
      const metadata = {
        key: artifact.storageKey,
        originalBytes: artifact.originalBytes,
        storedBytes: artifact.storedBytes,
        sha256: artifact.sha256,
        compression: artifact.compression,
        ...(artifact.contentType !== undefined ? { contentType: artifact.contentType } : {})
      };
      if ("openBody" in artifact) {
        if (!store.artifactObjects.putObjectStream)
          throw new Error("Streaming storage unavailable");
        await store.artifactObjects.putObjectStream({ ...metadata, body: artifact.openBody() });
      } else {
        await store.artifactObjects.putObject({ ...metadata, body: artifact.payload });
      }
    } catch {
      failed = true;
    }
  });
  if (failed) throw new Error("Upload artifact storage failed");
}

// A rejected COMMIT may already have succeeded. Reacquire the launch lock on
// a fresh transaction before deciding whether any new key is unreferenced.
// If this read fails, keep the content-addressed objects for a safe retry.
async function reconcileImport(
  store: AppStore,
  job: UploadJob,
  created: Map<string, ArtifactStorageKey>,
  readyToCommit: boolean
) {
  return store.transaction(async (repositories) => {
    await repositories.launches.findById(job.launchId, { forUpdate: true });
    const durable = await repositories.uploadJobs.findById(job.id);
    if (readyToCommit && durable?.status === job.status && durable.updatedAt === job.updatedAt) {
      return true;
    }
    const unused: ArtifactStorageKey[] = [];
    for (const [id, key] of created) {
      if (!(await repositories.artifacts.findById(id))) unused.push(key);
    }
    if (unused.length) await store.artifactObjects.deleteObjects(unused);
    return false;
  });
}

function publish(
  store: AppStore,
  launch: Launch,
  draft: UploadDraft,
  descriptors: ArtifactDescriptor[],
  session?: UploadSession,
  project?: Project
) {
  const previous = { ...launch };
  const previousJob = store.uploadJobs.get(draft.job.id);
  const previousSession = session && store.uploadSessions.get(session.id);
  const previousArtifacts = store.flushPersistence
    ? descriptors.map(({ id }) => [id, store.artifacts.get(id)] as const)
    : [];
  const insertProject =
    project && !store.projects.has(project.id) && !store.unconfirmedProjectIds.has(project.id);
  if (insertProject) store.projects.set(project.id, project);
  Object.assign(launch, draft.launch);
  store.launches.set(launch.id, launch as DomainLaunch);
  for (const descriptor of descriptors) store.artifacts.set(descriptor.id, descriptor);
  if (session) store.uploadSessions.set(session.id, session);
  store.uploadJobs.set(draft.job.id, draft.job);
  try {
    store.flushPersistence?.();
  } catch (error) {
    // File snapshots flush synchronously and rename only as the last step.
    // Restore the previous visible state before releasing the launch lock.
    if (insertProject) store.projects.delete(project.id);
    if (project) store.launches.delete(launch.id);
    else {
      delete launch.executor;
      delete launch.resultSources;
      Object.assign(launch, previous);
    }
    if (previousJob) store.uploadJobs.set(previousJob.id, previousJob);
    else store.uploadJobs.delete(draft.job.id);
    if (previousSession) store.uploadSessions.set(previousSession.id, previousSession);
    for (const [id, original] of previousArtifacts) {
      if (original) store.artifacts.set(id, original);
      else store.artifacts.delete(id);
    }
    throw error;
  }
}
