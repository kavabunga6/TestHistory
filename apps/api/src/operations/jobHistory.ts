import type {
  OperationJob,
  OperationKind,
  OperationLogItem,
  OperationReason,
  OperationsPage,
  OperationState
} from "@testhistory/contracts";
import type {
  AutomationJob,
  PersistentIntegrationDelivery,
  Project,
  RailJobRecord
} from "@testhistory/domain";
import type { AppStore, UploadJob, UploadSession } from "../store.js";
import { toUploadJob, toUploadSession } from "../storeMappers.js";
import { jobProgress } from "../routes/uploadSerialization.js";

const historyLimit = 250;
const logLimit = 25;
export type JobFilter = {
  kind?: OperationKind;
  state?: OperationState;
  limit?: number;
  offset?: number;
};
const recency = (a: { updatedAt: string; id: string }, b: { updatedAt: string; id: string }) =>
  b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);

// Error strings may include uploaded filenames, assertion data, bearer headers or remote responses.
// Only codes from this allowlist cross the dashboard and export boundaries.
function reasonFor(input?: string): OperationReason {
  if (!input) return "failure";
  if (/auth|permission|access|denied|credential|forbidden|unauthorized/i.test(input))
    return "access";
  if (/checksum|digest|sha256|corrupt/i.test(input)) return "checksum";
  if (/rate.limit|quota|limit|too large|too many|429/i.test(input)) return "limit";
  if (/storage|object|space|disk|persist/i.test(input)) return "storage";
  if (/timeout|connect|fetch|network|unavailable|dns|request_failed/i.test(input))
    return "connection";
  if (/invalid|missing|json|unsupported|malformed|parse/i.test(input)) return "data";
  if (/recovered/i.test(input)) return "recovered";
  return "failure";
}

function entry(
  job: { id: string; createdAt: string; updatedAt: string },
  kind: OperationKind,
  state: OperationState,
  stage: OperationJob["stage"]
): OperationJob {
  return {
    id: job.id,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    kind,
    state,
    stage,
    log: [],
    omitted: 0
  };
}

function addLog(item: OperationJob, log: OperationLogItem) {
  const previous = item.log.at(-1);
  if (
    previous &&
    previous.stage === log.stage &&
    previous.reason === log.reason &&
    previous.batch === log.batch
  ) {
    previous.count += log.count;
    return;
  }
  if (item.log.length === logLimit) item.omitted += item.log.shift()!.count;
  item.log.push(log);
}

function ingestion(job: UploadJob) {
  const state =
    job.status === "processing"
      ? "running"
      : job.status === "completed_with_errors"
        ? "partial"
        : job.status;
  const item = entry(job, "upload", state, "parse");
  item.launchId = job.launchId;
  const progress = jobProgress(job);
  item.processed = progress.processedUnits;
  item.total = progress.totalUnits;
  item.progressUnit = "files";
  for (const file of job.errors) {
    for (const error of file.errors) {
      const reason = reasonFor(error);
      item.reason ??= reason;
      addLog(item, { stage: item.stage, reason, count: 1 });
    }
    if (file.warnings.length)
      addLog(item, { stage: item.stage, reason: "notice", count: file.warnings.length });
  }
  if (item.state === "failed") item.reason ??= "failure";
  if (item.state === "running" && job.lease && Date.parse(job.lease.expiresAt) <= Date.now())
    item.reason = "worker";
  return item;
}

function transfer(session: UploadSession) {
  const expired =
    session.status === "expired" ||
    (session.status === "open" && Date.parse(session.expiresAt) <= Date.now());
  const state =
    expired || session.status === "failed"
      ? "failed"
      : session.status === "aborted"
        ? "canceled"
        : session.status === "completed"
          ? "completed"
          : "running";
  const item = entry(session, "upload", state, "receive");
  item.processed = session.receivedChunks;
  item.total = session.totalChunks;
  item.progressUnit = "chunks";
  item.launchId = session.launchId;
  if (expired) item.reason = "expired";
  else if (state === "canceled") item.reason = "canceled";
  else if (state === "failed") item.reason = "failure";
  return item;
}

function migration(record: RailJobRecord, actor: string) {
  const { job } = record;
  const item = entry(job, "testrail", job.status, job.stage);
  item.mode = job.mode;
  item.omitted = job.omitted;
  item.total = job.stages.length;
  item.processed =
    job.status === "completed" || job.status === "partial"
      ? item.total
      : Math.max(0, job.stages.indexOf(job.stage));
  item.progressUnit = "stages";
  if (job.status === "running" && !job.pauseRequested) item.action = "pause";
  if ((job.status === "paused" || job.status === "failed") && record.actorId === actor)
    item.action = "resume";
  if (job.reason) item.reason = reasonFor(job.reason);
  else if (job.status === "paused") item.reason = "paused";
  for (const log of job.log) {
    const reason = log.kind === "notice" ? "notice" : reasonFor(log.reason);
    if (job.status === "partial" && reason !== "recovered") item.reason ??= reason;
    addLog(item, { stage: log.stage, reason, batch: log.batch, count: 1 });
  }
  return item;
}

