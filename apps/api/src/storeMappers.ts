import {
  createCompressionMetadata,
  toArtifactDescriptor,
  type ArtifactDescriptor
} from "@testhistory/artifacts";
import { emptyJobSummary } from "./launchSummary.js";
import type {
  Launch as DomainLaunch,
  PersistentArtifact,
  PersistentCleanupRule,
  PersistentLaunch,
  PersistentLaunchResult,
  PersistentProject,
  PersistentTestCase,
  PersistentTestCaseHistoryVersion,
  PersistentUploadJob,
  PersistentUploadSession,
  Project,
  RepositoryListQuery,
  RepositoryPage
} from "@testhistory/domain";
import type {
  Launch,
  LaunchClosePipeline,
  TestCaseRecord,
  UploadChunkPayload,
  UploadJob,
  UploadSession,
  UploadSessionFile
} from "./store.js";

export function page<T>(items: T[], query?: RepositoryListQuery): RepositoryPage<T> {
  const offset = query?.cursor === undefined ? 0 : Math.max(0, Number(query.cursor) || 0);
  const limit = query?.limit === undefined ? items.length : Math.max(1, Math.floor(query.limit));
  const window = items.slice(offset, offset + limit);
  const nextOffset = offset + window.length;

  return nextOffset < items.length
    ? { items: window, nextCursor: String(nextOffset) }
    : { items: window };
}

export function toPersistentProject(project: Project): PersistentProject {
  return {
    ...project,
    updatedAt: project.createdAt,
    version: 1
  };
}

export function toPersistentLaunch(launch: Launch): PersistentLaunch {
  return {
    id: launch.id,
    projectId: launch.projectId,
    name: launch.name,
    status: launch.status,
    ...(launch.branch !== undefined ? { branch: launch.branch } : {}),
    ...(launch.commitSha !== undefined ? { commitSha: launch.commitSha } : {}),
    ...(launch.buildNumber !== undefined ? { buildNumber: launch.buildNumber } : {}),
    createdAt: launch.createdAt,
    updatedAt:
      launch.closePipeline?.updatedAt ??
      launch.archivedAt ??
      launch.failedAt ??
      launch.closedAt ??
      launch.createdAt,
    version: 1,
    ...(launch.closedAt !== undefined ? { closedAt: launch.closedAt } : {}),
    ...(launch.archivedAt !== undefined ? { archivedAt: launch.archivedAt } : {}),
    ...(launch.failedAt !== undefined ? { failedAt: launch.failedAt } : {}),
    ...(launch.closePipeline !== undefined
      ? { closePipeline: toPersistentClosePipeline(launch.closePipeline) }
      : {}),
    resultCount: launch.results.length
  };
}

function toPersistentClosePipeline(
  pipeline: LaunchClosePipeline
): NonNullable<PersistentLaunch["closePipeline"]> {
  return {
    status: pipeline.status,
    requestedAt: pipeline.requestedAt,
    updatedAt: pipeline.updatedAt,
    ...(pipeline.startedAt !== undefined ? { startedAt: pipeline.startedAt } : {}),
    ...(pipeline.finishedAt !== undefined ? { finishedAt: pipeline.finishedAt } : {}),
    pendingUploadIds: pipeline.pendingUploads.map((upload) => upload.id),
    processedTestCases: pipeline.processedTestCases,
    errors: pipeline.errors
  };
}

export function resultSourceKey(path: string, uuid: string): string {
  return `${path}\0${uuid}`;
}

export function toPersistentLaunchResult(
  launch: DomainLaunch,
  result: DomainLaunch["results"][number],
  sourcePath?: string
): PersistentLaunchResult {
  const sources = toApiLaunch(launch).resultSources;
  const source =
    sourcePath === undefined
      ? Array.from(sources?.values() ?? []).find((item) => item.uuid === result.uuid)
      : sources?.get(resultSourceKey(sourcePath, result.uuid));
  return {
    ...result,
    id: `${launch.id}:${result.uuid}`,
    launchId: launch.id,
    projectId: launch.projectId,
    resultUuid: result.uuid,
    ...(source !== undefined ? { source } : {}),
    createdAt: source?.importedAt ?? launch.createdAt,
    updatedAt: source?.importedAt ?? launch.createdAt,
    version: 1
  };
}

export function hydrateResult(result: PersistentLaunchResult): Launch["results"][number] {
  const normalized = { ...result } as Record<string, unknown>;
  for (const key of [
    "id",
    "launchId",
    "projectId",
    "resultUuid",
    "source",
    "createdAt",
    "updatedAt",
    "deletedAt",
    "version"
  ]) {
    delete normalized[key];
  }
  return normalized as Launch["results"][number];
}

