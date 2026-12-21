import { isDeepStrictEqual } from "node:util";
import type { TestRailResultSource } from "@testhistory/contracts";
import type { ManualResult, RunContext, TestRun, TestRunCase } from "@testhistory/domain";
import { automationIds } from "../routes/testCaseAutomations.js";
import { maxRunCases } from "../routes/testPlanningSchemas.js";
import type { TestCaseRecord } from "../store.js";
import { numeric, object, RailError, type Row, type TestRailReader } from "./client.js";
import { checkSource } from "./importBatch.js";

type Reason =
  "invalid_plan" | "invalid_run" | "invalid_result" | "invalid_user" | "invalid_milestone";
type Scope = {
  projectId: string;
  sourceProjectId: number;
  sourceId: string;
  planId?: number;
  entryId?: string;
  cases: ReadonlyMap<string, TestCaseRecord>;
  statuses: ReadonlyMap<number, string>;
};
type SourceRun = NonNullable<RunContext["testRail"]>;
type SourceTest = SourceRun["tests"][number];
type HistoryEntry = ManualResult & { testRail: TestRailResultSource };
type LinkedTest = { source: SourceTest; item: TestRunCase };

export function railText(
  reader: TestRailReader,
  value: unknown,
  limit: number,
  reason: Reason = "invalid_run"
) {
  if (
    typeof value !== "string" ||
    value.length > limit ||
    /\0|\p{Cs}/u.test(value) ||
    reader.containsSecret(value)
  )
    throw new RailError(reason);
  return value;
}

export function railName(reader: TestRailReader, value: unknown, reason: Reason = "invalid_run") {
  const name = railText(reader, value, 200, reason).trim();
  if (!name) throw new RailError(reason);
  return name;
}

export function railTime(value: unknown, reason: Reason = "invalid_run") {
  // The API returns Unix seconds. Keep the date in the four-digit ISO year range.
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 253402300799
  )
    throw new RailError(reason);
  return new Date(value * 1000).toISOString();
}

export function railClosed(value: unknown, reason: Reason = "invalid_run") {
  if (value === true || value === 1) return true;
  if (value == null || value === false || value === 0) return false;
  throw new RailError(reason);
}

function sourceRun(reader: TestRailReader, row: Row, scope: Scope): SourceRun {
  checkSource(row, scope.sourceProjectId);
  if (
    (row.plan_id !== undefined && row.plan_id !== (scope.planId ?? null)) ||
    (row.entry_id !== undefined && scope.entryId !== undefined && row.entry_id !== scope.entryId)
  )
    throw new RailError("project_mismatch");
  const source: SourceRun = {
    runId: numeric(row.id),
    sourceProjectId: scope.sourceProjectId,
    tests: []
  };
  if (scope.planId !== undefined) source.planId = scope.planId;
  const entry = scope.entryId ?? row.entry_id;
  if (entry != null) {
    if (scope.planId === undefined) throw new RailError("invalid_run");
    source.entryId = railText(reader, entry, 128);
  }
  if (row.created_by != null) source.createdBy = numeric(row.created_by);
  if (row.completed_on != null) source.completedAt = railTime(row.completed_on);
  if (row.description != null) source.description = railText(reader, row.description, 50000);
  if (row.config != null) source.config = railText(reader, row.config, 10000);
  if (row.config_ids != null) {
    if (!Array.isArray(row.config_ids) || row.config_ids.length > 10000)
      throw new RailError("invalid_run");
    source.configIds = row.config_ids.map(numeric);
  }
  if (row.suite_id != null) source.suiteId = numeric(row.suite_id);
  if (row.milestone_id != null) source.milestoneId = numeric(row.milestone_id);
  return source;
}

// System IDs do not depend on the language or the customized display labels.
// TestHistory preserves the original label and number for custom statuses.
const system = [undefined, "passed", "blocked", "untested", "retest", "failed"] as const;
function status(reader: TestRailReader, scope: Scope, value: unknown) {
  if (value == null) return {};
  const statusId = numeric(value);
  const label = scope.statuses.get(statusId) ?? system[statusId];
  return { statusId, ...(label ? { status: railText(reader, label, 200, "invalid_result") } : {}) };
}

