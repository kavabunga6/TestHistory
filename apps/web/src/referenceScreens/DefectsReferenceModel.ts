import { defectsText } from "../i18n/defectsText.js";
import { locale } from "../i18n/language.js";
import { filterRecordsByQuery } from "../analyticsQuery.js";
import type { TestResult } from "../m1Workspace.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";
import { getHashFromRoute } from "../workspaceRouting.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";

export type DefectStatus = "open" | "closed";
export type DefectStatusFilter = "all" | DefectStatus | "quarantined";

export type DefectSummary = {
  id: string;
  title: string;
  results: TestResult[];
  testCaseCount: number;
  affectedTestIds: string[];
  tags: string[];
  owners: string[];
  links: string[];
  quarantine?: NonNullable<TestResult["defectMute"]>;
  status: DefectStatus;
};

export type DefectReferenceLink = {
  href: string;
  id: string;
  label: string;
  copyId?: boolean;
};

export type DefectResultLink = {
  duration: string;
  href: string;
  id: string;
  launchName: string;
  startedAt: string;
  name: string;
  owner: string | undefined;
  status: TestResult["status"];
  tags: string[];
};

export function buildDefectSummaries(results: TestResult[]): DefectSummary[] {
  const groups = new Map<string, TestResult[]>();

  for (const result of results) {
    if (result.defect === undefined || result.defect.trim().length === 0) {
      continue;
    }

    groups.set(result.defect, [...(groups.get(result.defect) ?? []), result]);
  }

  return [...groups.entries()]
    .map(([id, groupedResults]) => {
      const cluster = groupedResults.find((result) => result.id === id && result.defectStatus);
      const affectedTestIds = uniqueValues(groupedResults.flatMap((result) => result.testKeys));
      const quarantine = groupedResults.find(
        (result) => result.defectMute !== undefined
      )?.defectMute;
      const hasActiveFailure = groupedResults.some(
        (result) => result.status === "failed" || result.status === "broken"
      );
      const status: DefectStatus =
        cluster?.defectStatus ??
        groupedResults.find((result) => result.defectStatus)?.defectStatus ??
        (hasActiveFailure ? "open" : "closed");
      const base = {
        id,
        title: cluster?.name ?? groupedResults[0]?.name ?? id,
        results: groupedResults,
        testCaseCount:
          affectedTestIds.length || new Set(groupedResults.map((result) => result.id)).size,
        affectedTestIds,
        tags: uniqueValues(groupedResults.flatMap((result) => result.tags)),
        owners: uniqueValues(groupedResults.map((result) => result.owner)),
        links: uniqueValues(
          groupedResults.flatMap((result) => [...result.issues, ...result.links])
        ),
        status
      };

      return quarantine === undefined ? base : { ...base, quarantine };
    })
    .sort((left, right) => {
      const statusOrder = { open: 0, closed: 1 } satisfies Record<DefectStatus, number>;
      return (
        statusOrder[left.status] - statusOrder[right.status] || left.id.localeCompare(right.id)
      );
    });
}

export function filterDefects(
  defects: DefectSummary[],
  query: string,
  statusFilter: DefectStatusFilter
): DefectSummary[] {
  const normalizedQuery = query.trim().toLowerCase();
  const statusMatchedDefects = defects.filter((defect) =>
    matchesDefectStatusFilter(defect, statusFilter)
  );

  if (normalizedQuery.length > 0 && isLikelyThqlQuery(query)) {
    try {
      return filterRecordsByQuery(statusMatchedDefects, query, toDefectSearchRecord);
    } catch {
      return [];
    }
  }

  return statusMatchedDefects.filter((defect) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [
        defect.id,
        defect.title,
        defect.status,
        formatDefectStatus(defect.status),
        ...defect.tags,
        ...defect.owners,
        ...defect.links,
        ...defect.affectedTestIds,
        ...defect.results.map((result) => result.name)
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);

    return matchesQuery;
  });
}

function matchesDefectStatusFilter(defect: DefectSummary, statusFilter: DefectStatusFilter) {
  return (
    statusFilter === "all" ||
    (statusFilter === "quarantined"
      ? defect.quarantine !== undefined
      : defect.status === statusFilter)
  );
}

