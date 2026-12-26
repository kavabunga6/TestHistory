import { formatDurationSeconds } from "../unitFormatters.js";
import { analyticsText } from "../i18n/analyticsText.js";
import { commonText } from "../i18n/commonText.js";
import { locale, noun } from "../i18n/language.js";

import { parseDurationSeconds } from "../resultDuration.js";
import type { ResultStatus, TestResult } from "../m1Workspace.js";
import type { AnalyticsResultSummary, AnalyticsResultsRead } from "./AnalyticsReferenceData.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { resultStatusOrder } from "./resultStatusPresentation.js";

export type AnalyticsStatus = ResultStatus | "unknown";

export type AnalyticsSignal = {
  id: string;
  launchId?: string;
  resultId?: string;
  name: string;
  suite: string;
  owner: string;
  status: AnalyticsStatus;
  duration: string;
};

export function excludePrioritySignals(
  prioritySignals: AnalyticsSignal[],
  slowSignals: AnalyticsSignal[]
): AnalyticsSignal[] {
  const priorityIds = new Set(prioritySignals.map((signal) => signal.id));
  return slowSignals.filter((signal) => !priorityIds.has(signal.id));
}

type StatusMetric = {
  status: AnalyticsStatus;
  count: number;
  percent: string;
};

const statusOrder: AnalyticsStatus[] = [...resultStatusOrder];
const signalLimit = 50;

export function buildAnalyticsModel(results: TestResult[], query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? results.filter((result) => matchesResult(result, normalizedQuery))
    : results;
  const counts = countStatuses(filtered);
  const filteredTotal = filtered.length;
  const passRate =
    filteredTotal > 0 ? `${Math.round((counts.passed / filteredTotal) * 100)}%` : "0%";
  const durations = filtered
    .map((result) => parseDurationSeconds(result.duration))
    .filter((item) => item > 0);
  const averageDuration =
    durations.length > 0
      ? formatDurationSeconds(durations.reduce((sum, item) => sum + item, 0) / durations.length)
      : commonText.noData;
  const prioritySignals = filtered
    .filter((result) => result.status === "failed" || result.status === "broken")
    .sort(
      (left, right) => parseDurationSeconds(right.duration) - parseDurationSeconds(left.duration)
    )
    .slice(0, 6);
  const slowSignals = filtered
    .filter((result) => parseDurationSeconds(result.duration) >= 2)
    .sort(
      (left, right) => parseDurationSeconds(right.duration) - parseDurationSeconds(left.duration)
    )
    .slice(0, 6);
  const flakyCount = filtered.filter((result) => new Set(result.history).size > 1).length;
  const slowCount = filtered.filter((result) => parseDurationSeconds(result.duration) >= 2).length;
  const visibleSignals = filtered
    .slice()
    .sort((left, right) => {
      const riskDelta = statusRiskScore(right.status) - statusRiskScore(left.status);
      return riskDelta !== 0
        ? riskDelta
        : parseDurationSeconds(right.duration) - parseDurationSeconds(left.duration);
    })
    .slice(0, signalLimit);
  const statusMetrics = buildStatusMetrics(counts, filteredTotal);

  return {
    averageDuration,
    counts,
    filteredTotal,
    flakyCount,
    openRisks: counts.failed + counts.broken,
    passRate,
    prioritySignals: prioritySignals.map(localizeSignalDuration),
    slowSignals: slowSignals.map(localizeSignalDuration),
    slowCount,
    statusMetrics,
    total: results.length,
    visibleSignals: visibleSignals.map(localizeSignalDuration)
  };
}

export function buildServerAnalyticsModel(read: AnalyticsResultsRead) {
  const counts = countStatusesFromServer(read.metrics.statusCounters);
  const filteredTotal = read.metrics.matched;
  const statusMetrics = buildStatusMetrics(counts, filteredTotal);
  return {
    averageDuration: formatDurationMilliseconds(read.metrics.averageDurationMs),
    counts,
    filteredTotal,
    flakyCount: read.metrics.flakyCount,
    openRisks: read.metrics.openRisks,
    passRate: filteredTotal > 0 ? `${Math.round((counts.passed / filteredTotal) * 100)}%` : "0%",
    prioritySignals: read.prioritySignals.map(mapServerSignal),
    slowSignals: read.slowSignals.map(mapServerSignal),
    slowCount: read.metrics.slowCount,
    statusMetrics,
    total: read.metrics.total,
    visibleSignals: read.items.map(mapServerSignal)
  };
}

function mapServerSignal(summary: AnalyticsResultSummary): AnalyticsSignal {
  return {
    id: `${summary.launchId}:${summary.uuid}`,
    launchId: summary.launchId,
    resultId: summary.uuid,
    name: summary.name,
    suite: summary.fullName ?? summary.historyId ?? "",
    owner: summary.owner ?? commonText.unassigned,
    status: summary.muted ? "muted" : summary.status,
    duration: formatDurationMilliseconds(summary.durationMs ?? null)
  };
}

function localizeSignalDuration(result: TestResult): TestResult {
  return { ...result, duration: formatResultDuration(result.duration) };
}

function countStatusesFromServer(statusCounters: Record<string, number>) {
  const counts = Object.fromEntries(
    statusOrder.map((status) => [status, statusCounters[status] ?? 0])
  ) as Record<AnalyticsStatus, number>;
  return counts;
}

function buildStatusMetrics(
  counts: Record<AnalyticsStatus, number>,
  total: number
): StatusMetric[] {
  const visibleStatuses = statusOrder.filter(
    (status) => status !== "unknown" || counts.unknown > 0
  );
  return visibleStatuses.map((status) => ({
    count: counts[status],
    percent: total > 0 ? `${Math.round((counts[status] / total) * 100)}%` : "0%",
    status
  }));
}

function matchesResult(result: TestResult, query: string): boolean {
  return [
    result.id,
    result.allureId,
    result.name,
    result.suite,
    result.owner,
    result.status,
    result.severity,
    result.layer,
    result.defect ?? "",
    ...result.tags,
    ...result.issues,
    ...result.testKeys
  ]
    .join(" ")
    .toLowerCase()
    .includes(query);
}

function countStatuses(results: TestResult[]): Record<AnalyticsStatus, number> {
  const counts = statusOrder.reduce(
    (accumulator, status) => {
      accumulator[status] = 0;
      return accumulator;
    },
    {} as Record<AnalyticsStatus, number>
  );

  for (const result of results) {
    counts[result.status] += 1;
  }

  return counts;
}

function statusRiskScore(status: ResultStatus): number {
  switch (status) {
    case "failed":
      return 5;
    case "broken":
      return 4;
    case "muted":
      return 2;
    case "skipped":
      return 1;
    case "unknown":
      return 3;
    case "passed":
      return 0;
  }
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(locale).format(value);
}

export function formatDurationMilliseconds(value: number | null): string {
  if (value === null) return commonText.noData;
  return formatDurationSeconds(value / 1_000);
}

export function formatTrendDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit" }).format(date);
}

export function formatLaunchSeriesCount(value: number): string {
  const unit = noun(value, commonText.launchOne, commonText.launchFew, commonText.launchMany);
  return analyticsText.last(value, unit);
}
