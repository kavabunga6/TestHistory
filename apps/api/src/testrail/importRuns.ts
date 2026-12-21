import { isDeepStrictEqual } from "node:util";
import type { TestRailRunImportReport as Report } from "@testhistory/contracts";
import type { TestPlan } from "@testhistory/domain";
import { maxRunCases } from "../routes/testPlanningSchemas.js";
import type { AppStore } from "../store.js";
import {
  numeric,
  object,
  railBase,
  railSourceId,
  RailError,
  type Row,
  type TestRailReader
} from "./client.js";
import { checkSource } from "./importBatch.js";
import { recordIssue, recordSkip } from "./importIssues.js";
import { railClosed, railName, railText, railTime, readRun } from "./readRun.js";
import { saveRailGroup, type RunGroup } from "./saveRuns.js";

type Cursor = NonNullable<Report["nextCursor"]>;
type Issue = Report["issues"][number];
type Unit = { row: Row; plan: boolean };
export type RunImportOptions = {
  mode: Report["mode"];
  sourceProjectId: number;
  offset?: number;
  limit?: number;
  cursor?: Cursor;
};

const phases = ["plans", "runs", "active"] as const;

// The continuation contains only a phase and numeric page coordinates. No URL,
// credentials, project or entity IDs from it are used as request destinations.
async function readWindow(reader: TestRailReader, options: RunImportOptions, report: Report) {
  const { sourceProjectId, limit = 5, offset = 0, cursor } = options;
  if (cursor && (!offset || cursor.pageOffset + cursor.skip > offset))
    throw new RailError("pagination");
  const units: Unit[] = [];
  let seenActive = cursor?.seenActive ?? false;
  let index = cursor ? offset - cursor.skip : 0;
  let bytes = 0;
  for (const phase of phases.slice(cursor ? phases.indexOf(cursor.phase) : 0)) {
    // Some Server versions return both states by default. Some return only
    // completed standalone runs, so also check active runs when necessary.
    if (phase === "active" && seenActive) break;
    const plan = phase === "plans";
    const key = plan ? "plans" : "runs";
    const path =
      "get_" + key + "/" + sourceProjectId + (phase === "active" ? "&is_completed=0" : "");
    let pageOffset = 0,
      skip = 0;
    const resume = cursor?.phase === phase;
    try {
      for await (const row of reader.list(path, key, resume ? cursor.pageOffset : 0, (value) => {
        pageOffset = value;
        skip = 0;
      })) {
        const position = { phase, pageOffset, skip: skip++, seenActive };
        const beforeWindow = index++ < offset;
        if (!plan && row.plan_id != null) continue; // get_plan owns these runs
        if (phase === "active" && railClosed(row.is_completed)) continue;
        if (phase === "runs" && !railClosed(row.is_completed)) seenActive = true;
        if (beforeWindow) continue;
        bytes += Buffer.byteLength(JSON.stringify(row));
        if (units.length >= limit || (units.length && bytes > 16 * 1024 * 1024)) {
          report.nextCursor = position;
          report.nextOffset = index - 1;
          return units;
        }
        units.push({ row, plan });
      }
    } catch (error) {
      if (
        phase === "active" &&
        error instanceof RailError &&
        ["http-400", "http-404"].includes(error.reason)
      ) {
        recordIssue(report, { reason: "active_filter" });
        break;
      }
      throw error;
    }
  }
  return units;
}

async function statuses(reader: TestRailReader) {
  const labels = new Map<number, string>();
  try {
    for await (const row of reader.list("get_statuses", "statuses")) {
      const id = numeric(row.id);
      if (labels.size > 1000) throw new RailError("import_limit");
      if (row.label != null || row.name != null)
        labels.set(id, railName(reader, row.label ?? row.name, "invalid_result"));
    }
  } catch (error) {
    if (!(error instanceof RailError) || !["http-403", "http-404"].includes(error.reason))
      throw error;
  }
  return labels;
}

