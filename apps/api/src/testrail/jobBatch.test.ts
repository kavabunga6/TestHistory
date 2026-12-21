import { afterEach, expect, it, vi } from "vitest";
import type { FastifyBaseLogger } from "fastify";
import type {
  TestRailExtrasReport,
  TestRailJob,
  TestRailJobStage,
  TestRailProjectBatch
} from "@testhistory/contracts";
import type { RailJobRecord } from "@testhistory/domain";
import { createAppStore } from "../store.js";
import * as project from "./importProject.js";
import * as extras from "./importExtras.js";
import { appendEvent, nextBatch } from "./jobBatch.js";
import { recordIssue } from "./importIssues.js";

type Batch = TestRailProjectBatch | { stage: "extras"; report: TestRailExtrasReport };
const stages = [...project.projectStages, "extras"] as const;
const ctx = {
  store: createAppStore(),
  log: {} as FastifyBaseLogger,
  connection: {
    deployment: "cloud" as const,
    baseUrl: "https://batch.testrail.io",
    email: "reader@example.test",
    apiKey: "synthetic-batch-reader"
  }
};

function initial(selected: TestRailJobStage[], mode: TestRailJob["mode"]): RailJobRecord {
  const stage = selected[0]!;
  const time = new Date(0).toISOString();
  return {
    version: 1,
    actorId: "owner",
    sourceId: "tr-batch",
    position: { stage, offset: 0 },
    job: {
      id: "job",
      projectId: "target",
      sourceProjectId: 3,
      deployment: "cloud",
      mode,
      stage,
      stages: selected,
      status: "running",
      createdAt: time,
      updatedAt: time,
      batches: 0,
      reports: {},
      log: [],
      omitted: 0
    }
  };
}

// Linear counters let us check entire reports from total batch sizes
// without reproducing the worker's aggregation or cursor logic.
function batch(stage: TestRailJobStage, mode: TestRailJob["mode"], n: number, skipped = 0): Batch {
  const common = {
    mode,
    status: skipped ? ("partial" as const) : ("complete" as const),
    processed: 6 * n + 3 * skipped,
    skipped,
    conflicts: skipped,
    failed: skipped,
    issues: skipped
      ? [
          { reason: "duplicate" },
          { reason: "local_changes" },
          { reason: "save_failed", kind: "error" as const }
        ]
      : []
  };
  const counts = (k: number) => ({ created: n * k, updated: n * (k + 1), unchanged: n * (k + 2) });
  switch (stage) {
    case "cases":
      return { stage, report: { ...common, ...counts(1), files: 2 * n, folders: n } };
    case "authoring":
      return {
        stage,
        report: {
          ...common,
          fields: counts(1),
          templates: counts(2),
          sharedSteps: counts(3),
          cases: { created: 0, updated: n * 2, unchanged: n * 4 },
          missingCases: skipped
        }
      };
    case "runs":
      return {
        stage,
        report: {
          ...common,
          plans: counts(1),
          runs: counts(2),
          results: counts(3),
          missingCases: skipped
        }
      };
    case "details":
      return {
        stage,
        report: {
          ...common,
          users: counts(1),
          milestones: counts(2),
          files: counts(3),
          linkedPlans: n,
          linkedRuns: 2 * n,
          unlinked: skipped
        }
      };
    case "extras":
      return {
        stage,
        report: {
          ...extras.extrasReport(mode),
          ...common,
          changes: counts(1),
          runMetadata: counts(2),
          files: counts(3)
        }
      };
  }
}

