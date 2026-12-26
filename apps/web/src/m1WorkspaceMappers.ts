import { locale } from "./i18n/language.js";
import { defectsText } from "./i18n/defectsText.js";
import {
  mapTrace,
  mapParameters,
  mapAttachments,
  mapApiSteps,
  formatDuration
} from "./m1ResultContent.js";
import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import { projectQuarantine } from "./resultQuarantine.js";
import type {
  Launch,
  LaunchListItem,
  ResultStatus,
  TestCaseHistoryPoint,
  TestResult
} from "./m1WorkspaceTypes.js";
import type {
  ApiDefectClusterReadModel,
  ApiAllureStatus,
  ApiHistoryComparePermissionAuditInvariantReadModel,
  ApiHistoryComparePermissionAuditReadModel,
  ApiLaunchReadModel,
  ApiNormalizedResultReadModel,
  ApiParameterReadModel,
  ApiResultDetailsReadModel,
  ApiTestCaseSummaryReadModel,
  ApiTestCaseHistoryPageReadModel,
  ApiTestCaseHistoryPointReadModel
} from "./m1WorkspaceApiTypes.js";
import { mergeHistoryComparePermissionAuditRead } from "./m1WorkspacePermissionAudit.js";

import { collapseHistoryToFinalRunResults, mapCurrentLaunchAttempts } from "./resultHistory.js";
import { selectLatestTestCaseResultPoint } from "./m1WorkspaceTestCaseEvidence.js";
import { resultCaseId } from "./m1WorkspaceHistoryReads.js";
import { sanitizeProjectionText } from "./workspaceSanitizers.js";

export function mapApiLaunch(launch: ApiLaunchReadModel): Launch {
  return {
    name: launch.name,
    build: launch.buildNumber ?? launch.commitSha ?? launch.id,
    branch: launch.branch ?? "untracked",
    started: formatDateTime(launch.createdAt),
    environment: "API",
    owner: launch.projectId
  };
}

export function mapApiLaunchListItem(launch: ApiLaunchReadModel): LaunchListItem {
  return {
    id: launch.id,
    projectId: launch.projectId,
    name: launch.name,
    state: launch.status,
    ...(launch.branch !== undefined ? { branch: launch.branch } : {}),
    ...((launch.buildNumber ?? launch.commitSha) !== undefined
      ? { build: launch.buildNumber ?? launch.commitSha }
      : {}),
    ...(launch.createdAt !== undefined ? { createdAt: launch.createdAt } : {}),
    metadata: compact([
      launch.branch,
      launch.buildNumber ?? launch.commitSha,
      formatDateTime(launch.createdAt)
    ]),
    defects: (launch.counters.failed ?? 0) + (launch.counters.broken ?? 0),
    members: 0,
    counters: mapCounters(launch.counters)
  };
}

