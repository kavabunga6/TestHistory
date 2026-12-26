import type {
  AppStore,
  LaunchClosePendingUpload,
  LaunchCloseProcessingSummary,
  UploadJob,
  UploadSession
} from "./store.js";

// Manifest intake retains the public queued status for archive diagnostics.
// Older PostgreSQL rows without metadata could be real work, so only exclude
// records that explicitly describe a manifest with no payload or lease.
export function isManifestOnlyJob(job: UploadJob) {
  return (
    !job.source &&
    !job.lease &&
    job.archive?.format === "allure-results-archive-manifest" &&
    job.archive.workerBoundary === "archive-unpack-planned" &&
    job.archive.storesArchivePayload === false &&
    job.archive.payloadsAcceptedOnThisEndpoint === false
  );
}

export function ingestionJobs(store: AppStore, launchId?: string) {
  return Array.from(store.uploadJobs.values()).filter(
    (job) => (launchId === undefined || job.launchId === launchId) && !isManifestOnlyJob(job)
  );
}

export function emptyJobSummary(): LaunchCloseProcessingSummary["uploadJobs"] {
  return {
    total: 0,
    queued: 0,
    processing: 0,
    completed: 0,
    completedWithErrors: 0,
    failed: 0,
    receivedFiles: 0,
    importedResults: 0,
    duplicateResults: 0,
    storedArtifacts: 0
  };
}

export function countJob(summary: LaunchCloseProcessingSummary["uploadJobs"], job: UploadJob) {
  if (isManifestOnlyJob(job)) return;
  summary.total++;
  summary[job.status === "completed_with_errors" ? "completedWithErrors" : job.status]++;
  summary.receivedFiles += job.receivedFiles;
  summary.importedResults += job.importedResults;
  summary.duplicateResults += job.duplicateResults;
  summary.storedArtifacts += job.storedArtifacts;
}

export function pendingSession(session: UploadSession): LaunchClosePendingUpload {
  return {
    kind: "session",
    id: session.id,
    status: session.status,
    path: session.path,
    receivedChunks: session.receivedChunks,
    totalChunks: session.totalChunks,
    expiresAt: session.expiresAt
  };
}

export function pendingJob(job: UploadJob): LaunchClosePendingUpload {
  return { kind: "job", id: job.id, status: job.status, receivedFiles: job.receivedFiles };
}