export function toPersistentUploadJob(job: UploadJob): PersistentUploadJob {
  const { archive, ...record } = job;
  if (archive && !job.source) {
    return {
      ...record,
      version: 1,
      source: { mode: "archive-manifest-intake", payloadAvailable: false, archive }
    };
  }
  return { ...record, version: 1 };
}

export function cleanupRuleMatchesScope(
  rule: PersistentCleanupRule,
  query: { projectId?: string; launchId?: string } | undefined
): boolean {
  if (rule.scope.type === "global") {
    return true;
  }
  if (rule.scope.type === "project") {
    return query?.projectId === rule.scope.projectId;
  }
  return query?.launchId === rule.scope.launchId;
}

export function toUploadJob(job: PersistentUploadJob): UploadJob {
  return {
    id: job.id,
    launchId: job.launchId,
    status: job.status,
    receivedFiles: job.receivedFiles,
    importedResults: job.importedResults,
    duplicateResults: job.duplicateResults,
    storedArtifacts: job.storedArtifacts,
    errors: job.errors,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    ...(job.lease !== undefined ? { lease: job.lease } : {}),
    ...(job.source?.mode === "chunked-session" ? { source: job.source } : {}),
    ...(job.source?.mode === "archive-manifest-intake" && job.source.payloadAvailable === false
      ? { archive: job.source.archive }
      : {}),
    ...(job.results !== undefined ? { results: job.results } : {})
  };
}

export function toPersistentUploadSession(session: UploadSession): PersistentUploadSession {
  return {
    id: session.id,
    launchId: session.launchId,
    path: session.path,
    status: session.status,
    totalChunks: session.totalChunks,
    receivedChunks: session.receivedChunks,
    ...(session.totalBytes !== undefined ? { totalBytes: session.totalBytes } : {}),
    receivedBytes: session.receivedBytes,
    files: Array.from(session.files.values()).map((file) => ({
      path: file.path,
      totalChunks: file.totalChunks,
      receivedChunks: file.receivedChunks,
      ...(file.totalBytes !== undefined ? { totalBytes: file.totalBytes } : {}),
      receivedBytes: file.receivedBytes,
      chunks: Array.from(file.chunks.entries()).map(([index, chunk]) => ({
        index,
        bytes: chunk.bytes,
        sha256: chunk.sha256,
        ...(chunk.storageKey !== undefined ? { objectKey: chunk.storageKey } : {}),
        receivedAt: session.updatedAt
      }))
    })),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    version: 1,
    expiresAt: session.expiresAt,
    ...(session.closedAt !== undefined ? { closedAt: session.closedAt } : {}),
    ...(session.completedJobId !== undefined ? { completedJobId: session.completedJobId } : {}),
    ...(session.pendingChunkKeys?.length
      ? {
          cleanup: {
            ...(session.cleanup ?? { reason: "pending-write" as const }),
            pendingChunkKeys: session.pendingChunkKeys
          }
        }
      : session.cleanup !== undefined
        ? { cleanup: session.cleanup }
        : {})
  };
}

export function toUploadSession(session: PersistentUploadSession): UploadSession {
  const cleanup = toUploadSessionCleanup(session.cleanup);
  return {
    ...(session.cleanup?.pendingChunkKeys?.length
      ? { pendingChunkKeys: session.cleanup.pendingChunkKeys }
      : {}),
    id: session.id,
    launchId: session.launchId,
    path: session.path,
    status: session.status,
    totalChunks: session.totalChunks,
    receivedChunks: session.receivedChunks,
    ...(session.totalBytes !== undefined ? { totalBytes: session.totalBytes } : {}),
    receivedBytes: session.receivedBytes,
    files: new Map(session.files.map((file) => [file.path, toUploadSessionFile(file)])),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    expiresAt: session.expiresAt,
    ...(session.closedAt !== undefined ? { closedAt: session.closedAt } : {}),
    ...(cleanup !== undefined ? { cleanup } : {}),
    ...(session.completedJobId !== undefined ? { completedJobId: session.completedJobId } : {})
  };
}

export function toUploadSessionFile(
  file: PersistentUploadSession["files"][number]
): UploadSessionFile {
  return {
    path: file.path,
    totalChunks: file.totalChunks,
    receivedChunks: file.receivedChunks,
    ...(file.totalBytes !== undefined ? { totalBytes: file.totalBytes } : {}),
    receivedBytes: file.receivedBytes,
    chunks: new Map(file.chunks.map((chunk) => [chunk.index, toUploadChunk(chunk)]))
  };
}

