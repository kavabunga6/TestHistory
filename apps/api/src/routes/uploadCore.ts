import { randomUUID } from "node:crypto";
import {
  normalizeAllureResult,
  parseAllureCompatibilityFile,
  type AllureArchiveManifestEntry
} from "@testhistory/allure-parser";
import {
  mapWithConcurrency,
  prepareArtifact,
  type ArtifactPolicy,
  type ArtifactResultStatus
} from "@testhistory/artifacts";
import {
  serializeArtifactChecksumDuplicates,
  serializeArtifactDescriptor
} from "./artifact-responses.js";
import {
  summarizeStoredLaunch,
  type AppStore,
  type Launch,
  type LaunchResultSource,
  type UploadJob
} from "../store.js";
import { resultSourceKey, toUploadJob } from "../storeMappers.js";
import { commitUpload, refreshCommittedUpload, type UploadContext } from "./uploadImportCommit.js";

import {
  jsonBatchSyncByteLimit,
  jsonBatchSyncFileLimit,
  maxArchiveDiagnostics,
  maxArchiveManifestEntries,
  type ArchiveManifestDiagnostic,
  type CompatibilityFileImport,
  type JsonBatchBackpressureResponse,
  type UploadFile
} from "./uploadTypes.js";
import {
  artifactPolicyForProject,
  buildJobIngestionStatus,
  serializeUploadJob,
  serializeUploadSession
} from "./uploadSerialization.js";
import { assembleFile } from "./uploadChunked.js";
import { runUploadSession } from "./uploadSessionLifecycle.js";
import { serializeWrites } from "../serializeWrites.js";
import {
  buildAttachmentFileIndex,
  enrichResultAttachmentPreviews
} from "./uploadAttachmentPreviews.js";
import { uploadResultReference } from "./uploadResultReferences.js";

export function validateJsonBatchUploadSize(
  files: Array<{ path: string; content: string }>
): JsonBatchBackpressureResponse | undefined {
  const observedBytes = files.reduce(
    (sum, file) => sum + Buffer.byteLength(file.content, "utf8"),
    0
  );

  if (files.length <= jsonBatchSyncFileLimit && observedBytes <= jsonBatchSyncByteLimit) {
    return undefined;
  }

  return {
    kind: "upload-backpressure",
    code: "upload.backpressure.batch_too_large",
    accepted: false,
    retryable: true,
    redacted: true,
    limits: {
      files: jsonBatchSyncFileLimit,
      bytes: jsonBatchSyncByteLimit
    },
    observed: {
      files: files.length,
      bytes: observedBytes
    },
    recommendation:
      "Use chunked upload or archive upload for high-volume result sets; JSON batch upload is reserved for small synchronous imports."
  };
}

async function finishUploadSession(store: AppStore, id: string) {
  try {
    return await runUploadSession(store, id);
  } catch {
    // A terminal job is itself a durable cleanup request. If the first
    // cleanup marker could not be saved, the next sweep will retry it.
    return undefined;
  }
}

export async function processUploadJob(store: AppStore, job: UploadJob, claimToken?: string) {
  if (job.source?.mode !== "chunked-session")
    return processCurrentUploadJob(store, job, claimToken);
  return serializeWrites(store.uploadJobs, [job.id], async () => {
    const persisted =
      store.driver === "postgres"
        ? await store.repositories.uploadJobs.findById(job.id)
        : undefined;
    const cached = store.uploadJobs.get(job.id);
    const current = persisted ? toUploadJob(persisted) : { ...(cached ?? job) };
    if (
      persisted &&
      cached?.status !== current.status &&
      (current.status === "completed" || current.status === "completed_with_errors")
    ) {
      await refreshCommittedUpload(store, current.launchId);
    }
    if (persisted) store.uploadJobs.set(current.id, current);
    if (
      current.source?.mode === "chunked-session" &&
      current.status !== "queued" &&
      current.status !== "processing"
    ) {
      await finishUploadSession(store, current.source.sessionId);
    }
    return processCurrentUploadJob(store, current, claimToken);
  });
}