export function mapApiResult(
  result: ApiNormalizedResultReadModel,
  details: ApiResultDetailsReadModel | undefined,
  permissionAuditRead: ApiHistoryComparePermissionAuditReadModel | undefined,
  permissionAuditInvariantRead: ApiHistoryComparePermissionAuditInvariantReadModel | undefined,
  historyRead: ApiTestCaseHistoryPageReadModel | undefined
): TestResult {
  const labels = details?.labels ?? result.labels ?? {};
  const status = details?.status ?? result.status;
  const links = details?.links ?? details?.raw?.links ?? result.raw?.links ?? [];
  const raw = details?.raw ?? result.raw;
  const trace = mapTrace(details?.statusDetails ?? result.statusDetails ?? raw?.statusDetails);
  // The detail endpoint omits quarantine after it is lifted.
  const quarantine = (details ?? result).quarantine;
  const historyCompare = mergeHistoryComparePermissionAuditRead(
    details?.historyCompare ?? result.historyCompare,
    permissionAuditRead,
    permissionAuditInvariantRead
  );
  const historyPoints = mapHistoryPoints(result, historyRead, status, result.uuid);
  const testCaseId = resultCaseId(result);

  return {
    id: result.uuid,
    testCaseId,
    allureId: result.testCaseId ?? result.historyId ?? result.uuid,
    allureIdSource:
      result.testCaseId !== undefined
        ? "testCaseId"
        : result.historyId !== undefined
          ? "historyId"
          : "resultUuid",
    name: details?.name ?? result.name,
    suite: result.fullName ?? result.historyId ?? workspaceText.importedResult,
    status,
    duration: formatDuration(details?.durationMs ?? result.durationMs),
    owner: firstLabel(labels, "owner") ?? firstLabel(labels, "member") ?? "Unassigned",
    caseType: "automated",
    workflow: "Ready",
    severity: mapSeverity(firstLabel(labels, "severity")),
    layer: mapLayer(firstLabel(labels, "layer") ?? firstLabel(labels, "feature")),
    tags: labels.tag ?? [],
    links: links.map((link) => link.name ?? link.url),
    linkDetails: links.map((link) => ({
      label: link.name ?? link.url,
      ...(link.type !== undefined ? { type: link.type } : {}),
      url: link.url
    })),
    issues: labels.issue ?? [],
    testKeys: [...(labels.tms ?? []), ...(labels.testKey ?? [])],
    members: labels.member ?? labels.owner ?? [],
    customFields: Object.entries(labels)
      .filter(([label]) => label.startsWith("custom_field:"))
      .map(([label, values]) => ({
        label: label.slice("custom_field:".length),
        value: values.join(", ")
      })),
    ...projectQuarantine(result.uuid, quarantine),
    history: mapHistoryStatuses(result, historyRead, status),
    historyPoints,
    retryAttempts: mapCurrentLaunchAttempts(historyPoints, result.uuid, details?.launchId),
    ...(historyCompare !== undefined ? { historyCompare } : {}),
    steps: mapApiSteps(details?.steps),
    parameters: mapParameters(raw?.parameters),
    attachments: mapAttachments(details?.attachments ?? raw?.attachments),
    ...(raw?.description !== undefined ? { description: raw.description } : {}),
    ...(trace !== undefined ? { trace } : {}),
    ...(labels.issue?.[0] !== undefined ? { defect: labels.issue[0] } : {})
  };
}

