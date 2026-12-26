import { statusText } from "../../i18n/statusText.js";

import { runsText } from "../../i18n/runsText.js";
import { getJson, requestJson } from "../../apiHttp.js";
import type { TestRailResultSource } from "@testhistory/contracts";
import type { TestPlanReadModel } from "../../automationApi.js";

export type Selector = TestPlanReadModel["selector"];
export type RunStatus = "open" | "closed";
export type Milestone = {
  id: string;
  name: string;
  testRail?: { milestoneId: number };
  parentId?: string;
  description?: string;
  dueDate?: string;
  status: RunStatus;
};
export type RunItem = { id: string; name: string; automationId?: string; automationIds?: string[] };
export type Preview = { items: RunItem[]; total: number };
export const verdicts = {
  untested: runsText.untestedStatus,
  passed: statusText.passed.label,
  failed: statusText.failed.label,
  blocked: runsText.blockedStatus,
  retest: runsText.retestAction,
  skipped: statusText.skipped.label
};
export type Verdict = keyof typeof verdicts;
export type RunCase = RunItem & { result: Verdict; comment?: string };
export type RailTest = Pick<
  TestRailResultSource,
  "testId" | "statusId" | "status" | "assignedTo" | "assignedToName"
> & {
  caseId: number;
};
export type TestRun = {
  id: string;
  name: string;
  status: RunStatus;
  createdAt: string;
  milestoneId?: string;
  testPlanId?: string;
  cases: RunCase[];
  context?: {
    baselineId?: string;
    configurations?: { group: string; name: string }[];
    testRail?: {
      runId: number;
      planId?: number;
      config?: string;
      createdByName?: string;
      tests: RailTest[];
    };
  };
};

export function planLabel(plan: TestPlanReadModel) {
  return plan.testRail ? plan.name + " · TestRail P" + plan.testRail.planId : plan.name;
}

export function milestoneLabel(milestone: Milestone) {
  return milestone.testRail
    ? milestone.name + " · TestRail M" + milestone.testRail.milestoneId
    : milestone.name;
}

export function assignedToLabel({
  assignedTo,
  assignedToName
}: Pick<RailTest, "assignedTo" | "assignedToName">) {
  if (assignedToName)
    return runsText.assignee + " " + assignedToName + (assignedTo ? " (#" + assignedTo + ")" : "");
  if (assignedTo) return runsText.assignedTo + assignedTo;
}

export function runSourceLabel(run: TestRun) {
  const source = run.context?.testRail;
  return (
    source &&
    [
      "TestRail R" + source.runId,
      source.planId && "P" + source.planId,
      source.config,
      source.createdByName && runsText.author + " " + source.createdByName
    ]
      .filter(Boolean)
      .join(" · ")
  );
}

export function customStatus({ statusId, status }: Pick<RailTest, "statusId" | "status">) {
  if (statusId !== undefined && statusId > 5)
    return (status || runsText.testrailStatus) + " (#" + statusId + ")";
}

export type RunChange = {
  status?: RunStatus;
  milestoneId?: string | null;
  caseId?: string;
  result?: Verdict;
  comment?: string;
};
export type MilestoneChange = {
  name?: string;
  description?: string;
  dueDate?: string | null;
  status?: RunStatus;
};
type List<T> = { items: T[]; canWrite: boolean };
const base = (projectId: string) => "/api/v1/projects/" + encodeURIComponent(projectId);

async function save<T>(url: string, body: unknown, patch = false) {
  return requestJson<T>(url, {
    method: patch ? "PATCH" : "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

export const previewCases = (projectId: string, selector: Selector, signal: AbortSignal) =>
  requestJson<Preview>(base(projectId) + "/test-plans/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ selector }),
    signal
  });

export const loadMilestones = (projectId: string) =>
  getJson<List<Milestone>>(base(projectId) + "/milestones");
export const loadRuns = (projectId: string) =>
  getJson<List<TestRun>>(base(projectId) + "/test-runs");
export async function loadPlans(projectId: string) {
  const all: TestPlanReadModel[] = [];
  let cursor: string | undefined;
  do {
    const page: { items: TestPlanReadModel[]; nextCursor?: string } = await getJson(
      base(projectId) +
        "/test-plans?limit=200" +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")
    );
    all.push(...page.items.filter((plan) => plan.status !== "archived" || plan.testRail));
    if (page.nextCursor === cursor) break;
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

export const saveMilestone = (projectId: string, body: MilestoneChange, id?: string) =>
  save<Milestone>(
    base(projectId) + "/milestones" + (id ? "/" + encodeURIComponent(id) : ""),
    body,
    Boolean(id)
  );
export const createRun = (
  projectId: string,
  body: { name: string; selector?: Selector; testPlanId?: string; milestoneId?: string }
) => save<TestRun>(base(projectId) + "/test-runs", body);
export const changeRun = (projectId: string, id: string, body: RunChange) =>
  save<TestRun>(base(projectId) + "/test-runs/" + encodeURIComponent(id), body, true);
