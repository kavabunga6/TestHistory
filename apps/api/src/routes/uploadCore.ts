import { randomUUID } from "node:crypto";
import { normalizeAllureResult, parseAllureCompatibilityFile } from "@testhistory/allure-parser";
import {
  defaultArtifactPolicy,
  mapWithConcurrency,
  prepareArtifactForUpload,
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
import { refreshCommittedUpload } from "./uploadRefresh.js";
import { commitUpload, type UploadContext } from "./uploadImportCommit.js";

import type { CompatibilityFileImport, UploadSource } from "./uploadTypes.js";
import {
  artifactPolicyForProject,
  buildJobIngestionStatus,
  serializeUploadJob,
  serializeUploadSession
} from "./uploadSerialization.js";
import { planSessionAssembly, UploadPolicyMismatch } from "./uploadChunked.js";
import { deferBusyUpload, underUploadLease } from "./uploadLease.js";
import { reserveUploadCapacity } from "../uploadCapacity.js";
import { runUploadSession } from "./uploadSessionLifecycle.js";
import { serializeWrites } from "../serializeWrites.js";
import {
  buildAttachmentFileIndex,
  enrichResultAttachmentPreviews
} from "./uploadAttachmentPreviews.js";
import { withSessionSources } from "./uploadSources.js";
import { compatibilityKindFromPath, metadataUsage, metadataError } from "./uploadMetadata.js";
import { uploadResultReference } from "./uploadResultReferences.js";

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

  if (job.status === "queued" && claimToken !== undefined)
    return {
      ok: false,
      statusCode: 409,
      body: { message: "Upload job must be claimed again", job: serializeUploadJob(job) }
    };
  if (job.status === "processing") {
    const lease = job.lease;
    if (
      lease === undefined ||
      lease.claimToken !== claimToken ||
      !(Date.parse(lease.expiresAt) > Date.now()) ||
      !Number.isFinite(Date.parse(lease.claimedAt))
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

  const id = job.source.sessionId;
  return underUploadLease(store, job, () => importSession(store, job, id, claimToken));
}

async function importSession(
  store: AppStore,
  job: UploadJob,
  sessionId: string,
  claimToken?: string
): ReturnType<typeof processCurrentUploadJob> {
  const session = (await runUploadSession(store, sessionId))?.session;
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
    const policy = defaultArtifactPolicy();
    const plan = planSessionAssembly([...session.files.values()], policy);
    if (plan.bytes !== session.receivedBytes) throw new Error("Inconsistent upload session size");
    const metadataBytes = metadataUsage(session.files.values());
    if (metadataBytes === undefined)
      return {
        ok: false,
        statusCode: 409,
        body: {
          code: "upload.metadata.limit",
          message: metadataError,
          retryable: false,
          redacted: true,
          job: serializeUploadJob(job)
        }
      };
    const release = reserveUploadCapacity(store, plan.bytes, policy, metadataBytes);
    if (!release)
      return {
        ok: false,
        statusCode: 409,
        body: {
          code: "upload.backpressure.processing_capacity",
          message: "Other imports are using the available processing capacity. Retry later.",
          job: serializeUploadJob(await deferBusyUpload(store, job)),
          retryable: true,
          redacted: true
        }
      };
    try {
      const projectId = store.launches.get(job.launchId)?.projectId;
      if (!projectId) throw new Error("Unknown launch project");
      result = await withSessionSources(
        store,
        session,
        projectId,
        artifactPolicyForProject(store, projectId),
        plan,
        (files) => importFiles(store, job.launchId, files, job)
      );
    } finally {
      release();
    }
  } catch (error) {
    if (error instanceof UploadPolicyMismatch)
      return {
        ok: false,
        statusCode: 409,
        body: {
          code: "upload.policy.changed",
          message: "Restore the upload limits used to accept this session before retrying.",
          job: serializeUploadJob(job),
          retryable: false,
          redacted: true
        }
      };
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
  files: UploadSource[],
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
  files: UploadSource[],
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
  const resultStatuses = new Map<UploadSource, ArtifactResultStatus>();
  const compatibilityFiles: CompatibilityFileImport[] = [];
  const attachmentFilesByPath = buildAttachmentFileIndex(files);

  for (const [index, file] of files.entries()) {
    if ("staged" in file || compatibilityKindFromPath(file.path) === "unsupported") {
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

    const normalized = normalizeAllureResult(parsed.value.value);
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

    resultStatuses.set(file, parsed.value.value.status ?? "other");
    launch.results.push(
      enrichResultAttachmentPreviews(normalized, attachmentFilesByPath, launch.id)
    );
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
        if ("staged" in file) return file.staged;
        return await prepareArtifactForUpload({
          launchId: launch.id,
          projectId: launch.projectId,
          path: file.path,
          content: file.content,
          resultStatus: file.resultStatus ?? resultStatuses.get(file) ?? "other",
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

function toExecutorReadModel(value: Record<string, unknown>): NonNullable<Launch["executor"]> {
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

function toUtf8(content: Buffer | string): string {
  return Buffer.isBuffer(content) ? content.toString("utf8") : content;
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