export function mapApiTestCaseSummary(
  summary: ApiTestCaseSummaryReadModel,
  details?: ApiResultDetailsReadModel,
  latest = selectLatestTestCaseResultPoint(summary.history ?? [], summary.lastSeenAt)
): TestResult {
  const metadata = summary.testCase;
  // Only evidence from this exact attempt can describe the case’s most recent result.
  const latestResult =
    summary.totalResults > 0 &&
    latest &&
    details?.uuid === latest.resultUuid &&
    (!details.launchId || details.launchId === latest.launchId)
      ? details
      : undefined;
  const manual = metadata?.manual === true;
  const status = summary.totalResults === 0 ? "unknown" : (latest?.status ?? summary.lastStatus);
  const latestKey = latest?.attemptKey ?? latest?.launchId;
  const historyPoints = (summary.history ?? [])
    .map((point) => mapHistoryPoint(point, metadata?.automationId))
    .sort(
      (left, right) =>
        Date.parse(right.startedAt) - Date.parse(left.startedAt) ||
        Number((right.attemptKey ?? right.launchId) === latestKey) -
          Number((left.attemptKey ?? left.launchId) === latestKey)
    );
  const trace = mapTrace(latestResult?.statusDetails ?? latestResult?.raw?.statusDetails);
  const historyCompare =
    latest &&
    latestResult?.historyCompare?.to.launchId === latest.launchId &&
    (!latest.testCaseId ||
      !latestResult.testCaseId ||
      latest.testCaseId === latestResult.testCaseId)
      ? latestResult.historyCompare
      : undefined;

  return {
    id: summary.id,
    testCaseId: summary.id,
    totalResults: summary.totalResults,
    ...(summary.caseFiles !== undefined ? { caseFiles: summary.caseFiles } : {}),
    ...(summary.canEdit !== undefined ? { canEdit: summary.canEdit } : {}),
    ...(summary.linkedCases !== undefined ? { linkedCases: summary.linkedCases } : {}),
    ...(summary.automation !== undefined ? { automation: summary.automation } : {}),
    ...(summary.automations !== undefined ? { automations: summary.automations } : {}),
    ...(metadata?.automationId !== undefined ? { automationId: metadata.automationId } : {}),
    ...(metadata?.automationIds !== undefined ? { automationIds: metadata.automationIds } : {}),
    ...(metadata?.precondition !== undefined ? { precondition: metadata.precondition } : {}),
    ...(metadata?.caseProperties !== undefined ? { caseProperties: metadata.caseProperties } : {}),
    ...(metadata?.testRailAuthoring ? { testRailAuthoring: metadata.testRailAuthoring } : {}),
    ...(metadata?.updatedAt ? { caseUpdatedAt: metadata.updatedAt } : {}),
    ...(metadata?.manualSteps !== undefined ? { manualSteps: metadata.manualSteps } : {}),
    ...(metadata?.previousWorkflowStatus !== undefined
      ? { previousWorkflowStatus: metadata.previousWorkflowStatus }
      : {}),
    ...(metadata?.scenario !== undefined ? { scenario: metadata.scenario } : {}),
    ...(metadata?.expectedResult !== undefined ? { expectedResult: metadata.expectedResult } : {}),
    allureId: metadata?.allureId ?? summary.id,
    name: metadata?.name ?? summary.name,
    suite:
      metadata?.fullName ?? (manual ? "" : (summary.fullName ?? summary.historyIds?.[0] ?? "")),
    status,
    duration: formatDuration(
      summary.totalResults === 0 ? undefined : (latest?.durationMs ?? latestResult?.durationMs)
    ),
    owner: metadata?.members?.[0] ?? "",
    caseType: manual ? "manual" : "automated",
    workflow: mapWorkflow(metadata?.workflowStatus),
    severity: "normal",
    layer: mapLayer(metadata?.layer),
    tags: metadata?.tags ?? [],
    links: (metadata?.links ?? []).map((link) => link.name ?? link.url),
    linkDetails: (metadata?.links ?? []).map((link) => ({
      label: link.name ?? link.url,
      ...(link.type !== undefined ? { type: link.type } : {}),
      url: link.url
    })),
    issues: metadata?.issues ?? [],
    testKeys: metadata?.testKeys ?? [],
    members: metadata?.members ?? [],
    customFields: Object.entries(metadata?.customFields ?? {}).map(([label, value]) => ({
      label,
      value
    })),
    ...projectQuarantine(latestResult?.uuid ?? "", latestResult?.quarantine),
    ...(summary.totalResults > 0 && !latestResult ? { latestResultUnavailable: true } : {}),
    ...(latest?.testCaseId ? { latestAutomationId: latest.testCaseId } : {}),
    history: collapseHistoryToFinalRunResults(historyPoints).map((point) => point.status),
    historyPoints,
    ...(historyCompare ? { historyCompare } : {}),
    retryAttempts:
      latest === undefined
        ? []
        : mapCurrentLaunchAttempts(historyPoints, latest.resultUuid, latest.launchId),
    steps: mapApiSteps(latestResult?.steps),
    parameters: mapParameters(latestResult?.raw?.parameters),
    attachments: mapAttachments(latestResult?.attachments ?? latestResult?.raw?.attachments),
    ...(metadata?.description !== undefined
      ? { description: metadata.description }
      : !manual && latestResult?.raw?.description !== undefined
        ? { description: latestResult.raw.description }
        : {}),
    ...(trace !== undefined ? { trace } : {}),
    ...(metadata?.workflowStatus === "deprecated" || metadata?.workflowStatus === "archived"
      ? {
          deletedAt: metadata.updatedAt ?? summary.lastSeenAt ?? new Date(0).toISOString(),
          deletedReason: workspaceText.testCaseArchived
        }
      : {}),
    ...(metadata?.issues?.[0] !== undefined ? { defect: metadata.issues[0] } : {})
  };
}