function linkedTest(
  reader: TestRailReader,
  row: Row,
  scope: Scope,
  testId: number,
  caseId: number
): LinkedTest | undefined {
  const id = scope.sourceId + "-C" + caseId;
  const record = scope.cases.get(id);
  if (
    !record?.manual ||
    record.id !== id ||
    record.projectId !== scope.projectId ||
    record.testRailImport?.sourceProjectId !== scope.sourceProjectId ||
    record.testRailImport.caseId !== caseId
  )
    return;
  const name = row.title == null ? record.name : railText(reader, row.title, 500).trim();
  if (!name) throw new RailError("invalid_run");
  const links = automationIds(record);
  const item: TestRunCase = {
    id,
    name,
    result: "untested",
    ...(links[0] ? { automationId: links[0] } : {}),
    ...(links.length > 1 ? { automationIds: [...links] } : {})
  };
  const source: SourceTest = { testId, caseId, ...status(reader, scope, row.status_id) };
  if (row.assignedto_id != null) source.assignedTo = numeric(row.assignedto_id);
  return { source, item };
}

function resultSteps(reader: TestRailReader, row: Row) {
  const read = (value: unknown) => {
    if (value == null) return [];
    if (!Array.isArray(value) || value.length > 500) throw new RailError("invalid_result");
    return value.map((entry) => {
      const step = object(entry);
      const result: NonNullable<TestRailResultSource["steps"]>[number] = {};
      for (const key of ["content", "expected", "actual", "refs"] as const) {
        if (step[key] != null) result[key] = railText(reader, step[key], 50000, "invalid_result");
      }
      if (step.additional_info != null)
        result.additionalInfo = railText(reader, step.additional_info, 50000, "invalid_result");
      if (step.status_id != null) result.statusId = numeric(step.status_id);
      return result;
    });
  };
  const legacy = read(row.custom_step_results);
  const modern = read(row.custom_result_step_results);
  if (legacy.length && modern.length && !isDeepStrictEqual(legacy, modern))
    throw new RailError("invalid_result");
  return legacy.length ? legacy : modern;
}

function historyEntry(
  reader: TestRailReader,
  row: Row,
  scope: Scope,
  runId: string,
  test: LinkedTest,
  resultId: number
): HistoryEntry {
  const source: TestRailResultSource = {
    resultId,
    testId: test.source.testId,
    ...status(reader, scope, row.status_id)
  };
  for (const key of ["version", "elapsed", "defects"] as const)
    if (row[key] != null) source[key] = railText(reader, row[key], 50000, "invalid_result");
  if (row.assignedto_id != null) source.assignedTo = numeric(row.assignedto_id);
  const steps = resultSteps(reader, row);
  if (steps.length) source.steps = steps;
  const item: HistoryEntry = {
    id: runId + "-A" + resultId,
    caseId: test.item.id,
    kind: source.statusId === undefined ? "comment" : "result",
    result: source.statusId === undefined ? "untested" : (system[source.statusId] ?? "skipped"),
    testRail: source
  };
  if (row.created_on != null) item.createdAt = railTime(row.created_on, "invalid_result");
  if (row.created_by != null) item.actorId = "TestRail #" + numeric(row.created_by);
  if (row.comment != null) item.comment = railText(reader, row.comment, 50000, "invalid_result");
  return item;
}

// A comment inherits the verdict at the time of the comment, not the current
// test status. Replay from oldest to newest, using IDs to order same-second events.
function replay(history: HistoryEntry[], tests: Map<number, LinkedTest>) {
  history.sort((a, b) => {
    const before = a.createdAt ?? "",
      after = b.createdAt ?? "";
    return before === after ? a.testRail.resultId - b.testRail.resultId : before < after ? -1 : 1;
  });
  for (const event of history) {
    const { item } = tests.get(event.testRail.testId)!;
    if (event.kind === "comment") event.result = item.result;
    else item.result = event.result;
    if (event.comment !== undefined) {
      if (event.comment) item.comment = event.comment;
      else delete item.comment;
    }
  }
  for (const { item, source } of tests.values()) {
    if (source.statusId !== undefined) item.result = system[source.statusId] ?? "skipped";
  }
}