async function processCurrentUploadJob(
  store: AppStore,
  job: UploadJob,
  claimToken?: string
): Promise<
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; statusCode: 409 | 404; body: Record<string, unknown> }
> {
  if (job.status === "completed" || job.status === "completed_with_errors") {
    return {
      ok: true,
      body: {
        job: serializeUploadJob(job),
        status: buildJobIngestionStatus(store, job),
        results: job.results ?? [],
        idempotent: true
      }
    };
  }

  if (job.status === "processing") {
    const lease = job.lease;
    if (
      lease === undefined ||
      lease.claimToken !== claimToken ||
      Date.parse(lease.expiresAt) <= Date.now()
    ) {
      return {
        ok: false,
        statusCode: 409,
        body: {
          message:
            lease === undefined
              ? "Upload job is already processing"
              : "Upload job is leased by another worker or the lease expired",
          job: serializeUploadJob(job),
          status: buildJobIngestionStatus(store, job)
        }
      };
    }
  }

  if (job.status === "failed") {
    return {
      ok: false,
      statusCode: 409,
      body: {
        message: "Upload job failed and requires replay",
        job: serializeUploadJob(job),
        status: buildJobIngestionStatus(store, job)
      }
    };
  }

  if (job.source?.mode !== "chunked-session") {
    return {
      ok: false,
      statusCode: 409,
      body: {
        message: "Upload job payload is not available to this worker boundary",
        job: serializeUploadJob(job),
        processing: {
          mode: job.archive === undefined ? "unknown" : "archive-manifest-intake",
          queue: "ingestion.parse",
          workerBoundary: job.archive?.workerBoundary ?? "chunked-session-import",
          payloadAvailable: false
        }
      }
    };
  }

  const session = (await runUploadSession(store, job.source.sessionId))?.session;
  if (session === undefined) {
    return {
      ok: false,
      statusCode: 404,
      body: {
        message: "Upload session payload is missing",
        job: serializeUploadJob(job)
      }
    };
  }

  if (
    session.status !== "completed" ||
    session.completedJobId !== job.id ||
    session.launchId !== job.launchId
  ) {
    return {
      ok: false,
      statusCode: 409,
      body: {
        message: `Upload session is ${session.status}`,
        session: serializeUploadSession(session),
        job: serializeUploadJob(job)
      }
    };
  }

  let result;
  try {
    const files = await Promise.all(
      Array.from(session.files.values()).map(async (file) => ({
        path: file.path,
        content: await assembleFile(file, store.artifactObjects)
      }))
    );
    result = await importFiles(store, job.launchId, files, job);
  } catch {
    // A transient read, object write or transaction error must not retire
    // the session. A leased job remains retryable by its owner or on expiry.
    const persisted =
      store.driver === "postgres"
        ? await store.repositories.uploadJobs.findById(job.id).catch(() => undefined)
        : undefined;
    const current = persisted ? toUploadJob(persisted) : (store.uploadJobs.get(job.id) ?? job);
    if (current.status === "completed" || current.status === "completed_with_errors") {
      if (persisted) await refreshCommittedUpload(store, current.launchId);
      store.uploadJobs.set(current.id, current);
      await finishUploadSession(store, session.id);
      return processCurrentUploadJob(store, current, claimToken);
    }
    if (persisted) store.uploadJobs.set(current.id, current);
    return {
      ok: false,
      statusCode: 409,
      body: {
        message: "Upload job processing could not be confirmed. Retry the job.",
        retryable: true,
        job: serializeUploadJob(current),
        session: serializeUploadSession(session)
      }
    };
  }

  // The job and its results are committed. A delayed cleanup must never turn
  // a successful import into a failed job or cause the worker to import twice.
  const completed = await finishUploadSession(store, session.id);
  return {
    ok: true,
    body: {
      session: serializeUploadSession(completed?.session ?? session),
      ...result
    }
  };
}

export async function importFiles(
  store: AppStore,
  launchId: string,
  files: UploadFile[],
  existingJob?: UploadJob,
  context?: UploadContext
) {
  const { launch, job, imported, compatibilityFiles, prepared } = await commitUpload(
    store,
    launchId,
    (current) => prepareUpload(store, current, files, existingJob),
    context
  );
  const storedArtifactIds = new Set(prepared.map((artifact) => artifact.id));
  return {
    job,
    imported,
    results: job.results,
    compatibilityFiles,
    artifacts: prepared.map(serializeArtifactDescriptor),
    checksumDuplicates: serializeArtifactChecksumDuplicates(
      Array.from(store.artifacts.values()).filter((artifact) => artifact.launchId === launch.id),
      storedArtifactIds
    ),
    launch: summarizeStoredLaunch(launch)
  };
}

