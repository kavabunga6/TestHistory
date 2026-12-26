import { locale } from "../i18n/language.js";
import type { ProjectLaunchTrendRead } from "./useProjectLaunchTrend.js";
import { formatCount, formatDurationMilliseconds } from "./AnalyticsReferenceModel.js";
import { getHashFromRoute } from "../workspaceRouting.js";

export type LaunchPoint = ProjectLaunchTrendRead["result"]["series"][number];
export type ChartMode = "rate" | "issues" | "duration";
export const statuses = ["passed", "failed", "broken", "skipped", "unknown"] as const;
export type Status = (typeof statuses)[number];
export const issueQuery = 'status in ["failed", "broken"]';
const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

export function getCounts(point: LaunchPoint) {
  const { statusCounters: counts, count } = point.metrics;
  if (
    !counts ||
    statuses.some(
      (status) => !Number.isSafeInteger(counts[status] ?? 0) || (counts[status] ?? 0) < 0
    )
  )
    return null;
  const totals = {
    passed: counts.passed ?? 0,
    failed: counts.failed ?? 0,
    broken: counts.broken ?? 0,
    skipped: counts.skipped ?? 0,
    unknown: counts.unknown ?? 0
  };
  return statuses.reduce((n, k) => n + totals[k], 0) === count ? totals : null;
}

export function projectSlice(points: LaunchPoint[], branch: string, limit: number) {
  const launches = points.filter((point) => !branch || point.branch === branch).slice(-limit);
  const counts = { passed: 0, failed: 0, broken: 0, skipped: 0, unknown: 0 };
  let complete = launches.length > 0;
  let count = 0;
  let withIssues = 0;
  for (const point of launches) {
    count += point.metrics.count;
    const values = getCounts(point);
    if (!values) {
      complete = false;
      continue;
    }
    for (const status of statuses) counts[status] += values[status];
    if (values.failed + values.broken > 0) withIssues++;
  }
  return {
    launches,
    count,
    counts: complete ? counts : null,
    withIssues: complete ? withIssues : null
  };
}

export function pointValue(point: LaunchPoint, mode: ChartMode) {
  const { passRate, p95DurationMs } = point.metrics;
  if (mode === "duration") return p95DurationMs ?? null;
  if (mode === "rate") return passRate === null ? null : passRate * 100;
  const counts = getCounts(point);
  return counts ? counts.failed + counts.broken : null;
}

export function formatted(value: number | null, mode: ChartMode) {
  if (value == null) return "—";
  if (mode === "duration") return formatDurationMilliseconds(value);
  if (mode === "rate") {
    if (value > 0 && value < 0.05) return "<0,1%";
    if (value >= 99.95 && value < 100) return ">99,9%";
    return decimal.format(value) + "%";
  }
  return formatCount(value);
}

export function launchHref(launchId: string, launchQuery?: string) {
  return getHashFromRoute({
    mode: "launch",
    launchId,
    ...(launchQuery ? { launchTab: "results", launchQuery } : {})
  });
}

export function qualityLaunchHref(launchId: string, thql: string, issuesOnly = false) {
  // Launch search accepts result fields, not launch/project metadata.
  const filter = thql.trim();
  const fields = filter.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "");
  const query = issuesOnly ? (filter ? "(" + filter + ") and " : "") + issueQuery : filter;
  return launchHref(
    launchId,
    /\b(?:projectId|launchId)\b/i.test(fields) || query.length > 2000 ? undefined : query
  );
}