export async function readRun(
  reader: TestRailReader,
  row: Row,
  scope: Scope
): Promise<{
  run: TestRun;
  results: ManualResult[];
  missing: number[];
  catalogNames: Set<string>;
}> {
  const source = sourceRun(reader, row, scope);
  const run: TestRun = {
    id: scope.sourceId + "-R" + source.runId,
    projectId: scope.projectId,
    name: railName(reader, row.name),
    createdAt: railTime(row.created_on),
    status: railClosed(row.is_completed) ? "closed" : "open",
    ...(scope.planId === undefined ? {} : { testPlanId: scope.sourceId + "-P" + scope.planId }),
    cases: [],
    context: { testRail: source }
  };
  let remaining = 32 * 1024 * 1024;
  function account(value: unknown) {
    remaining -= Buffer.byteLength(JSON.stringify(value));
    if (remaining < 0) throw new RailError("import_limit");
  }
  account(run);
  const missing = new Set<number>();
  const catalogNames = new Set<string>();
  const testCases = new Map<number, number>();
  const tests = new Map<number, LinkedTest>();
  const linked = new Set<number>();
  for await (const test of reader.list("get_tests/" + source.runId, "tests")) {
    checkSource(test, scope.sourceProjectId);
    if (test.run_id != null && test.run_id !== source.runId)
      throw new RailError("project_mismatch");
    const id = numeric(test.id),
      caseId = numeric(test.case_id);
    const value = linkedTest(reader, test, scope, id, caseId);
    if (testCases.has(id)) {
      if (testCases.get(id) !== caseId || !isDeepStrictEqual(tests.get(id), value))
        throw new RailError("invalid_run");
      continue;
    }
    if (testCases.size >= maxRunCases) throw new RailError("import_limit");
    testCases.set(id, caseId);
    if (!value) {
      missing.add(caseId);
      continue;
    }
    // A native run has exactly one history per local case.
    if (linked.has(caseId)) throw new RailError("invalid_run");
    linked.add(caseId);
    if (test.title == null) catalogNames.add(value.item.id);
    account(value);
    tests.set(id, value);
  }
  // Page order may change between exports of the same run.
  for (const value of [...tests.values()].sort((a, b) => a.source.testId - b.source.testId)) {
    source.tests.push(value.source);
    run.cases.push(value.item);
  }
  const results = new Map<number, HistoryEntry>();
  const resultTests = new Map<number, number>();
  if (tests.size) {
    for await (const entry of reader.list("get_results_for_run/" + source.runId, "results")) {
      checkSource(entry, scope.sourceProjectId);
      if (entry.run_id != null && entry.run_id !== source.runId)
        throw new RailError("project_mismatch");
      const id = numeric(entry.id),
        testId = numeric(entry.test_id);
      if (
        !testCases.has(testId) ||
        (entry.case_id != null && entry.case_id !== testCases.get(testId))
      )
        throw new RailError("invalid_result");
      const owner = resultTests.get(id);
      if (owner !== undefined && owner !== testId) throw new RailError("invalid_result");
      if (owner === undefined && resultTests.size >= 50000) throw new RailError("import_limit");
      resultTests.set(id, testId);
      const test = tests.get(testId);
      if (!test) continue;
      const item = historyEntry(reader, entry, scope, run.id, test, id);
      const previous = results.get(id);
      if (previous) {
        if (!isDeepStrictEqual(previous, item)) throw new RailError("invalid_result");
        continue;
      }
      account(item);
      results.set(id, item);
    }
  }
  const history = [...results.values()];
  replay(history, tests);
  // The current comment also appears on the run snapshot, independently of
  // the original event. Count both copies in the persisted payload budget.
  for (const item of run.cases) if (item.comment) account(item.comment);
  return { run, results: history, missing: [...missing], catalogNames };
}