async function prepareUpload(
  store: AppStore,
  current: Launch,
  files: UploadFile[],
  existingJob?: UploadJob
) {
  const launch = {
    ...current,
    results: [...current.results],
    resultSources: new Map(current.resultSources)
  };
  const now = new Date().toISOString();
  const job: UploadJob & { results: NonNullable<UploadJob["results"]> } = {
    ...existingJob,
    id: existingJob?.id ?? randomUUID(),
    launchId: launch.id,
    status: "processing",
    receivedFiles: files.length,
    importedResults: 0,
    duplicateResults: 0,
    storedArtifacts: 0,
    errors: [],
    results: [],
    createdAt: existingJob?.createdAt ?? now,
    updatedAt: now
  };

  const imported = [];
  const knownResultUuids = new Set(launch.results.map((result) => result.uuid));
  const duplicateFileIndexes = new Set<number>();
  const compatibilityFiles: CompatibilityFileImport[] = [];
  const attachmentFilesByPath = buildAttachmentFileIndex(files);

  for (const [index, file] of files.entries()) {
    if (!isSupportedAllureCompatibilityFile(file.path)) {
      continue;
    }

    const parsed = parseAllureCompatibilityFile(file.path, toUtf8(file.content));
    if (!parsed.ok) {
      job.errors.push({ path: file.path, errors: parsed.errors, warnings: parsed.warnings });
      compatibilityFiles.push({
        path: file.path,
        kind: compatibilityKindFromPath(file.path),
        status: "diagnostic",
        warnings: parsed.warnings,
        errors: parsed.errors
      });
      continue;
    }

    if (parsed.value.kind === "executor") {
      launch.executor = toExecutorReadModel(parsed.value.value);
    }

    if (parsed.value.kind !== "result") {
      compatibilityFiles.push({
        path: file.path,
        kind: parsed.value.kind,
        status: "imported",
        warnings: parsed.warnings,
        errors: []
      });
      continue;
    }

    const normalized = enrichResultAttachmentPreviews(
      normalizeAllureResult(parsed.value.value),
      attachmentFilesByPath,
      launch.id
    );
    if (
      knownResultUuids.has(normalized.uuid) ||
      hasResultSource(launch, file.path, normalized.uuid)
    ) {
      job.duplicateResults += 1;
      duplicateFileIndexes.add(index);
      job.results.push(uploadResultReference(launch.id, file.path, normalized.uuid, "duplicate"));
      compatibilityFiles.push({
        path: file.path,
        kind: "result",
        status: "duplicate",
        uuid: normalized.uuid,
        warnings: parsed.warnings,
        errors: []
      });
      continue;
    }

    launch.results.push(normalized);
    knownResultUuids.add(normalized.uuid);
    markResultSource(launch, file.path, normalized.uuid);
    job.importedResults += 1;
    job.results.push(uploadResultReference(launch.id, file.path, normalized.uuid, "imported"));
    imported.push({ path: file.path, uuid: normalized.uuid, warnings: parsed.warnings });
    compatibilityFiles.push({
      path: file.path,
      kind: "result",
      status: "imported",
      uuid: normalized.uuid,
      warnings: parsed.warnings,
      errors: []
    });
  }

  const policy = artifactPolicyForProject(store, launch.projectId);
  const filesToStore = files.filter((_, index) => !duplicateFileIndexes.has(index));
  const preparedArtifacts = await mapWithConcurrency(
    filesToStore,
    policy.maxUploadConcurrency,
    async (file) => {
      try {
        return prepareArtifact({
          launchId: launch.id,
          projectId: launch.projectId,
          path: file.path,
          content: file.content,
          resultStatus: file.resultStatus ?? inferResultStatus(file),
          policy
        });
      } catch (error) {
        job.errors.push({
          path: file.path,
          errors: [error instanceof Error ? error.message : String(error)],
          warnings: []
        });
        return undefined;
      }
    }
  );

  const prepared = preparedArtifacts.filter((item) => item !== undefined);
  job.storedArtifacts = prepared.length;
  job.status = job.errors.length > 0 ? "completed_with_errors" : "completed";
  delete job.lease;
  job.updatedAt = new Date().toISOString();
  return {
    launch,
    job,
    imported,
    compatibilityFiles,
    prepared,
    concurrency: policy.maxUploadConcurrency,
    existingJob
  };
}

export function isSupportedAllureCompatibilityFile(path: string): boolean {
  const normalizedPath = path.replaceAll("\\", "/").toLowerCase();
  const basename = normalizedPath.split("/").at(-1) ?? normalizedPath;
  return (
    basename.endsWith("-result.json") ||
    basename.endsWith("-container.json") ||
    basename === "environment.properties" ||
    basename === "executor.json" ||
    basename === "categories.json" ||
    ((normalizedPath.startsWith("history/") || normalizedPath.includes("/history/")) &&
      basename.endsWith(".json"))
  );
}

