import { statusText } from "./i18n/statusText.js";
import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import type { TestResult } from "./m1Workspace.js";

export type WorkspaceMode =
  | "projects"
  | "dashboard"
  | "runs"
  | "case"
  | "launch"
  | "defects"
  | "jobs"
  | "automation"
  | "operations"
  | "analytics"
  | "settings";

export type CaseView = "current" | "manual" | "automated" | "archived";
export type DashboardTab = "quality" | "automation" | "failures" | "widgets";

export type WorkspaceRoute = {
  dashboardTab?: DashboardTab | undefined;
  caseFromCoverage?: boolean | undefined;
  runsRoute?: string | undefined;
  caseView?: CaseView | undefined;
  defectId?: string | undefined;
  launchId?: string | undefined;
  launchQuery?: string | undefined;
  launchTab?: string | undefined;
  mode: WorkspaceMode;
  resultId?: string | undefined;
  resultTab?: string | undefined;
  settingsTab?: string | undefined;
  operationsTab?: "server" | "storage" | undefined;
  analyticsTab?: "stability" | undefined;
  testCaseId?: string | undefined;
  testCaseTab?: string | undefined;
};

export type CaseSaveAction = "create" | "edit" | "archive" | "restore" | "quick";

// An unchanged selection should refresh in place, keeping the query, tab and scroll position.
export function routeAfterCaseSave(
  route: WorkspaceRoute,
  id: string,
  action: CaseSaveAction
): WorkspaceRoute | undefined {
  if (action === "edit" || action === "quick") return undefined;
  if (action === "archive") return { mode: "case", caseView: route.caseView };
  if (
    action === "restore" &&
    route.testCaseId === id &&
    (route.caseView ?? "current") === "current"
  )
    return undefined;
  return { mode: "case", testCaseId: id, testCaseTab: "overview" };
}

export const modeLabels: Record<WorkspaceMode, string> = {
  projects: commonText.projects,
  dashboard: commonText.dashboards,
  case: commonText.testCases,
  runs: commonText.testRuns,
  launch: commonText.launches,
  defects: commonText.defects,
  jobs: commonText.jobs,
  automation: commonText.automation,
  analytics: commonText.analytics,
  operations: commonText.operations,
  settings: commonText.settings
};

export const readyWorkspaceModes: WorkspaceMode[] = [
  "projects",
  "dashboard",
  "case",
  "runs",
  "launch",
  "defects",
  "automation",
  "analytics",
  "operations",
  "settings"
];

const referenceWorkspaceModes: WorkspaceMode[] = [
  "projects",
  "dashboard",
  "launch",
  "case",
  "runs",
  "defects",
  "automation",
  "analytics",
  "operations",
  "settings"
];

export function isReferenceWorkspaceMode(mode: WorkspaceMode): boolean {
  return referenceWorkspaceModes.includes(mode);
}

export const testCaseDetailTabs = [
  { id: "overview", label: commonText.overview },
  { id: "history", label: commonText.resultHistory },
  { id: "retries", label: commonText.retries },
  { id: "changelog", label: workspaceText.changes },
  { id: "attachments", label: commonText.attachments },
  { id: "defects", label: commonText.defects },
  { id: "quarantine", label: statusText.quarantine.label }
] as const;

export type TestCaseDetailTab = (typeof testCaseDetailTabs)[number]["id"];

export const LIST_PAGE_SIZE = 50;

export function formatLaunchState(state: string): string {
  if (state === "open") {
    return statusText.open.label;
  }
  if (state === "closed") {
    return statusText.closed.label;
  }

  return state;
}

export function getModeFromHash(hash: string): WorkspaceMode {
  return getRouteFromHash(hash).mode;
}

// Preserve single-segment links. “scenario” used to be a tab, while “retries” can be a case ID.
function isTestCaseTabSegment(value: string | undefined): boolean {
  return (
    value === "scenario" ||
    (value !== "retries" && testCaseDetailTabs.some((tab) => tab.id === value))
  );
}