function readPlan(
  reader: TestRailReader,
  row: Row,
  projectId: string,
  sourceProjectId: number,
  sourceId: string
): TestPlan {
  const planId = numeric(row.id);
  const createdAt = railTime(row.created_on, "invalid_plan");
  const completedAt =
    row.completed_on == null ? undefined : railTime(row.completed_on, "invalid_plan");
  return {
    id: sourceId + "-P" + planId,
    projectId,
    name: railName(reader, row.name, "invalid_plan"),
    ...(row.description != null
      ? { description: railText(reader, row.description, 4000, "invalid_plan") }
      : {}),
    createdBy: row.created_by == null ? "TestRail" : "TestRail #" + numeric(row.created_by),
    createdAt,
    updatedAt: completedAt ?? createdAt,
    version: 1,
    status: railClosed(row.is_completed, "invalid_plan") ? "archived" : "active",
    selector: { testCaseIds: [] },
    testRail: {
      sourceProjectId,
      planId,
      importedVersion: 1,
      runIds: [],
      ...(completedAt ? { completedAt } : {}),
      ...(row.milestone_id == null ? {} : { milestoneId: numeric(row.milestone_id) })
    }
  };
}

function rowsOfPlan(reader: TestRailReader, plan: Row, projectId: number) {
  if (!Array.isArray(plan.entries)) throw new RailError("invalid_plan");
  const runs = new Map<number, { row: Row; entryId?: string }>();
  for (const raw of plan.entries) {
    const entry = object(raw);
    checkSource(entry, projectId);
    if (entry.plan_id !== undefined && entry.plan_id !== plan.id)
      throw new RailError("project_mismatch");
    if (!Array.isArray(entry.runs)) throw new RailError("invalid_plan");
    const entryId = entry.id == null ? undefined : railText(reader, entry.id, 128, "invalid_plan");
    for (const input of entry.runs) {
      const row = object(input);
      const id = numeric(row.id);
      const suite = entry.suite_id == null ? undefined : numeric(entry.suite_id);
      checkSource(row, projectId, suite);
      if (
        (row.plan_id !== undefined && row.plan_id !== plan.id) ||
        (entryId !== undefined && row.entry_id !== undefined && row.entry_id !== entryId) ||
        (suite !== undefined && row.suite_id === null)
      )
        throw new RailError("project_mismatch");
      const linked = { ...row, ...(suite !== undefined ? { suite_id: suite } : {}) };
      const known = runs.get(id);
      if (known) {
        if (known.entryId !== entryId || !isDeepStrictEqual(known.row, linked))
          throw new RailError("invalid_plan");
        continue;
      }
      runs.set(id, { row: linked, ...(entryId ? { entryId } : {}) });
    }
  }
  return [...runs.values()].sort((a, b) => numeric(a.row.id) - numeric(b.row.id));
}

function reportRun(
  report: Report,
  data: Awaited<ReturnType<typeof readRun>>,
  issue: Partial<Issue>
) {
  report.missingCases += data.missing.length;
  for (const caseId of data.missing)
    recordIssue(report, { ...issue, caseId, reason: "missing_case" });
  if (!data.run.cases.length)
    recordIssue(report, { ...issue, reason: "no_linked_cases" }, "skipped");
  if (
    data.run.context?.testRail?.tests.some((t) => (t.statusId ?? 0) > 5) ||
    data.results.some((r) => (r.testRail?.statusId ?? 0) > 5)
  )
    recordIssue(report, { ...issue, reason: "custom_status" });
}

