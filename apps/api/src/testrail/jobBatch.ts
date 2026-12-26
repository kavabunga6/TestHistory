import type { RailJobRecord } from "@testhistory/domain";
import type {
  TestRailConnection,
  TestRailExtrasReport,
  TestRailImportStage,
  TestRailJob,
  TestRailJobIssue,
  TestRailProjectBatch
} from "@testhistory/contracts";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore } from "../store.js";
import { RailError, TestRailReader } from "./client.js";
import { advance, batchFor, Projection, type Position } from "./importProject.js";
import { importExtras } from "./importExtras.js";

type Batch = TestRailProjectBatch | { stage: "extras"; report: TestRailExtrasReport };
type Context = {
  store: AppStore;
  log: WarningLogger;
  connection: TestRailConnection;
  signal: AbortSignal;
  projection?: Projection;
};

function appendIssue(job: TestRailJob, issue: TestRailJobIssue) {
  if (job.log.length < 2000) job.log.push(issue);
  else job.omitted++;
}

export function appendEvent(job: TestRailJob, reason: string) {
  appendIssue(job, { batch: job.batches + 1, stage: job.stage, reason, kind: "event" });
}

// Only accumulate numbers from the existing typed reports. Page cursors and
// partial flags describe control flow and must never be treated as counters.
function summarize(job: TestRailJob, { stage, report }: Batch) {
  const prior = job.reports[stage];
  const cumulative = { ...report, issues: [] } as Record<string, unknown>;
  delete cumulative.nextCursor;
  // Each batch issue is either a failure or a notice, even beyond the page cap.
  // Older stage totals cannot be reconstructed once the job log has filled up.
  if (!prior || prior.noticeCount !== undefined)
    cumulative.noticeCount = report.issues.length + (report.omitted ?? 0) - report.failed;
  if (prior) {
    if (prior.status === "partial") cumulative.status = "partial";
    for (const [key, value] of Object.entries(prior)) {
      if (key === "nextOffset" || key === "issues" || key === "nextCursor") continue;
      if (typeof value === "number") cumulative[key] = value + Number(cumulative[key] ?? 0);
      else if (value && typeof value === "object" && "created" in value) {
        const counts = cumulative[key] as typeof value;
        cumulative[key] = {
          created: value.created + counts.created,
          updated: value.updated + counts.updated,
          unchanged: value.unchanged + counts.unchanged
        };
      }
    }
  }
  job.reports = { ...job.reports, [stage]: cumulative };
  job.omitted += report.omitted ?? 0;
  for (const item of report.issues)
    appendIssue(job, { ...item, stage, batch: job.batches, kind: item.kind ?? "notice" });
}

function pageReader(ctx: Context) {
  return new TestRailReader(
    ctx.connection,
    AbortSignal.any([ctx.signal, AbortSignal.timeout(180000)])
  );
}

function originalOptions(job: TestRailJob) {
  const stages = job.stages.filter((s): s is TestRailImportStage => s !== "extras");
  // Run projection also supplies native targets for extra metadata.
  if (job.stages.includes("extras") && !stages.includes("details")) stages.push("details");
  return { mode: job.mode, sourceProjectId: job.sourceProjectId, stages };
}

// Preview overlays are deliberately transient. After a restart rebuild only
// the prerequisite reads up to the durable cursor, without re-counting them.
export async function restorePreview(
  ctx: Context,
  record: RailJobRecord,
  renew: () => Promise<void>
) {
  const { job, position, actorId } = record;
  if (job.mode !== "preview") return;
  const needsCases =
    job.stages.includes("cases") &&
    job.stages.some((s) => s === "authoring" || s === "runs" || s === "extras");
  const needsRuns =
    job.stages.includes("runs") && job.stages.some((s) => s === "details" || s === "extras");
  if (!needsCases && !needsRuns) return;
  ctx.projection = new Projection();
  for (const stage of ["cases", "runs"] as const) {
    if (
      !(stage === "cases" ? needsCases : needsRuns) ||
      job.stages.indexOf(stage) > job.stages.indexOf(position.stage)
    )
      continue;
    const target = stage === position.stage ? position.offset : undefined;
    let current: Position = { stage, offset: 0 };
    while (current.offset !== target) {
      const reader = pageReader(ctx);
      const batch = await batchFor(
        ctx.store,
        job.projectId,
        reader,
        originalOptions(job),
        actorId,
        ctx.log,
        { position: current, projection: ctx.projection }
      );
      if (reader.signal.aborted) throw new RailError("deadline");
      const next = advance(batch, [stage]);
      await renew();
      if (!next && target === undefined) break;
      if (!next || next.offset <= current.offset || (target !== undefined && next.offset > target))
        throw new RailError("source_changed");
      current = next;
    }
  }
}

export async function nextBatch(ctx: Context, record: RailJobRecord): Promise<RailJobRecord> {
  const { position, actorId } = record;
  const job = { ...record.job, log: [...record.job.log] };
  const reader = pageReader(ctx);
  let next: RailJobRecord["position"] | undefined;
  let batch: Batch;
  if (position.stage === "extras") {
    const { report, cursor } = await importExtras(
      ctx.projection?.data.view(ctx.store) ?? ctx.store,
      job.projectId,
      reader,
      job.sourceProjectId,
      job.mode,
      position.offset,
      position.extras
    );
    batch = { stage: "extras", report };
    if (cursor) next = { stage: "extras", offset: report.nextOffset!, extras: cursor };
  } else {
    batch = await batchFor(
      ctx.store,
      job.projectId,
      reader,
      originalOptions(job),
      actorId,
      ctx.log,
      { position: position as Position, ...(ctx.projection ? { projection: ctx.projection } : {}) }
    );
    next = advance(batch, [position.stage]);
  }
  if (reader.signal.aborted) throw new RailError("deadline");
  if (next && !(next.offset > position.offset)) throw new RailError("pagination");
  if (!next) {
    const stage = job.stages[job.stages.indexOf(job.stage) + 1];
    if (stage) next = { stage, offset: 0 };
  }
  job.batches++;
  summarize(job, batch);
  if (next) job.stage = next.stage;
  else
    job.status = Object.values(job.reports).some(
      (r) => r.status === "partial" || r.failed || r.skipped || r.conflicts
    )
      ? "partial"
      : "completed";
  return { ...record, job, position: next ?? { stage: job.stage, offset: 0 } };
}