export function toUploadChunk(
  chunk: PersistentUploadSession["files"][number]["chunks"][number]
): UploadChunkPayload {
  return {
    storage: chunk.objectKey === undefined ? "memory" : "object",
    bytes: chunk.bytes,
    sha256: chunk.sha256 ?? "",
    ...(chunk.objectKey !== undefined ? { storageKey: chunk.objectKey } : {})
  };
}

function toUploadSessionCleanup(
  cleanup: PersistentUploadSession["cleanup"] | undefined
): UploadSession["cleanup"] | undefined {
  if (
    cleanup === undefined ||
    (cleanup.reason !== "completed" &&
      cleanup.reason !== "aborted" &&
      cleanup.reason !== "expired" &&
      cleanup.reason !== "failed")
  ) {
    return undefined;
  }

  return {
    reason: cleanup.reason,
    ...(cleanup.chunksClearedAt !== undefined ? { chunksClearedAt: cleanup.chunksClearedAt } : {})
  };
}

export function hydrateArtifact(row: PersistentArtifact): ArtifactDescriptor {
  const descriptor = toArtifactDescriptor(row as unknown as ArtifactDescriptor);
  descriptor.compressionMetadata = createCompressionMetadata(
    descriptor.compression,
    descriptor.originalBytes,
    descriptor.storedBytes
  );
  return descriptor;
}

export function toPersistentArtifact(artifact: ArtifactDescriptor): PersistentArtifact {
  return {
    id: artifact.id,
    launchId: artifact.launchId,
    ...(artifact.projectId !== undefined ? { projectId: artifact.projectId } : {}),
    path: artifact.path,
    kind: artifact.kind,
    ...(artifact.contentType !== undefined ? { contentType: artifact.contentType } : {}),
    originalBytes: artifact.originalBytes,
    storedBytes: artifact.storedBytes,
    sha256: artifact.sha256,
    compression: artifact.compression,
    storageKey: artifact.storageKey,
    storage: artifact.storage as unknown as Record<string, unknown>,
    expiresAt: artifact.expiresAt,
    retention: artifact.retention as unknown as Record<string, unknown>,
    cleanup: artifact.cleanup as unknown as Record<string, unknown>,
    upload: artifact.upload as unknown as Record<string, unknown>,
    createdAt: artifact.createdAt,
    updatedAt: artifact.createdAt,
    version: 1
  };
}

export function toPersistentTestCase(testCase: TestCaseRecord): PersistentTestCase {
  return {
    id: testCase.id,
    projectId: testCase.projectId,
    ...(testCase.manual ? { manual: true } : {}),
    ...(testCase.automationId !== undefined ? { automationId: testCase.automationId } : {}),
    ...(testCase.automationIds ? { automationIds: testCase.automationIds } : {}),
    ...(testCase.editedFields !== undefined ? { editedFields: testCase.editedFields } : {}),
    ...(testCase.previousWorkflowStatus !== undefined
      ? { previousWorkflowStatus: testCase.previousWorkflowStatus }
      : {}),
    ...(testCase.precondition !== undefined ? { precondition: testCase.precondition } : {}),
    ...(testCase.manualSteps !== undefined ? { manualSteps: testCase.manualSteps } : {}),
    ...(testCase.caseProperties !== undefined ? { caseProperties: testCase.caseProperties } : {}),
    ...(testCase.testRailImport ? { testRailImport: testCase.testRailImport } : {}),
    ...(testCase.caseFiles !== undefined ? { caseFiles: testCase.caseFiles } : {}),
    ...(testCase.allureId !== undefined ? { allureId: testCase.allureId } : {}),
    name: testCase.name,
    ...(testCase.fullName !== undefined ? { fullName: testCase.fullName } : {}),
    workflowStatus: testCase.workflowStatus,
    tags: testCase.tags,
    ...(testCase.layer !== undefined ? { layer: testCase.layer } : {}),
    ...(testCase.description !== undefined ? { description: testCase.description } : {}),
    customFields: testCase.customFields,
    members: testCase.members,
    links: testCase.links,
    issues: testCase.issues,
    testKeys: testCase.testKeys,
    relations: testCase.relations,
    ...(testCase.scenario !== undefined ? { scenario: testCase.scenario } : {}),
    ...(testCase.expectedResult !== undefined ? { expectedResult: testCase.expectedResult } : {}),
    createdAt: testCase.createdAt,
    updatedAt: testCase.updatedAt,
    version: 1
  };
}