export async function importRuns(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  options: RunImportOptions,
  actorId: string,
  accept?: (group: RunGroup) => void
): Promise<Report> {
  const { sourceProjectId, mode } = options;
  const sourceId = railSourceId(projectId, railBase(reader.connection), sourceProjectId);
  const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
  const report: Report = {
    mode,
    status: "complete",
    processed: 0,
    plans: counts(),
    runs: counts(),
    results: counts(),
    missingCases: 0,
    conflicts: 0,
    failed: 0,
    skipped: 0,
    issues: []
  };
  await reader.single("get_project", sourceProjectId);
  const units = await readWindow(reader, options, report);
  const labels = units.length ? await statuses(reader) : new Map<number, string>();
  const seen = new Set<string>();
  for (const unit of units) {
    if (reader.signal.aborted) throw new RailError("deadline");
    const issue: Partial<Issue> = {};
    let projected: RunGroup | undefined;
    report.processed++;
    try {
      const id = numeric(unit.row.id);
      const key = (unit.plan ? "P" : "R") + id;
      if (unit.plan) issue.planId = id;
      else issue.runId = id;
      checkSource(unit.row, sourceProjectId);
      if (seen.has(key)) {
        recordSkip(report, { ...issue, reason: "duplicate" });
        continue;
      }
      seen.add(key);
      const group: RunGroup = { runs: [], labels };
      let rows: { row: Row; entryId?: string }[] = [unit];
      if (unit.plan) {
        const plan = await reader.single("get_plan", id);
        checkSource(plan, sourceProjectId);
        group.plan = readPlan(reader, plan, projectId, sourceProjectId, sourceId);
        rows = rowsOfPlan(reader, plan, sourceProjectId);
      }
      const linked = new Set<string>();
      let bytes = 0;
      for (const { row, entryId } of rows) {
        issue.runId = numeric(row.id);
        if (row.plan_id != null && row.plan_id !== issue.planId)
          throw new RailError("project_mismatch");
        if (unit.plan) seen.add("R" + issue.runId);
        let run = row;
        if (row.created_on == null || row.name == null) {
          const details = await reader.single("get_run", issue.runId);
          for (const key of ["project_id", "suite_id", "plan_id", "entry_id"]) {
            if (row[key] !== undefined && details[key] !== undefined && details[key] !== row[key])
              throw new RailError("project_mismatch");
          }
          run = { ...row, ...details };
        }
        const data = await readRun(reader, run, {
          projectId,
          sourceId,
          sourceProjectId,
          cases: store.testCases,
          statuses: labels,
          ...(unit.plan ? { planId: id } : {}),
          ...(entryId ? { entryId } : {})
        });
        reportRun(report, data, issue);
        if (!data.run.cases.length) continue;
        bytes += Buffer.byteLength(JSON.stringify(data));
        if (bytes > 64 * 1024 * 1024) throw new RailError("import_limit");
        for (const item of data.run.cases) linked.add(item.id);
        group.plan?.testRail?.runIds?.push(issue.runId);
        group.runs.push(data);
      }
      if (unit.plan) delete issue.runId;
      if (!group.runs.length) {
        if (unit.plan) recordIssue(report, { ...issue, reason: "no_linked_cases" }, "skipped");
        continue;
      }
      if (linked.size > maxRunCases) throw new RailError("import_limit");
      if (group.plan) group.plan.selector.testCaseIds = [...linked];
      const result = await saveRailGroup(store, group, mode, actorId, reader.signal);
      if ("reason" in result) {
        recordIssue(report, { ...issue, ...result }, "conflicts");
      } else {
        if (
          mode === "preview" &&
          (result.plans.created ||
            result.plans.updated ||
            result.runs.created ||
            result.runs.updated)
        )
          projected = group;
        for (const kind of ["plans", "runs", "results"] as const)
          for (const count of ["created", "updated", "unchanged"] as const)
            report[kind][count] += result[kind][count];
      }
    } catch (error) {
      const reason = error instanceof RailError ? error.reason : "save_failed";
      if (["deadline", "http-429", "http-401", "request-limit"].includes(reason)) throw error;
      recordIssue(report, { ...issue, reason }, "failed");
    }
    // The full-project preview must stop if it cannot retain its dependencies.
    // Do not turn a projection budget error into a skippable row error.
    if (projected) accept?.(projected);
  }
  return report;
}