export function mapApiDefectCluster(cluster: ApiDefectClusterReadModel): TestResult {
  const firstResult = cluster.results?.[0];
  const affectedTests = [
    ...new Set([
      ...(cluster.affectedTestIds ?? []),
      ...(cluster.currentAffectedTestIds ?? []),
      ...(cluster.results ?? []).map((result) => result.testId)
    ])
  ].filter((testId) => testId.trim().length > 0);
  const status = firstResult?.status ?? (cluster.status === "closed" ? "passed" : "failed");
  const defectStatus = cluster.status === "closed" ? "closed" : "open";

  return {
    id: cluster.id,
    allureId: affectedTests[0] ?? cluster.signature?.hash ?? cluster.id,
    name: cluster.title,
    suite: firstResult?.launchName ?? cluster.lifecycleState ?? defectsText.defectCluster,
    status,
    duration: "n/a",
    owner: "Unassigned",
    caseType: "automated",
    workflow: cluster.status === "closed" ? "Deprecated" : "Ready",
    severity: "normal",
    layer: "E2E",
    tags: [cluster.lifecycleState, cluster.signature?.hash].filter(
      (tag): tag is string => tag !== undefined && tag.length > 0
    ),
    links: [],
    issues: [cluster.id],
    testKeys: affectedTests,
    members: [],
    customFields: [],
    defectSummary: {
      occurrences: cluster.occurrenceCount,
      firstSeen: cluster.firstSeenAt,
      lastSeen: cluster.lastSeenAt
    },
    muted: false,
    history: (cluster.results ?? []).map((result) => result.status),
    historyPoints: mapDefectClusterHistoryPoints(cluster, status),
    steps: [],
    parameters: [],
    attachments: [],
    description: cluster.signature?.reason ?? cluster.title,
    defect: cluster.id,
    defectStatus
  };
}

function mapHistoryStatuses(
  result: ApiNormalizedResultReadModel,
  historyRead: ApiTestCaseHistoryPageReadModel | undefined,
  fallbackStatus: ResultStatus
): ResultStatus[] {
  const points = selectHistoryPoints(result, historyRead);
  if (points.length === 0) {
    return [fallbackStatus];
  }

  const statuses = points.map((point) => point.status);

  return statuses.length > 0 ? statuses : [fallbackStatus];
}

function mapHistoryPoints(
  result: ApiNormalizedResultReadModel,
  historyRead: ApiTestCaseHistoryPageReadModel | undefined,
  fallbackStatus: ResultStatus,
  fallbackResultUuid: string
): TestCaseHistoryPoint[] {
  const points = selectHistoryPoints(result, historyRead);
  if (points.length === 0) {
    return [
      {
        launchId: "",
        launchName: commonText.currentLaunch,
        resultUuid: fallbackResultUuid,
        startedAt: "",
        status: fallbackStatus,
        duration: formatDuration(result.durationMs),
        retry: false,
        flaky: false,
        attempt: 1
      }
    ];
  }

  return points.map((point) => mapHistoryPoint(point));
}

function mapHistoryPoint(
  point: ApiTestCaseHistoryPointReadModel,
  automationId?: string
): TestCaseHistoryPoint {
  const testCaseId =
    point.testCaseId ?? (automationId ? (point.identity?.value ?? automationId) : undefined);
  const variant = describeHistoryVariant(point.parameters);
  return {
    launchId: point.launchId,
    launchName: point.launchName,
    resultUuid: point.resultUuid,
    ...(testCaseId !== undefined ? { testCaseId } : {}),
    ...(point.attemptKey !== undefined ? { attemptKey: point.attemptKey } : {}),
    ...(variant ? { variant } : {}),
    startedAt: point.launchCreatedAt,
    status: point.status,
    duration: formatDuration(point.durationMs),
    retry: point.retry === true,
    flaky: point.flaky === true,
    attempt: point.attemptNumber ?? 1
  };
}

