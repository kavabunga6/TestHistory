import { statusText } from "../i18n/statusText.js";
import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchText } from "../i18n/launchText.js";
import { parseDurationMs } from "../resultDuration.js";
import { statusSearchTerms } from "../resultStatus.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import type {
  LaunchListItem,
  ResultAttachment,
  ResultParameter,
  ResultStatus,
  ScenarioStep,
  TestCaseHistoryPoint,
  TestResult
} from "../m1Workspace.js";
import { filterRecordsByQuery } from "../analyticsQuery.js";
import { collapseHistoryToFinalRunResults, getCurrentRunRetryCount } from "../resultHistory.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";
import { formatHistoryDate, uniqueStrings } from "../resultFormatters.js";
import { formatLaunchId, formatOptionalCount } from "./LaunchesReferenceFormatters.js";
import { resultStatusOrder } from "./resultStatusPresentation.js";

export type LaunchTab = "overview" | "results" | "errors" | "charts" | "comparison";
export type ParsedLaunchMetadata = {
  branch: string;
  group: string;
  openedAt: string;
  closedAt: string;
  tags: string[];
};
export type ErrorGroup = {
  name: string;
  failed: number;
  broken: number;
  results: TestResult[];
};
export type DefectOverviewItem = {
  id: string;
  resultId: string;
  subtitle: string;
  title: string;
};
export type ResultReportTab =
  "overview" | "history" | "retries" | "attachments" | "quarantine" | "defects" | "fields";
export type LaunchesReferenceLoadingScope = "launch-list" | "launch-detail" | "result";
export type LaunchesReferencePartialState =
  | boolean
  | {
      loadedCount?: number | undefined;
      message?: string | undefined;
      totalCount?: number | undefined;
    };

export const analyticsStatusOrder: ResultStatus[] = resultStatusOrder.filter(
  (status) => status !== "muted"
);
export const filterStatusOrder: ResultStatus[] = [...resultStatusOrder];
export const overviewListPageSizeOptions = [5, 10, 20, 50] as const;
export const defaultOverviewListPageSize = 5;
export const launchTabs: Array<{ id: LaunchTab; label: string }> = [
  { id: "overview", label: commonText.overview },
  { id: "results", label: commonText.testResults },
  { id: "errors", label: commonText.errors },
  { id: "charts", label: launchText.charts },
  { id: "comparison", label: launchText.comparison }
];

export const launchStateLabels: Record<string, string> = {
  closed: statusText.closed.label,
  open: statusText.open.label
};
export const resultReportTabs: Array<{
  id: ResultReportTab;
  label: string;
  count?: (result: TestResult) => number;
}> = [
  { id: "overview", label: commonText.overview },
  {
    id: "history",
    label: commonText.resultHistory,
    count: (result) => getHistoryPoints(result).length
  },
  { id: "retries", label: commonText.retries, count: getCurrentRunRetryCount },
  {
    id: "attachments",
    label: commonText.attachments,
    count: (result) => collectAttachments(result).length
  },
  {
    id: "defects",
    label: commonText.defects,
    count: (result) => getActiveDefectValues(result).length + (result.defectHistory?.length ?? 0)
  },
  { id: "fields", label: commonText.fieldsAndLinks },
  {
    id: "quarantine",
    label: statusText.quarantine.label,
    count: (result) => (isResultQuarantined(result) ? 1 : 0)
  }
];

export function parseLaunchTab(value: string | undefined): LaunchTab {
  return launchTabs.some((tab) => tab.id === value) ? (value as LaunchTab) : "overview";
}

export function parseResultReportTab(value: string | undefined): ResultReportTab {
  return resultReportTabs.some((tab) => tab.id === value) ? (value as ResultReportTab) : "overview";
}

export function getHistoryPoints(result: TestResult): TestCaseHistoryPoint[] {
  return collapseHistoryToFinalRunResults(
    (result.historyPoints ?? []).filter((point) => point.launchId.trim() && point.resultUuid.trim())
  );
}

export function getDefectValues(result: TestResult): string[] {
  return uniqueStrings([
    result.defect,
    ...result.issues,
    ...(result.defectHistory ?? []).map((defect) => launchCommonText.history(defect.id))
  ]);
}

export function getActiveDefectValues(result: TestResult): string[] {
  return uniqueStrings([result.defect, ...result.issues]);
}

export function getQuarantineSummary(result: TestResult): string {
  if (result.defectMute !== undefined) {
    return result.defectMute.expiresAt === undefined
      ? launchText.activeIndefinitely
      : launchText.activeUntil(formatHistoryDate(result.defectMute.expiresAt));
  }

  return isResultQuarantined(result) ? launchText.resultInQuarantine : "";
}

