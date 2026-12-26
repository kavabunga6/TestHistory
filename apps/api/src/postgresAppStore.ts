import type { ArtifactDescriptor } from "@testhistory/artifacts";
import type {
  Launch as DomainLaunch,
  TestHistoryPersistence,
  TestHistoryRepositories
} from "@testhistory/domain";
import {
  createPostgresPersistence,
  type PostgresPersistenceConfig
} from "./persistence/postgres.js";
import type { StartupProjection } from "./persistence/postgresStartup.js";
import { createFileArtifactObjectStore } from "./artifactObjectStore.js";
import { createS3ArtifactObjectStoreFromEnv } from "./s3ArtifactObjectStore.js";
import { createAppStore, type AppStore } from "./store.js";
import { countJob, isManifestOnlyJob, pendingJob, pendingSession } from "./launchSummary.js";
export { hydrateTestCase } from "./storeMappers.js";
import {
  hydrateLaunch,
  hydrateResult,
  hydrateTestCase,
  toApiLaunch,
  toUploadChunk,
  toUploadJob,
  toUploadSession,
  toUploadSessionFile
} from "./storeMappers.js";

export async function createPostgresAppStore(
  config: PostgresPersistenceConfig,
  env: NodeJS.ProcessEnv = process.env
): Promise<AppStore> {
  const persistence = await createPostgresPersistence(config);
  try {
    return await hydratePostgresAppStore(persistence, env);
  } catch (error) {
    await persistence.close?.();
    throw error;
  }
}

export async function hydratePostgresAppStore(
  persistence: TestHistoryPersistence & { readStartup?(sink: StartupProjection): Promise<void> },
  env: NodeJS.ProcessEnv = process.env
): Promise<AppStore> {
  const store = createAppStore();
  if (persistence.readStartup) {
    // Audits, plans, CI jobs, deliveries and cleanup rules use repositories on demand.
    await persistence.readStartup(startupProjection(store));
  } else {
    await hydrateRepositoryStore(store, persistence.repositories);
  }
  for (const launch of store.launches.values()) {
    const pipeline = toApiLaunch(launch).closePipeline;
    if (!pipeline?.pendingUploads.length) continue;
    pipeline.pendingUploads = pipeline.pendingUploads.flatMap((entry) => {
      const session = store.uploadSessions.get(entry.id);
      if (session?.launchId === launch.id) return pendingSession(session);
      const job = store.uploadJobs.get(entry.id);
      if (job?.launchId !== launch.id) return entry;
      return isManifestOnlyJob(job) ? [] : pendingJob(job);
    });
  }
  return {
    ...store,
    driver: "postgres",
    // PostgreSQL persists object keys. A fresh API process must resolve
    // those keys against the same backing store as the process that wrote them.
    artifactObjects:
      createS3ArtifactObjectStoreFromEnv(env) ??
      createFileArtifactObjectStore(
        env.TESTHISTORY_ARTIFACT_DIR?.trim() || ".testhistory/postgres.objects"
      ),
    repositories: persistence.repositories,
    health: persistence.health,
    transaction: persistence.transaction,
    closePersistence: () => persistence.close?.()
  };
}

function parent<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing parent in PostgreSQL startup snapshot");
  return value;
}

function startupProjection(store: AppStore): StartupProjection {
  return {
    project: (project) => store.projects.set(project.id, project),
    launch: (launch) => store.launches.set(launch.id, hydrateLaunch(launch) as DomainLaunch),
    result(launchId, result) {
      const launch = toApiLaunch(parent(store.launches.get(launchId)));
      launch.results.push(result);
      if (launch.closePipeline) {
        const summary = launch.closePipeline.summary;
        summary.totalResults++;
        summary.counters[result.status]++;
      }
    },
    job(job) {
      const value = toUploadJob(job);
      store.uploadJobs.set(job.id, value);
      const pipeline = toApiLaunch(store.launches.get(job.launchId))?.closePipeline;
      if (pipeline) countJob(pipeline.summary.uploadJobs, value);
    },
    session: (session) => store.uploadSessions.set(session.id, toUploadSession(session)),
    file(sessionId, file) {
      parent(store.uploadSessions.get(sessionId)).files.set(file.path, toUploadSessionFile(file));
    },
    chunk(sessionId, path, chunk) {
      const file = parent(store.uploadSessions.get(sessionId)?.files.get(path));
      file.chunks.set(chunk.index, toUploadChunk(chunk));
    },
    testCase: (testCase) => store.testCases.set(testCase.id, hydrateTestCase(testCase, [])),
    caseFile(caseId, file) {
      const testCase = parent(store.testCases.get(caseId));
      (testCase.caseFiles ??= []).push(file);
    },
    history: (caseId, version) => parent(store.testCases.get(caseId)).historyVersions.push(version),
    artifact: (artifact) =>
      store.artifacts.set(artifact.id, artifact as unknown as ArtifactDescriptor)
  };
}

// Memory/file adapters used by import and compatibility tests have only the
// repository interface. The PostgreSQL factory always supplies readStartup.
async function hydrateRepositoryStore(store: AppStore, repositories: TestHistoryRepositories) {
  const sink = startupProjection(store);
  const projects = await repositories.projects.list();
  for (const project of projects.items) {
    sink.project(project);
    const launches = await repositories.launches.listByProject(project.id);
    for (const launch of launches.items) {
      sink.launch(launch);
      const results = await repositories.launchResults.listByLaunch(launch.id);
      for (const result of results.items) sink.result(launch.id, hydrateResult(result));
      const jobs = await repositories.uploadJobs.listByLaunch(launch.id);
      for (const job of jobs.items) sink.job(job);
      const sessions = await repositories.uploadSessions.listByLaunch(launch.id);
      for (const session of sessions.items) sink.session(session);
    }
    const cases = await repositories.testCases.listByProject(project.id);
    for (const testCase of cases.items) {
      const history = await repositories.testCaseHistory.listByTestCase(testCase.id);
      store.testCases.set(testCase.id, hydrateTestCase(testCase, history.items));
    }
    const mute = await repositories.defectMuteAudit.listByProject(project.id);
    for (const event of mute.items) store.defectMuteAuditEvents.push(event);
    const disposition = await repositories.defectDispositions.listByProject(project.id);
    for (const event of disposition.items) store.defectDispositionEvents.push(event);
    const security = await repositories.securityAudit.listByProject(project.id);
    for (const event of security.items) store.securityAuditEvents.push(event);
    const plans = await repositories.testPlans.listByProject(project.id);
    for (const plan of plans.items) store.testPlans.set(plan.id, plan);
    const jobs = await repositories.automationJobs.listByProject(project.id);
    for (const job of jobs.items) store.automationJobs.set(job.id, job);
    const deliveries = await repositories.integrationDeliveries.listByProject(project.id);
    for (const delivery of deliveries.items) store.integrationDeliveries.set(delivery.id, delivery);
  }
  const artifacts = await repositories.artifacts.list();
  artifacts.items.forEach(sink.artifact);
  const rules = await repositories.cleanupRules.listActive();
  for (const rule of rules) store.cleanupRules.set(rule.id, rule);
}