function ci(job: AutomationJob) {
  const item = entry(
    job,
    "ci",
    job.status === "succeeded" ? "completed" : job.status,
    "automation"
  );
  if (job.launchId) item.launchId = job.launchId;
  if (job.external?.pipelineUrl) {
    try {
      const url = new URL(job.external.pipelineUrl);
      if (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      )
        item.pipelineUrl = url.href;
    } catch {
      /* No navigable pipeline link. */
    }
  }
  if (item.state === "failed") item.reason = "ci";
  if (item.state === "canceled") item.reason = "canceled";
  return item;
}

export function canRetryNotice(project: Project, delivery: PersistentIntegrationDelivery) {
  return (
    delivery.projectId === project.id &&
    delivery.kind === "notification" &&
    delivery.status === "dead" &&
    !delivery.lease &&
    !delivery.deletedAt &&
    !!project.accessSettings?.notificationIntegrations?.some(
      (item) =>
        item.enabled &&
        item.id === delivery.integrationId &&
        item.events.some((event) => event === delivery.event)
    )
  );
}

function deliveryJob(job: PersistentIntegrationDelivery, project: Project) {
  const state =
    job.status === "delivered"
      ? "completed"
      : job.status === "dead"
        ? "failed"
        : job.status === "processing"
          ? "running"
          : "queued";
  const item = entry(job, "delivery", state, job.kind);
  item.attempts = job.attempts;
  if (job.responseStatus) item.responseStatus = job.responseStatus;
  if (job.status === "retrying") item.nextAttemptAt = job.nextAttemptAt;
  if (job.status === "dead" || job.status === "retrying")
    item.reason =
      job.responseStatus === 401 || job.responseStatus === 403
        ? "access"
        : job.responseStatus === 429
          ? "limit"
          : "delivery";
  if (canRetryNotice(project, job)) {
    item.action = "retry";
    item.revision = job.version;
  }
  const launch = job.payload.launch as { id?: unknown } | undefined;
  if (typeof launch?.id === "string") item.launchId = launch.id;
  return item;
}

export async function jobHistory(
  store: AppStore,
  project: Project,
  actor: string,
  manage: boolean,
  query: JobFilter
): Promise<OperationsPage> {
  const items: OperationJob[] = [];
  let limited = false;
  const include = (kind: OperationKind) => !query.kind || query.kind === kind;
  const take = <T>(values: T[]) => {
    if (values.length > historyLimit) limited = true;
    return values.slice(0, historyLimit);
  };
  const authorized = (launchId: string) => store.launches.get(launchId)?.projectId === project.id;
  if (include("upload")) {
    const recent = await store.repositories.uploadJobs.recentByProject?.(
      project.id,
      historyLimit + 1
    );
    const jobs = recent
      ? recent.jobs.map(toUploadJob).map(ingestion)
      : Array.from(store.uploadJobs.values())
          .filter((job) => authorized(job.launchId))
          .sort(recency)
          .slice(0, historyLimit + 1)
          .map(ingestion);
    const sessions = recent
      ? recent.sessions.map(toUploadSession).map(transfer)
      : Array.from(store.uploadSessions.values())
          .filter((session) => !session.completedJobId && authorized(session.launchId))
          .sort(recency)
          .slice(0, historyLimit + 1)
          .map(transfer);
    items.push(...take([...jobs, ...sessions].sort(recency)));
  }
  if (include("ci")) {
    const page = await store.repositories.automationJobs.listByProject(project.id, {
      limit: historyLimit + 1
    });
    items.push(...take(page.items).map(ci));
  }
  if (manage && include("testrail")) {
    const jobs = await store.repositories.railMigration.listJobs(project.id, historyLimit + 1);
    items.push(...take(jobs).map((record) => migration(record, actor)));
  }
  if (manage && include("delivery")) {
    const page = await store.repositories.integrationDeliveries.listByProject(project.id, {
      limit: historyLimit + 1
    });
    items.push(...take(page.items).map((job) => deliveryJob(job, project)));
  }
  const offset = query.offset ?? 0,
    limit = query.limit ?? 25;
  const filtered = items.filter((item) => !query.state || item.state === query.state).sort(recency);
  const page = filtered.slice(offset, offset + limit);
  for (const job of page)
    if (job.kind !== "upload" && job.launchId && !authorized(job.launchId)) delete job.launchId;
  return { items: page, total: filtered.length, offset, limit, limited, historyLimit };
}