export function getQuarantineTitle(result: TestResult): string {
  const reason = result.defectMute?.reason.trim();
  if (reason !== undefined && reason.length > 0) {
    return reason;
  }

  return isResultQuarantined(result) ? commonText.resultQuarantine : "";
}

export function getQuarantineMeta(result: TestResult): string {
  const values = [getQuarantineSummary(result)];
  if (result.defectMute?.actor !== undefined) {
    values.push(launchText.createdBy(result.defectMute.actor));
  }
  if (result.defectMute?.taskId !== undefined) {
    values.push(launchText.issue(result.defectMute.taskId));
  }
  if (result.defectMute?.defectId !== undefined) {
    values.push(launchText.defect(result.defectMute.defectId));
  } else if (result.defectMute?.id !== undefined) {
    values.push(launchText.defect(result.defectMute.id));
  }

  return values.join(" · ");
}

export function getLaunchResults(results: TestResult[], launch: LaunchListItem): TestResult[] {
  if (results.some((result) => result.launchId !== undefined)) {
    return results.filter((result) => result.launchId === launch.id);
  }

  const matched = results.filter(
    (result) =>
      result.historyCompare?.to.launchId === launch.id ||
      result.historyCompare?.from.launchId === launch.id ||
      result.historyPoints?.some((point) => point.launchId === launch.id)
  );

  return matched.length > 0 ? matched : results;
}

export function findMostUsefulLaunchResult(results: TestResult[]): TestResult | undefined {
  return (
    results.find((result) => result.status === "failed") ??
    results.find((result) => result.status === "broken") ??
    results.find((result) => collectAttachments(result).length > 0) ??
    results[0]
  );
}

export function filterResults(
  results: TestResult[],
  query: string,
  statusFilter?: ResultStatus | undefined
): TestResult[] {
  const statusMatchedResults =
    statusFilter === undefined
      ? results
      : results.filter((result) => matchesStatusFilter(result, statusFilter));
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return statusMatchedResults;
  }

  if (isLikelyThqlQuery(query)) {
    try {
      return filterRecordsByQuery(statusMatchedResults, query, toLaunchResultSearchRecord);
    } catch {
      return [];
    }
  }

  return statusMatchedResults.filter((result) =>
    [
      result.name,
      result.suite,
      result.status,
      statusSearchTerms[result.status],
      result.duration,
      result.allureId,
      ...result.tags,
      ...result.issues,
      ...result.testKeys
    ]
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery)
  );
}

export function filterLaunchItems(launchItems: LaunchListItem[], query: string): LaunchListItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    return launchItems;
  }

  if (isLikelyThqlQuery(query)) {
    try {
      return filterRecordsByQuery(launchItems, query, toLaunchSearchRecord);
    } catch {
      return [];
    }
  }

  return launchItems.filter((launch) =>
    [
      launch.id,
      launch.name,
      launch.state,
      launch.state === "closed"
        ? statusText.closed.terms
        : launch.state === "open"
          ? statusText.open.terms
          : undefined,
      ...launch.metadata,
      findBranch(launch.metadata),
      inferLaunchGroup([launch])
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery)
  );
}

function toLaunchResultSearchRecord(result: TestResult) {
  return {
    allureid: result.allureId,
    defect: [result.defect, ...result.issues].filter(
      (value): value is string => value !== undefined
    ),
    duration: result.duration,
    durationms: parseDurationMs(result.duration),
    id: result.id,
    issue: result.issues,
    link: result.links,
    muted: isResultQuarantined(result),
    name: result.name,
    owner: result.owner,
    status: result.status,
    suite: result.suite,
    tag: result.tags,
    tags: result.tags,
    testkey: result.testKeys
  };
}

function toLaunchSearchRecord(launch: LaunchListItem) {
  const metadata = parseLaunchMetadata(launch);
  return {
    branch: metadata.branch,
    broken: launch.counters.broken,
    defects: launch.defects,
    failed: launch.counters.failed,
    group: inferLaunchGroup([launch]),
    id: launch.id,
    members: launch.members,
    metadata: launch.metadata,
    name: launch.name,
    passed: launch.counters.passed,
    skipped: launch.counters.skipped,
    state: launch.state,
    tag: metadata.tags,
    tags: metadata.tags,
    total: getLaunchTotal(launch)
  };
}