export function compatibilityKindFromPath(path: string): CompatibilityFileImport["kind"] {
  const normalizedPath = path.replaceAll("\\", "/").toLowerCase();
  const basename = normalizedPath.split("/").at(-1) ?? normalizedPath;
  if (basename.endsWith("-result.json")) {
    return "result";
  }
  if (basename.endsWith("-container.json")) {
    return "container";
  }
  if (basename === "environment.properties") {
    return "environment";
  }
  if (basename === "executor.json") {
    return "executor";
  }
  if (basename === "categories.json") {
    return "categories";
  }
  if (
    (normalizedPath.startsWith("history/") || normalizedPath.includes("/history/")) &&
    basename.endsWith(".json")
  ) {
    return "history";
  }
  return "unsupported";
}

export function toExecutorReadModel(
  value: Record<string, unknown>
): NonNullable<Launch["executor"]> {
  return {
    ...optionalStringProperty(value, "name"),
    ...optionalStringProperty(value, "type"),
    ...optionalStringProperty(value, "buildName"),
    ...optionalStringProperty(value, "buildUrl"),
    ...optionalStringProperty(value, "reportUrl")
  };
}

function optionalStringProperty<T extends "name" | "type" | "buildName" | "buildUrl" | "reportUrl">(
  value: Record<string, unknown>,
  key: T
): Pick<NonNullable<Launch["executor"]>, T> | object {
  const candidate = value[key];
  return typeof candidate === "string" ? { [key]: candidate } : {};
}

export function ensureLaunchAcceptsUploads(launch: Launch) {
  if (launch.status === "open") {
    return undefined;
  }

  return {
    message: `Launch does not accept uploads while ${launch.status}`,
    launch: summarizeStoredLaunch(launch)
  };
}

export function archiveProcessingContract(policy: ArtifactPolicy) {
  return {
    mode: "archive-manifest-intake",
    extraction: "deferred",
    storesArchivePayload: false,
    payloadsAcceptedOnThisEndpoint: false,
    queue: "ingestion.parse",
    workerBoundary: "archive-unpack-planned",
    bounded: {
      maxEntries: maxArchiveManifestEntries,
      maxDiagnostics: maxArchiveDiagnostics,
      maxUploadSessionBytes: policy.maxUploadSessionBytes,
      maxArtifactBytes: policy.maxArtifactBytes,
      maxUploadConcurrency: policy.maxUploadConcurrency,
      compression: "artifact-policy"
    }
  };
}

export function archiveOversizedDiagnostic(
  totalUncompressedBytes: number,
  advertisedCompressedBytes: number | undefined,
  maxUploadSessionBytes: number
): ArchiveManifestDiagnostic | undefined {
  const advertisedBytes = Math.max(totalUncompressedBytes, advertisedCompressedBytes ?? 0);
  if (advertisedBytes <= maxUploadSessionBytes) {
    return undefined;
  }

  return {
    scope: "archive",
    severity: "error",
    code: "archive_manifest.too_large",
    message: `Archive manifest advertises ${advertisedBytes} bytes, above max session size ${maxUploadSessionBytes}`
  };
}

export function archiveEntryDiagnostics(
  entries: AllureArchiveManifestEntry[]
): ArchiveManifestDiagnostic[] {
  return entries.map((entry, index) => ({
    scope: "entry",
    severity: entry.ignored ? "warning" : "info",
    code: entry.ignored ? "archive_entry.ignored" : "archive_entry.accepted",
    index,
    path: entry.path,
    kind: entry.kind,
    message: entry.ignored
      ? (entry.reason ?? "Archive entry will be ignored")
      : "Archive entry is eligible for bounded async processing"
  }));
}

export function redactArchiveName(name: string | undefined): string | undefined {
  if (name === undefined) {
    return undefined;
  }
  const normalized = name.replaceAll("\\", "/").split("/").at(-1)?.trim();
  return normalized === undefined || normalized.length === 0 ? undefined : normalized;
}

export function toUtf8(content: Buffer | string): string {
  return Buffer.isBuffer(content) ? content.toString("utf8") : content;
}

export function inferResultStatus(file: UploadFile): ArtifactResultStatus {
  if (!file.path.endsWith("-result.json")) {
    return "other";
  }

  const parsed = parseAllureCompatibilityFile(file.path, toUtf8(file.content));
  return parsed.ok && parsed.value.kind === "result"
    ? (parsed.value.value.status ?? "other")
    : "other";
}

function hasResultSource(launch: Launch, path: string, uuid: string): boolean {
  return getResultSources(launch).has(resultSourceKey(path, uuid));
}

function markResultSource(launch: Launch, path: string, uuid: string) {
  getResultSources(launch).set(resultSourceKey(path, uuid), {
    path,
    uuid,
    importedAt: new Date().toISOString()
  });
}

function getResultSources(launch: Launch): Map<string, LaunchResultSource> {
  launch.resultSources ??= new Map();
  return launch.resultSources;
}