function toDefectSearchRecord(defect: DefectSummary) {
  return {
    id: defect.id,
    link: defect.links,
    owner: defect.owners,
    quarantined: defect.quarantine !== undefined,
    status: defect.status,
    tag: defect.tags,
    tags: defect.tags,
    testcasecount: defect.testCaseCount,
    title: defect.title
  };
}

export function getDefectDetails(defect: DefectSummary) {
  const cluster = defect.results.find((result) => result.id === defect.id);
  const description = cluster?.description?.trim();
  const { firstSeen, lastSeen } = cluster?.defectSummary ?? {};
  const linkedResults = collectResultLinks(defect);
  const firstResult = linkedResults[0];
  const launches = collectLaunchLinks(defect);
  const testCases = defect.affectedTestIds.map(testCaseLink);
  const linkedTestResults = defect.results.filter((result) => result.defectStatus === undefined);
  const owners = uniqueValues(linkedTestResults.map((result) => result.owner)).filter(
    (owner) => owner !== "Unassigned"
  );
  const severityOrder = { critical: 0, normal: 1, minor: 2 } as const;
  const highestSeverity = [...linkedTestResults].sort(
    (left, right) => severityOrder[left.severity] - severityOrder[right.severity]
  )[0]?.severity;
  const diagnostic = defect.results
    .find(
      (result) =>
        (result.status === "failed" || result.status === "broken") && result.trace?.message.trim()
    )
    ?.trace?.message.trim();
  return {
    description,
    firstSeen,
    lastSeen,
    linkedResults,
    firstResult,
    launches,
    testCases,
    owners,
    highestSeverity,
    diagnostic
  };
}

function testCaseLink(id: string): DefectReferenceLink {
  const label = shortKey(id);
  return {
    href: getHashFromRoute({ mode: "case", testCaseId: id, testCaseTab: "overview" }),
    id,
    label,
    copyId: label !== id
  };
}

function collectLaunchLinks(defect: DefectSummary): DefectReferenceLink[] {
  const launches = new Map<string, string>();

  for (const result of defect.results) {
    const candidates = [
      result.historyCompare?.to,
      result.historyCompare?.from,
      ...(result.historyPoints ?? [])
    ];
    for (const candidate of candidates) {
      if (
        candidate?.launchId !== undefined &&
        candidate.launchId.trim().length > 0 &&
        candidate.launchName.trim().length > 0
      ) {
        launches.set(candidate.launchId, candidate.launchName);
      }
    }
  }

  return [...launches].map(([id, label]) => ({
    href: getHashFromRoute({ launchId: id, mode: "launch" }),
    id,
    label
  }));
}

function collectResultLinks(defect: DefectSummary): DefectResultLink[] {
  const results = new Map<string, DefectResultLink>();

  for (const result of defect.results) {
    // The API cluster's synthetic tags describe its lifecycle and signature.
    const tags = result.id === defect.id && result.defectStatus ? [] : uniqueValues(result.tags);
    for (const point of result.historyPoints ?? []) {
      if (point.launchId.trim().length === 0 || point.resultUuid.trim().length === 0) {
        continue;
      }

      const id = `${point.launchId}:${point.resultUuid}`;
      results.set(id, {
        duration: formatResultDuration(point.duration),
        startedAt: point.startedAt,
        href: getHashFromRoute({
          launchId: point.launchId,
          mode: "launch",
          resultId: point.resultUuid,
          resultTab: "overview"
        }),
        id,
        launchName: point.launchName,
        name: result.name,
        owner: result.owner === "Unassigned" ? undefined : result.owner,
        status: point.status,
        tags
      });
    }
  }

  return [...results.values()];
}

export function shortKey(value: string) {
  return /^[a-f0-9]{24,}$/i.test(value) ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
}

export function formatDefectId(id: string): string {
  const normalizedId = id.replace(/^defect:/i, "");
  return normalizedId.length > 12 ? `${normalizedId.slice(0, 8)}…` : normalizedId;
}

function uniqueValues(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function formatDefectStatus(status: DefectStatus): string {
  return status === "closed" ? defectsText.closed : defectsText.open;
}

export function formatCount(count: number): string {
  return count.toLocaleString(locale);
}
