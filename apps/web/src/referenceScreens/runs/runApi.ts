import { getJson, requestJson } from "../../apiHttp.js";
import type { TestPlanReadModel } from "../../automationApi.js";

export type Selector = TestPlanReadModel["selector"];
export type RunStatus = "open" | "closed";
export type Milestone = {
  id: string;
  name: string;
  description?: string;
  dueDate?: string;
  status: RunStatus;
};
export type RunItem = { id: string; name: string; automationId?: string; automationIds?: string[] };
export type Preview = { items: RunItem[]; total: number };
export const verdicts = {
  untested: "Не проверен",
  passed: "Пройден",
  failed: "Провален",
  blocked: "Блокирован",
  skipped: "Пропущен"
};
export type Verdict = keyof typeof verdicts;
export type RunCase = RunItem & { result: Verdict; comment?: string };
export type TestRun = {
  id: string;
  name: string;
  status: RunStatus;
  createdAt: string;
  milestoneId?: string;
  testPlanId?: string;
  cases: RunCase[];
};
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
    all.push(...page.items.filter((plan) => plan.status !== "archived"));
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