export function getRouteFromHash(hash: string): WorkspaceRoute {
  const [path = "", search = ""] = hash.replace(/^#/, "").split("?", 2);
  const launchQuery = new URLSearchParams(search).get("query") ?? undefined;
  const [modeSegment = "", firstSegment, secondSegment, thirdSegment, fourthSegment] = path
    .split("/")
    .map((segment) => decodeURIComponent(segment));
  const normalized = modeSegment === "jobs" ? "launch" : modeSegment;
  if (normalized in modeLabels) {
    const mode = normalized as WorkspaceMode;
    if (
      mode === "dashboard" &&
      (firstSegment === "automation" || firstSegment === "failures" || firstSegment === "widgets")
    ) {
      return { mode, dashboardTab: firstSegment };
    }
    if (mode === "operations" && (firstSegment === "server" || firstSegment === "storage"))
      return { mode, operationsTab: firstSegment };
    if (mode === "analytics" && firstSegment === "stability")
      return { mode, analyticsTab: firstSegment };
    if (mode === "runs") return { mode, runsRoute: firstSegment || undefined };
    if (mode === "settings") {
      return { mode, settingsTab: firstSegment || undefined };
    }
    if (mode === "case") {
      const view = new URLSearchParams(search).get("view");
      const caseView: CaseView | undefined =
        view === "archived" || view === "manual" || view === "automated" ? view : undefined;
      if (secondSegment === undefined && isTestCaseTabSegment(firstSegment)) {
        return { mode, caseView, testCaseTab: firstSegment };
      }

      return {
        mode,
        caseView,
        runsRoute: new URLSearchParams(search).get("run") || undefined,
        ...(firstSegment && new URLSearchParams(search).get("from") === "coverage"
          ? { caseFromCoverage: true }
          : {}),
        testCaseId: firstSegment || undefined,
        testCaseTab: secondSegment || undefined
      };
    }
    if (mode === "defects") {
      return { defectId: firstSegment || undefined, mode };
    }
    if (mode === "launch" && firstSegment !== undefined && firstSegment !== "") {
      if (
        (secondSegment === "result" || secondSegment === "results") &&
        thirdSegment !== undefined
      ) {
        return {
          launchId: firstSegment,
          launchQuery,
          mode,
          resultId: thirdSegment,
          resultTab: fourthSegment || undefined
        };
      }

      return {
        launchId: firstSegment,
        launchQuery,
        launchTab: secondSegment || undefined,
        mode,
        resultId: undefined
      };
    }
    if (mode === "launch" && firstSegment !== undefined && firstSegment !== "") {
      return {
        launchId: firstSegment,
        mode,
        resultId: undefined
      };
    }

    return { mode };
  }

  return { mode: "launch" };
}

export function getHashFromRoute(route: WorkspaceRoute): string {
  if (route.mode === "operations" && route.operationsTab)
    return "#operations/" + route.operationsTab;
  if (route.mode === "analytics" && route.analyticsTab) return "#analytics/" + route.analyticsTab;
  if (route.mode === "dashboard" && route.dashboardTab && route.dashboardTab !== "quality") {
    return "#dashboard/" + route.dashboardTab;
  }
  if (route.mode === "launch" && route.launchId !== undefined && route.launchId !== "") {
    const launchPath = `#launch/${encodeURIComponent(route.launchId)}`;
    const withQuery = (path: string) => {
      if (route.launchQuery === undefined || route.launchQuery === "") {
        return path;
      }
      const search = new URLSearchParams({ query: route.launchQuery });
      return `${path}?${search.toString()}`;
    };
    if (route.resultId !== undefined && route.resultId !== "") {
      const resultPath = `${launchPath}/result/${encodeURIComponent(route.resultId)}`;
      return withQuery(
        route.resultTab !== undefined && route.resultTab !== ""
          ? `${resultPath}/${encodeURIComponent(route.resultTab)}`
          : resultPath
      );
    }

    return withQuery(
      route.launchTab !== undefined && route.launchTab !== ""
        ? `${launchPath}/${encodeURIComponent(route.launchTab)}`
        : launchPath
    );
  }

  if (route.mode === "settings" && route.settingsTab !== undefined && route.settingsTab !== "") {
    return `#settings/${encodeURIComponent(route.settingsTab)}`;
  }

  if (route.mode === "runs" && route.runsRoute)
    return "#runs/" + encodeURIComponent(route.runsRoute);
  if (route.mode === "case") {
    const id = route.testCaseId ? "/" + encodeURIComponent(route.testCaseId) : "";
    const tab = route.testCaseTab || (isTestCaseTabSegment(route.testCaseId) ? "overview" : "");
    const params = new URLSearchParams();
    if (route.caseView && route.caseView !== "current") params.set("view", route.caseView);
    if (route.runsRoute) params.set("run", route.runsRoute);
    else if (route.caseFromCoverage && route.testCaseId) params.set("from", "coverage");
    const view = params.size ? "?" + params.toString() : "";
    return "#case" + id + (tab ? "/" + encodeURIComponent(tab) : "") + view;
  }

  if (route.mode === "defects" && route.defectId !== undefined && route.defectId !== "") {
    return `#defects/${encodeURIComponent(route.defectId)}`;
  }

  return `#${route.mode}`;
}

export function findLaunchIdForResult(
  results: TestResult[],
  resultId: string | undefined
): string | undefined {
  if (resultId === undefined || resultId === "") {
    return undefined;
  }

  const result = results.find((item) => item.id === resultId);
  return result ? launchOfResult(result) : undefined;
}

export function launchOfResult(result: TestResult): string | undefined {
  return (
    result.launchId ??
    result.historyCompare?.to.launchId ??
    result.historyCompare?.from.launchId ??
    result.historyPoints?.[0]?.launchId
  );
}
