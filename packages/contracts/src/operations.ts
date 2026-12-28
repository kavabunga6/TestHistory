import type { TestRailJobStage } from "./testRailJobs.js";

export const operationKinds = ["upload", "testrail", "ci", "delivery"] as const;
export type OperationKind = (typeof operationKinds)[number];
export const operationStates = [
  "queued",
  "running",
  "paused",
  "completed",
  "partial",
  "failed",
  "canceled"
] as const;
export type OperationState = (typeof operationStates)[number];
export type OperationStage =
  "receive" | "parse" | "automation" | "notification" | "issue" | TestRailJobStage;
export type OperationReason =
  | "access"
  | "connection"
  | "limit"
  | "storage"
  | "data"
  | "checksum"
  | "ci"
  | "delivery"
  | "expired"
  | "paused"
  | "canceled"
  | "worker"
  | "notice"
  | "recovered"
  | "failure";
export type OperationLogItem = {
  stage: OperationStage;
  reason: OperationReason;
  batch?: number;
  count: number;
};
export type OperationJob = {
  kind: OperationKind;
  id: string;
  state: OperationState;
  stage: OperationStage;
  createdAt: string;
  updatedAt: string;
  launchId?: string;
  pipelineUrl?: string;
  mode?: "apply" | "preview";
  processed?: number;
  total?: number;
  attempts?: number;
  responseStatus?: number;
  nextAttemptAt?: string;
  progressUnit?: "chunks" | "files" | "stages";
  reason?: OperationReason;
  action?: "resume" | "pause" | "retry";
  revision?: number;
  log: OperationLogItem[];
  omitted: number;
};
export type OperationsPage = {
  items: OperationJob[];
  total: number;
  offset: number;
  limit: number;
  historyLimit: number;
  limited: boolean;
};

export type VolumeStats = { availableBytes: number; totalBytes: number };
export type TimingStats = { count: number; errors: number; sampleSize: number; p95Ms: number };
export type VerifiedBackup = {
  format: "testhistory-encrypted-v1";
  driver: "file" | "postgres";
  createdAt: string;
  verifiedAt: string;
  snapshotBytes: number;
  objects: number;
  storedBytes: number;
  originalBytes: number;
  durationMs: number;
};
export const backupScheduleLimits = {
  maxIntervalMinutes: 31 * 24 * 60,
  maxCronLength: 256,
  previewCount: 3,
  maxRetentionDays: 3650
} as const;
export type BackupTiming =
  | { kind: "manual" }
  | { kind: "interval"; minutes: number }
  | { kind: "daily"; time: string; timeZone: string }
  | { kind: "weekly"; time: string; timeZone: string; weekday: number }
  | { kind: "cron"; expression: string; timeZone: string };

export type BackupCronIssue =
  "syntax" | "minute" | "hour" | "monthDay" | "month" | "weekDay" | "date" | "timeZone";
export type BackupCronPreview =
  { calculatedAt: string; runs: string[] } | { issue: BackupCronIssue };
export type BackupSchedule = {
  revision: string;
  timing: BackupTiming;
  retentionDays: number | null;
};
export type BackupDrill = {
  status: "passed" | "failed";
  checkedAt: string;
  durationMs: number;
};
export type BackupListItem = {
  id: string;
  kind: "manual" | "scheduled";
  summary: VerifiedBackup;
  drill?: BackupDrill;
};
export type BackupPage = {
  items: BackupListItem[];
  total: number;
  limit: number;
  offset: number;
  unavailable: number;
};
export type BackupRotation = {
  finishedAt: string;
  removed: number;
  failed: number;
};
export type ServerMetrics = {
  sampledAt: string;
  backupStorage: VolumeStats | null;
  persistence: {
    driver: "file" | "postgres" | "memory";
    writable: boolean;
    migrated: boolean;
    lastWriteFailureAt: string | null;
    snapshotBytes: number | null;
    multipartCleanup?: { retried: number; unconfirmed: number };
    storage: VolumeStats | null;
    spool: VolumeStats | null;
  };
  runtime: {
    uptimeSeconds: number;
    cpuPercent: number;
    lagP95Ms: number;
    rssBytes: number;
    heapBytes: number;
    externalBytes: number;
    arrayBuffersBytes: number;
  };
  uploads: {
    bytes: number;
    jobs: number;
    peakBytes: number;
    peakJobs: number;
    refused: number;
    open: number;
    receivedBytes: number;
    queued: number;
    processing: number;
    failed: number;
    partial: number;
    oldestSeconds: number;
    inboundBytes: number;
    inboundLimit: number;
    inboundPeak: number;
    inboundRefused: number;
  };
  timings: Record<"receive" | "commit" | "process" | "download", TimingStats>;
  backup: {
    status: "disabled" | "idle" | "capture" | "verify" | "failed";
    configured: boolean;
    intervalMinutes: number;
    schedule?: BackupSchedule;
    drill?: BackupDrill;
    lastId?: string;
    checkingId?: string;
    historyRevision?: number;
    rotation?: BackupRotation;
    operation?: "manual" | "scheduled" | "drill" | "cleanup";
    nextAt?: string;
    startedAt?: string;
    last?: VerifiedBackup;
    error?: "configuration" | "storage" | "verification" | "cancelled";
    progress?: { processed: number; total: number };
  };
};
export const retentionLimits = {
  maxDays: 3650,
  maxGraceDays: 365,
  planMinutes: 15
} as const;

export const attachmentTypes = ["image", "video", "text", "archive", "other"] as const;
export type AttachmentType = (typeof attachmentTypes)[number];
export type RetentionFilter = { projectId?: string; kind?: AttachmentType; minimumDays?: number };
export type RetentionConfirmation = RetentionFilter & {
  asOf: string;
  confirmation: string;
  confirmed: boolean;
};
export type RetentionGroup = {
  projectId: string;
  kind: AttachmentType;
  files: number;
  storedBytes: number;
  eligible: number;
  reclaimableBytes: number;
  selected: number;
  selectedBytes: number;
  excluded: Record<"active" | "unlinked" | "shared" | "diagnostic" | "retained", number>;
};
export type RetentionPreview = {
  asOf: string;
  confirmation: string;
  items: RetentionGroup[];
  limit: number;
  eligible: number;
  selected: number;
  reclaimableBytes: number;
  selectedBytes: number;
};
export type RetentionApplied = {
  ok: true;
  id: string;
  removed: number;
  bytes: number;
  pending: boolean;
};
export type RetentionFailure = {
  ok: false;
  error: "plan_changed" | "backup_required" | "permission_denied" | "write_failed";
};
export type RetentionStatus =
  | { status: "idle" }
  | ({
      id: string;
      startedAt: string;
      selected: number;
      selectedBytes: number;
    } & (
      | { status: "running"; progress?: { processed: number; total: number } }
      | { status: "finished"; finishedAt: string; result: RetentionApplied | RetentionFailure }
    ));