function source() {
  const read = vi.spyOn(project, "batchFor");
  const archive = vi.spyOn(extras, "importExtras");
  return (page: Batch, nextOffset?: number) => {
    if (nextOffset !== undefined) page.report.nextOffset = nextOffset;
    if (page.stage === "extras") {
      const cursor =
        nextOffset === undefined ? undefined : { phase: "runs" as const, index: nextOffset };
      archive.mockResolvedValueOnce({ report: page.report, cursor });
      return cursor ? { extras: cursor } : {};
    }
    if (nextOffset !== undefined && page.stage !== "details") {
      page.report.nextCursor =
        page.stage === "runs"
          ? { phase: "plans", seenActive: false, pageOffset: 0, skip: nextOffset }
          : { suiteId: 3, pageOffset: 0, skip: nextOffset };
    }
    read.mockResolvedValueOnce(page);
    return "nextCursor" in page.report ? { cursor: page.report.nextCursor } : {};
  };
}
afterEach(() => {
  vi.restoreAllMocks();
});

it("keeps independent cumulative reports and private cursors after every selected batch", async () => {
  const enqueue = source();
  for (const mode of ["preview", "apply"] as const) {
    for (let mask = 1; mask < 1 << stages.length; mask++) {
      const selected = stages.filter((_, i) => mask & (1 << i));
      let record = initial(selected, mode);
      const reports: TestRailJob["reports"] = {};
      const log: TestRailJob["log"] = [];
      let batches = 0;
      for (const [index, stage] of selected.entries()) {
        const pages = 1 + ((mask + index) % 4);
        let total = 0;
        let skipped = 0;
        for (let i = 0; i < pages; i++) {
          const n = (mask + i + index) % 7;
          const issue = (mask + index + i) % 3 === 0;
          const more = i + 1 < pages;
          const page = batch(stage, mode, n, Number(issue));
          const offset = record.position.offset + Math.max(1, page.report.processed);
          const cursor = enqueue(page, more ? offset : undefined);
          const before = structuredClone(record);
          const next = await nextBatch({ ...ctx, signal: new AbortController().signal }, record);
          expect(record).toEqual(before);
          record = next;
          total += n;
          batches++;
          if (issue) {
            skipped++;
            log.push(
              { stage, batch: batches, reason: "duplicate", kind: "notice" },
              { stage, batch: batches, reason: "local_changes", kind: "notice" },
              { stage, batch: batches, reason: "save_failed", kind: "error" }
            );
          }
          Object.assign(reports, {
            [stage]: {
              ...batch(stage, mode, total, skipped).report,
              issues: [],
              noticeCount: 2 * skipped,
              ...(more ? { nextOffset: offset } : {})
            }
          });
          const following = more ? stage : selected[index + 1];
          expect(record.position).toEqual({
            stage: following ?? stage,
            offset: more ? offset : 0,
            ...cursor
          });
          expect(record.job.stage).toBe(record.position.stage);
          expect(record.job.status).toBe(
            following ? "running" : log.length ? "partial" : "completed"
          );
          expect(record.job.batches).toBe(batches);
          expect(record.job.log).toEqual(log);
          expect(record.job.reports).toEqual(reports);
        }
      }
    }
  }
});

it("rejects cancelled and stale pages at every stage without changing the last checkpoint", async () => {
  const enqueue = source();
  for (const stage of stages) {
    const first = initial([stage], "apply");
    enqueue(batch(stage, "apply", 3), 3);
    const saved = await nextBatch({ ...ctx, signal: new AbortController().signal }, first);
    const checkpoint = structuredClone(saved);
    for (const offset of [0, 2, 3, 4]) {
      const controller = new AbortController();
      enqueue(batch(stage, "apply", 1, 1), offset);
      const pending = nextBatch({ ...ctx, signal: controller.signal }, saved);
      if (offset > 3) controller.abort();
      await expect(pending).rejects.toMatchObject({
        reason: offset > 3 ? "deadline" : "pagination"
      });
      expect(saved).toEqual(checkpoint);
    }
    enqueue(batch(stage, "apply", 1));
    const { job } = await nextBatch({ ...ctx, signal: new AbortController().signal }, saved);
    expect(job.status).toBe("completed");
    expect(job.batches).toBe(2);
    expect(job.reports[stage]?.processed).toBe(24);
    expect(job.log).toEqual([]);
  }
});