function describeHistoryVariant(parameters: ApiParameterReadModel[] | undefined): string {
  const visible = parameters?.filter((parameter) => !parameter.excluded);
  const label = mapParameters(visible)
    .map(({ name, value }) => {
      const safeName = sanitizeProjectionText(name);
      const safeValue = safeName !== name ? "[redacted]" : sanitizeProjectionText(value);
      return `${safeName}=${safeValue}`.replace(/\s+/g, " ").trim();
    })
    .join(" · ");
  return label.length > 80 ? `${label.slice(0, 79)}…` : label;
}

function selectHistoryPoints(
  result: ApiNormalizedResultReadModel,
  historyRead: ApiTestCaseHistoryPageReadModel | undefined
): ApiTestCaseHistoryPointReadModel[] {
  const points = historyRead?.points ?? [];
  if (points.length === 0) {
    return [];
  }

  const stablePoints = points.filter((point) => matchesResultHistoryPoint(result, point));
  return stablePoints.length > 0 ? stablePoints : points;
}

function matchesResultHistoryPoint(
  result: ApiNormalizedResultReadModel,
  point: ApiTestCaseHistoryPointReadModel
): boolean {
  if (result.historyId !== undefined) {
    return (
      point.historyId === result.historyId ||
      (point.identity?.source === "historyId" && point.identity.value === result.historyId)
    );
  }

  if (result.testCaseId !== undefined) {
    return (
      point.testCaseId === result.testCaseId ||
      (point.identity?.source === "testCaseId" && point.identity.value === result.testCaseId)
    );
  }

  return false;
}

function mapCounters(counters: Record<ApiAllureStatus, number>): Record<ResultStatus, number> {
  return {
    passed: counters.passed ?? 0,
    failed: counters.failed ?? 0,
    broken: counters.broken ?? 0,
    skipped: counters.skipped ?? 0,
    unknown: counters.unknown ?? 0,
    muted: 0
  };
}

function mapWorkflow(value: string | undefined): TestResult["workflow"] {
  if (value === "draft") {
    return "Draft";
  }
  if (value === "deprecated" || value === "archived") {
    return "Deprecated";
  }
  return "Ready";
}

function mapDefectClusterHistoryPoints(
  cluster: ApiDefectClusterReadModel,
  fallbackStatus: ResultStatus
): TestCaseHistoryPoint[] {
  const results = cluster.results ?? [];
  if (results.length === 0) {
    return [
      {
        launchId: cluster.lastSeenLaunchId ?? "",
        launchName: defectsText.defectCluster,
        resultUuid: cluster.id,
        startedAt: cluster.lastSeenAt,
        status: fallbackStatus,
        duration: "n/a",
        retry: false,
        flaky: cluster.lifecycleState === "recurring",
        attempt: 1
      }
    ];
  }

  return results.map((result, index) => ({
    launchId: result.launchId,
    launchName: result.launchName,
    resultUuid: result.resultUuid,
    testCaseId: result.testId,
    startedAt: result.launchCreatedAt,
    status: result.status,
    duration: "n/a",
    retry: false,
    flaky: cluster.lifecycleState === "recurring",
    attempt: index + 1
  }));
}

function mapSeverity(value: string | undefined): TestResult["severity"] {
  if (value === "critical" || value === "normal" || value === "minor") {
    return value;
  }
  return "normal";
}

function mapLayer(value: string | undefined): TestResult["layer"] {
  if (value === "UI" || value === "API" || value === "E2E") {
    return value;
  }
  return "E2E";
}

function firstLabel(labels: Record<string, string[]>, name: string): string | undefined {
  return labels[name]?.[0];
}

function compact(values: Array<string | undefined>): string[] {
  const compacted = values.filter((value): value is string => value !== undefined && value !== "");
  return compacted.length > 0 ? compacted : [workspaceText.apiLaunch];
}

function formatDateTime(value: string | undefined): string {
  if (value === undefined) {
    return workspaceText.apiRuntime;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}