export function toPersistentTestCaseHistory(
  testCaseId: string,
  projectId: string,
  history: TestCaseRecord["historyVersions"][number]
): PersistentTestCaseHistoryVersion {
  return {
    id: `${testCaseId}:${history.launchId}:${history.resultUuid}`,
    testCaseId,
    projectId,
    launchId: history.launchId,
    resultUuid: history.resultUuid,
    status: history.status,
    seenAt: history.seenAt,
    ...(history.historyId !== undefined ? { historyId: history.historyId } : {}),
    createdAt: history.seenAt,
    updatedAt: history.seenAt,
    version: 1
  };
}

export function toApiLaunch(launch: DomainLaunch): Launch;
export function toApiLaunch(launch: DomainLaunch | undefined): Launch | undefined;
export function toApiLaunch(launch: DomainLaunch | undefined): Launch | undefined {
  return launch as Launch | undefined;
}

export function hydrateLaunch(persistent: Omit<PersistentLaunch, "resultCount">): Launch {
  const launch: Launch = {
    id: persistent.id,
    projectId: persistent.projectId,
    name: persistent.name,
    status: persistent.status,
    createdAt: persistent.createdAt,
    results: [],
    ...(persistent.branch !== undefined ? { branch: persistent.branch } : {}),
    ...(persistent.commitSha !== undefined ? { commitSha: persistent.commitSha } : {}),
    ...(persistent.buildNumber !== undefined ? { buildNumber: persistent.buildNumber } : {}),
    ...(persistent.closedAt !== undefined ? { closedAt: persistent.closedAt } : {}),
    ...(persistent.archivedAt !== undefined ? { archivedAt: persistent.archivedAt } : {}),
    ...(persistent.failedAt !== undefined ? { failedAt: persistent.failedAt } : {})
  };
  if (persistent.closePipeline !== undefined) {
    launch.closePipeline = {
      ...persistent.closePipeline,
      pendingUploads: persistent.closePipeline.pendingUploadIds.map((id) => ({
        id,
        kind: "job",
        status: "unknown"
      })),
      summary: {
        totalResults: 0,
        counters: { failed: 0, broken: 0, passed: 0, skipped: 0, unknown: 0 },
        uploadJobs: emptyJobSummary(),
        processedTestCases: persistent.closePipeline.processedTestCases
      }
    };
  }
  return launch;
}

export function hydrateCaseHistory(version: PersistentTestCaseHistoryVersion) {
  return {
    launchId: version.launchId,
    resultUuid: version.resultUuid,
    status: version.status,
    seenAt: version.seenAt,
    ...(version.historyId !== undefined ? { historyId: version.historyId } : {})
  };
}

export function hydrateTestCase(
  testCase: PersistentTestCase,
  history: PersistentTestCaseHistoryVersion[]
): TestCaseRecord {
  return {
    id: testCase.id,
    projectId: testCase.projectId,
    ...(testCase.manual ? { manual: true } : {}),
    ...(testCase.automationId !== undefined ? { automationId: testCase.automationId } : {}),
    ...(testCase.automationIds ? { automationIds: testCase.automationIds } : {}),
    ...(testCase.editedFields !== undefined ? { editedFields: testCase.editedFields } : {}),
    ...(testCase.previousWorkflowStatus !== undefined
      ? { previousWorkflowStatus: testCase.previousWorkflowStatus }
      : {}),
    ...(testCase.precondition !== undefined ? { precondition: testCase.precondition } : {}),
    ...(testCase.manualSteps !== undefined ? { manualSteps: testCase.manualSteps } : {}),
    ...(testCase.caseProperties !== undefined ? { caseProperties: testCase.caseProperties } : {}),
    ...(testCase.testRailImport ? { testRailImport: testCase.testRailImport } : {}),
    ...(testCase.caseFiles !== undefined ? { caseFiles: testCase.caseFiles } : {}),
    name: testCase.name,
    workflowStatus: testCase.workflowStatus,
    tags: testCase.tags,
    customFields: testCase.customFields,
    members: testCase.members,
    links: testCase.links,
    issues: testCase.issues,
    testKeys: testCase.testKeys,
    relations: testCase.relations,
    historyVersions: history.map(hydrateCaseHistory),
    createdAt: testCase.createdAt,
    updatedAt: testCase.updatedAt,
    ...(testCase.allureId !== undefined ? { allureId: testCase.allureId } : {}),
    ...(testCase.fullName !== undefined ? { fullName: testCase.fullName } : {}),
    ...(testCase.layer !== undefined ? { layer: testCase.layer } : {}),
    ...(testCase.description !== undefined ? { description: testCase.description } : {}),
    ...(testCase.scenario !== undefined ? { scenario: testCase.scenario } : {}),
    ...(testCase.expectedResult !== undefined ? { expectedResult: testCase.expectedResult } : {})
  };
}