export function hasLoadingScope(
  loadingScope: LaunchesReferenceLoadingScope | LaunchesReferenceLoadingScope[] | undefined,
  scope: LaunchesReferenceLoadingScope
): boolean {
  if (loadingScope === undefined) {
    return false;
  }

  return Array.isArray(loadingScope) ? loadingScope.includes(scope) : loadingScope === scope;
}

export function getPartialStateMessage(
  partial: LaunchesReferencePartialState | undefined,
  fallbackMessage: string
): string | undefined {
  if (partial === undefined || partial === false) {
    return undefined;
  }

  if (partial === true) {
    return fallbackMessage;
  }

  const countText =
    partial.loadedCount !== undefined || partial.totalCount !== undefined
      ? launchText.loadedOf(
          formatOptionalCount(partial.loadedCount),
          formatOptionalCount(partial.totalCount)
        )
      : undefined;

  return [partial.message, countText, fallbackMessage].filter(Boolean).join(" ");
}

export function collectAttachments(result: TestResult): ResultAttachment[] {
  return [...(result.attachments ?? []), ...collectStepAttachments(result.steps)];
}

function collectStepAttachments(steps: ScenarioStep[]): ResultAttachment[] {
  return steps.flatMap((step) => [
    ...(step.attachments ?? []),
    ...collectStepAttachments(step.steps ?? [])
  ]);
}

export function collectLaunchParameters(
  launch: LaunchListItem,
  results: TestResult[]
): ResultParameter[] {
  const firstResult = results[0];
  const resultParameters = firstResult?.parameters ?? [];
  const branch = findBranch(launch.metadata);
  const metadata = uniqueStrings(launch.metadata.filter((value) => value !== branch));

  return [
    ...(branch === undefined ? [] : [{ name: "BRANCH", value: branch }]),
    { name: "STATE", value: launchStateLabels[launch.state] ?? launch.state },
    ...(metadata.length === 0 ? [] : [{ name: "METADATA", value: metadata.join(", ") }]),
    ...resultParameters.slice(0, 6).map((parameter) => ({
      name: parameter.name,
      value: parameter.masked ? "[redacted]" : parameter.value
    }))
  ];
}

export function parseLaunchMetadata(item: LaunchListItem): ParsedLaunchMetadata {
  const branch = findBranch(item.metadata) ?? "develop";
  const tags = uniqueStrings([inferLaunchGroup([item]), ...item.metadata]);

  return {
    branch,
    closedAt: inferClosedAt(item),
    group: inferLaunchGroup([item]),
    openedAt: inferOpenedAt(item),
    tags: tags.length > 0 ? tags : [launchText.noTags]
  };
}

export function collectErrorGroups(results: TestResult[]): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const result of results) {
    if (result.status !== "failed" && result.status !== "broken") {
      continue;
    }

    const name = result.trace?.message.split(":")[0] || result.defect || launchText.uncategorized;
    const group = groups.get(name) ?? { name, failed: 0, broken: 0, results: [] };
    if (result.status === "failed") {
      group.failed += 1;
    } else {
      group.broken += 1;
    }
    group.results.push(result);
    groups.set(name, group);
  }

  return Array.from(groups.values()).sort(
    (left, right) => right.failed + right.broken - (left.failed + left.broken)
  );
}

export function getLaunchTotal(item: { counters: Record<ResultStatus, number> }) {
  return analyticsStatusOrder.reduce((total, status) => total + item.counters[status], 0);
}

export function matchesStatusFilter(result: TestResult, status: ResultStatus): boolean {
  return status === "muted" ? isResultQuarantined(result) : result.status === status;
}

export function inferOpenedAt(item: LaunchListItem) {
  const idNumber = Number(formatLaunchId(item.id));
  const minute = Number.isFinite(idNumber) ? Math.max(0, 55 - (idNumber % 20)) : 34;
  return launchText.may30At05(String(minute).padStart(2, "0"));
}

export function inferClosedAt(item: LaunchListItem) {
  const idNumber = Number(formatLaunchId(item.id));
  const minute = Number.isFinite(idNumber) ? Math.max(0, 10 - (idNumber % 8)) : 10;
  return launchText.may30At10(String(minute).padStart(2, "0"));
}

export function inferLaunchGroup(launchItems: LaunchListItem[]) {
  return launchItems.some((item) => /nightly/i.test([item.name, ...item.metadata].join(" ")))
    ? "Nightly"
    : "develop";
}

export function findBranch(metadata: string[]): string | undefined {
  return metadata
    .find((value) =>
      /^(main|master|develop|release[/-]|feature[/-]|bugfix[/-]|hotfix[/-]|branch:)/i.test(value)
    )
    ?.replace(/^branch:\s*/i, "");
}