it("preserves old entries and classifies identical reasons by outcome across page limits", async () => {
  const enqueue = source();
  for (const size of [0, 1, 99, 100, 101, 105]) {
    const record = initial(["authoring"], "preview");
    const legacy = { stage: "authoring" as const, batch: 1, reason: "paused" };
    record.job.log.push(legacy);
    appendEvent(record.job, "http-403");
    const page = batch("authoring", "preview", 0);
    if (page.stage !== "authoring") throw new Error("Unexpected stage");
    const expected: TestRailJob["log"] = [
      { stage: "authoring", batch: 1, reason: "paused" },
      { stage: "authoring", batch: 1, reason: "http-403", kind: "event" }
    ];
    let failed = 0;
    for (let i = 1; i <= size; i++) {
      const issue = { reason: "http-403" };
      if (i % 2) {
        recordIssue(page.report, { ...issue, sharedStepId: i }, "failed");
        failed++;
        if (i <= 100)
          expected.push({ ...issue, stage: "authoring", batch: 1, sharedStepId: i, kind: "error" });
      } else {
        recordIssue(page.report, issue);
        if (i <= 100) expected.push({ ...issue, stage: "authoring", batch: 1, kind: "notice" });
      }
      expect(page.report.failed).toBe(failed);
      expect(page.report.issues.length).toBe(Math.min(i, 100));
    }
    enqueue(page);
    const { job } = await nextBatch({ ...ctx, signal: new AbortController().signal }, record);
    expect(job.log).toEqual(expected);
    expect(job.omitted).toBe(Math.max(0, size - 100));
    expect(job.reports.authoring?.failed).toBe(failed);
    expect(job.reports.authoring?.noticeCount).toBe(Math.floor(size / 2));
  }
});

it("keeps a legacy stage total unknown across resumes and starts counting the next stage", async () => {
  const enqueue = source();
  for (const mode of ["preview", "apply"] as const) {
    let record = initial(["cases", "runs"], mode);
    enqueue(batch("cases", mode, 1, 1), 1);
    record = await nextBatch({ ...ctx, signal: new AbortController().signal }, record);
    delete record.job.reports.cases!.noticeCount;
    for (const offset of [2, undefined]) {
      appendEvent(record.job, "recovered");
      enqueue(batch("cases", mode, 1, 1), offset);
      record = await nextBatch({ ...ctx, signal: new AbortController().signal }, record);
      expect(record.job.reports.cases).not.toHaveProperty("noticeCount");
    }
    enqueue(batch("runs", mode, 1, 1));
    const { job } = await nextBatch({ ...ctx, signal: new AbortController().signal }, record);
    expect(job.reports.runs?.noticeCount).toBe(2);
    expect(job.reports.cases?.skipped).toBe(3);
  }
});

it("counts page omissions and journal overflow once, including at the 2,000-entry boundary", async () => {
  const enqueue = source();
  let record = initial(["extras"], "apply");
  let seen = 0;
  let omitted = 0;
  for (const size of [...Array<number>(19).fill(100), 99, 1, 1, 100]) {
    const dropped = size === 100 ? 3 : 0;
    const report = extras.extrasReport("apply");
    report.status = "partial";
    report.processed = report.conflicts = size + dropped;
    if (dropped) report.omitted = dropped;
    report.issues = Array.from({ length: size }, (_, i) => ({
      caseId: seen + i + 1,
      reason: "duplicate"
    }));
    seen += size;
    omitted += dropped;
    enqueue({ stage: "extras", report }, seen + omitted);
    record = await nextBatch({ ...ctx, signal: new AbortController().signal }, record);
    expect(record.job.log).toHaveLength(Math.min(2000, seen));
    expect(record.job.log.at(-1)?.caseId).toBe(Math.min(2000, seen));
    expect(record.job.omitted).toBe(omitted + Math.max(0, seen - 2000));
    expect(record.job.reports.extras?.omitted).toBe(omitted);
    expect(record.job.reports.extras?.noticeCount).toBe(seen + omitted);
  }
});
