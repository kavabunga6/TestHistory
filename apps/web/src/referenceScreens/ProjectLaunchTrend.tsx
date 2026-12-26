import { commonText } from "../i18n/commonText.js";
import { qualityText } from "../i18n/qualityText.js";
import { formatResultCount } from "../localizedCounts.js";
import { BarChart3, RefreshCw } from "lucide-react";

import { getHashFromRoute } from "../workspaceRouting.js";
import {
  formatDurationMilliseconds,
  formatLaunchSeriesCount,
  formatTrendDate
} from "./AnalyticsReferenceModel.js";
import type { useProjectLaunchTrend } from "./useProjectLaunchTrend.js";

import "./ProjectLaunchTrend.css";

type Trend = ReturnType<typeof useProjectLaunchTrend>;

export function ProjectLaunchTrend({ trend }: { trend: Trend }) {
  if (trend.status === "idle") return null;
  const points = trend.read?.series.slice(-12) ?? [];
  const latest = points.at(-1);
  const previous = points.at(-2);
  const latestPercent =
    latest?.metrics.passRate == null ? null : Math.round(latest.metrics.passRate * 100);
  const change =
    latest?.metrics.passRate != null && previous?.metrics.passRate != null
      ? Math.round((latest.metrics.passRate - previous.metrics.passRate) * 100)
      : null;

  return (
    <section
      aria-label={qualityText.projectLaunchTrends}
      className="project-launch-trend analytics-reference-trend"
    >
      <header className="project-launch-trend__heading">
        <div className="project-launch-trend__title">
          <BarChart3 aria-hidden="true" size={17} />
          <div>
            <h2>{qualityText.launchTrends}</h2>
            <span>
              {trend.status === "ready"
                ? points.length === 0
                  ? qualityText.noLaunchesResultsYet
                  : points.length === 1
                    ? qualityText.oneLaunchWithResults
                    : qualityText.withResults(formatLaunchSeriesCount(points.length))
                : qualityText.entireProjectLaunchPassRate}
            </span>
          </div>
        </div>
      </header>

      {trend.status === "loading" ? (
        <div className="project-launch-trend__state" role="status">
          {qualityText.loadingLaunchTrends}
        </div>
      ) : trend.status === "error" ? (
        <div className="project-launch-trend__state is-error" role="alert">
          <span>{qualityText.couldntLoadProjectTrends}</span>
          <button onClick={trend.retry} type="button">
            <RefreshCw aria-hidden="true" size={14} /> {commonText.retry}
          </button>
        </div>
      ) : trend.status === "denied" ? (
        <div className="project-launch-trend__state" role="status">
          {qualityText.youNeedAnalyticsPermissionsView}
        </div>
      ) : points.length === 0 ? (
        <div className="project-launch-trend__state" role="status">
          {qualityText.trendsWillAppearOnceResults}
        </div>
      ) : points.length === 1 ? (
        <div className="project-launch-trend__single">
          <strong className={rateTone(latestPercent)}>
            {latestPercent === null ? "—" : `${latestPercent}%`}
          </strong>
          <div>
            <a href={getHashFromRoute({ mode: "launch", launchId: latest!.id })}>{latest?.name}</a>
            <span>
              {formatResultCount(latest?.metrics.count ?? 0)}{" "}
              {qualityText.comparisonAvailableAfterNextLaunch}
            </span>
          </div>
        </div>
      ) : (
        <>
          <nav aria-label={qualityText.launchesOverTime} className="project-launch-trend__chart">
            {points.map((point) => {
              const rate = point.metrics.passRate;
              const percent = rate === null ? null : Math.round(rate * 100);
              return (
                <a
                  aria-label={`${point.name}, ${formatTrendDate(point.createdAt)}: ${percent === null ? qualityText.noPassRateData : qualityText.passRate(percent)}, ${formatResultCount(point.metrics.count)}`}
                  className="project-launch-trend__point"
                  href={getHashFromRoute({ mode: "launch", launchId: point.id })}
                  key={point.id}
                  title={point.name}
                >
                  <span className="project-launch-trend__rate">
                    {percent === null ? "—" : `${percent}%`}
                  </span>
                  <span className="project-launch-trend__track">
                    {percent === null ? null : (
                      <span
                        className={rateTone(percent)}
                        style={{ height: `${Math.max(percent, 2)}%` }}
                      />
                    )}
                  </span>
                  <span className="project-launch-trend__name">{point.name}</span>
                  <span className="project-launch-trend__date">
                    {formatTrendDate(point.createdAt)}
                  </span>
                </a>
              );
            })}
          </nav>
          <footer className="project-launch-trend__footer">
            <span>
              {qualityText.latestLaunchLabel}{" "}
              <strong>{latestPercent === null ? "—" : `${latestPercent}%`}</strong>
            </span>
            {change !== null ? (
              <span className={change > 0 ? "is-better" : change < 0 ? "is-worse" : ""}>
                {change > 0 ? "+" : ""}
                {change} {qualityText.ppVsPrevious}
              </span>
            ) : null}
            {trend.read ? (
              <span className="project-launch-trend__durations">
                {qualityText.median} {formatDurationMilliseconds(trend.read.metrics.p50DurationMs)}{" "}
                {qualityText.value95thPercentile}{" "}
                {formatDurationMilliseconds(trend.read.metrics.p95DurationMs)} ·{" "}
                {formatResultCount(trend.read.metrics.count)}
              </span>
            ) : null}
          </footer>
        </>
      )}
    </section>
  );
}

function rateTone(percent: number | null): string {
  return percent === null
    ? "is-unknown"
    : percent < 50
      ? "is-low"
      : percent < 80
        ? "is-mid"
        : "is-high";
}
