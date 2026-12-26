import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchOverviewText } from "../i18n/launchOverviewText.js";
import { locale } from "../i18n/language.js";
import type { LaunchDurationChartReadModel } from "@testhistory/contracts";
import { useEffect, useState } from "react";
import type { LaunchListItem, ResultStatus } from "../m1Workspace.js";
import { formatDurationSeconds } from "../unitFormatters.js";
import { analyticsStatusOrder } from "./LaunchesReferenceModel.js";
import { loadLaunchDurationChart } from "./LaunchDurationChartData.js";

export function ChartsTab({ launch }: { launch: LaunchListItem }) {
  const [chart, setChart] = useState<LaunchDurationChartReadModel | undefined>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setChart(undefined);
    setError(false);
    void loadLaunchDurationChart(launch.id, controller.signal)
      .then((nextChart) => {
        if (!controller.signal.aborted) {
          setChart(nextChart);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
        }
      });
    return () => controller.abort();
  }, [launch.id, retry]);

  return (
    <DurationChartContent
      chart={chart}
      error={error}
      onRetry={() => setRetry((value) => value + 1)}
    />
  );
}

export function DurationChartContent({
  chart,
  error = false,
  onRetry
}: {
  chart?: LaunchDurationChartReadModel | undefined;
  error?: boolean | undefined;
  onRetry?: (() => void) | undefined;
}) {
  const buckets = chart?.buckets ?? [];
  const maxCount = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const axisMaxCount = getDurationAxisMax(maxCount);
  const yAxisTicks = buildDurationAxisTicks(axisMaxCount);
  const averageDuration =
    chart?.averageDurationMs === null || chart === undefined
      ? commonText.noDataLowercase
      : formatDurationSeconds(chart.averageDurationMs / 1_000, "padded");
  const measured = chart?.measuredResults ?? 0;
  const dominantBucket = buckets.reduce<(typeof buckets)[number] | undefined>(
    (selected, bucket) =>
      selected === undefined || bucket.count > selected.count ? bucket : selected,
    undefined
  );
  const fasterThanSecond = buckets.slice(0, 2).reduce((sum, bucket) => sum + bucket.count, 0);
  const slowerThanTenSeconds = buckets.slice(3).reduce((sum, bucket) => sum + bucket.count, 0);
  const scope =
    chart === undefined
      ? launchOverviewText.dataEntireLaunch
      : chart.measuredResults === chart.totalResults
        ? launchOverviewText.entireLaunchResults(chart.totalResults)
        : launchOverviewText.entireLaunchDurationRecordedResults(
            chart.measuredResults,
            chart.totalResults
          );

  return (
    <div className="launches-reference-chart-page">
      <section className="launches-reference-card launches-reference-chart-card">
        <header className="launches-reference-chart-card-head">
          <div className="launches-reference-chart-card-title">
            <h2>{launchOverviewText.durationDistribution}</h2>
            <p>{scope}</p>
          </div>
          <span>
            {launchOverviewText.launchAverage} <strong>{averageDuration}</strong>
          </span>
        </header>
        {chart !== undefined && chart.measuredResults > 0 ? (
          <>
            <div className="launches-reference-chart-wrap">
              <div className="launches-reference-chart-y-axis" aria-hidden="true">
                {[...yAxisTicks].reverse().map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
              <div
                className="launches-reference-chart"
                aria-label={launchOverviewText.durationDistribution}
              >
                {buckets.map((bucket) => (
                  <div
                    aria-label={launchOverviewText.of(
                      formatDurationBucket(bucket.label),
                      bucket.count,
                      measured
                    )}
                    className="launches-reference-chart-column"
                    key={bucket.label}
                    role="group"
                  >
                    <div className="launches-reference-chart-bar">
                      {bucket.count > 0 ? <strong>{bucket.count}</strong> : null}
                      <span
                        className={bucket.count === 0 ? "is-empty" : undefined}
                        style={{
                          height:
                            bucket.count === 0
                              ? "2px"
                              : `${Math.max(10, Math.round((bucket.count / axisMaxCount) * 190))}px`
                        }}
                      />
                    </div>
                    <em>{formatDurationBucket(bucket.label)}</em>
                  </div>
                ))}
              </div>
            </div>
            <p className="launches-reference-chart-scroll-hint">
              {launchOverviewText.scrollChartRightSeeRemaining}
            </p>
          </>
        ) : (
          <div className="launches-reference-centered">
            {error ? (
              <span>
                {launchOverviewText.couldntLoadTheChart}{" "}
                {onRetry !== undefined ? (
                  <button
                    className="launches-reference-chart-retry"
                    type="button"
                    onClick={onRetry}
                  >
                    {commonText.retry}
                  </button>
                ) : null}
              </span>
            ) : chart === undefined ? (
              launchOverviewText.loadingDataEntireLaunch
            ) : (
              launchOverviewText.noResultDurationsAvailable
            )}
          </div>
        )}
        {chart !== undefined && chart.measuredResults > 0 ? (
          <div
            className="launches-reference-chart-insights"
            aria-label={launchOverviewText.keyDurationMetrics}
          >
            <div>
              <small>{launchOverviewText.mostCommonRange}</small>
              <strong>{formatDurationBucket(dominantBucket?.label ?? "")}</strong>
              <span>
                {dominantBucket?.count ?? 0} {commonText.of} {measured}{" "}
                {launchOverviewText.measured}
              </span>
            </div>
            <div>
              <small>{launchOverviewText.under1S}</small>
              <strong>{fasterThanSecond.toLocaleString(locale)}</strong>
              <span>
                {formatMeasuredPercent(fasterThanSecond, measured)} {launchOverviewText.measured}
              </span>
            </div>
            <div>
              <small>{launchOverviewText.value10SOrLonger}</small>
              <strong>{slowerThanTenSeconds.toLocaleString(locale)}</strong>
              <span>
                {formatMeasuredPercent(slowerThanTenSeconds, measured)}{" "}
                {launchOverviewText.measured}
              </span>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function formatMeasuredPercent(count: number, total: number) {
  return total === 0 ? "0%" : `${Math.round((count / total) * 100)}%`;
}

function formatDurationBucket(label: string) {
  return (
    (
      {
        "<100ms": launchOverviewText.value100Ms,
        "100ms-1s": launchOverviewText.value100Ms1S,
        "1s-10s": launchOverviewText.value110S,
        "10s-1m": launchOverviewText.value10S1Min,
        "1m-5m": launchOverviewText.value15Min,
        "5m-30m": launchOverviewText.value530Min,
        "30m-1h": launchOverviewText.value30Min1H,
        "1h+": launchOverviewText.value1H
      } as Record<string, string>
    )[label] ?? label
  );
}

function getDurationAxisMax(maxCount: number) {
  if (maxCount <= 10) {
    return 10;
  }

  if (maxCount <= 50) {
    return Math.ceil(maxCount / 5) * 5;
  }

  return Math.ceil(maxCount / 10) * 10;
}

function buildDurationAxisTicks(maxCount: number) {
  const step = maxCount <= 10 ? 2 : maxCount <= 50 ? 5 : 10;
  const ticks: number[] = [];
  for (let tick = 0; tick <= maxCount; tick += step) {
    ticks.push(tick);
  }
  return ticks;
}

export function LaunchProgressBar({
  counters,
  total,
  onStatusClick
}: {
  counters: Record<ResultStatus, number>;
  total: number;
  onStatusClick?: ((status: ResultStatus) => void) | undefined;
}) {
  const visibleStatuses = analyticsStatusOrder.filter((status) => counters[status] > 0);
  const legendLabels: Record<ResultStatus, string> = {
    broken: launchOverviewText.broken,
    failed: launchOverviewText.failed,
    muted: commonText.quarantined,
    passed: launchCommonText.passed,
    skipped: launchOverviewText.skipped,
    unknown: launchOverviewText.unknown
  };

  return (
    <div className="launches-reference-progress-wrap">
      {total > 0 && (
        <div className="launches-reference-progress-summary">
          <strong>
            {Math.round((counters.passed / total) * 100)}
            {launchOverviewText.passed}
          </strong>
          <span>
            {commonText.resultsCount} {total.toLocaleString(locale)}
          </span>
        </div>
      )}
      <div className="launches-reference-progress">
        {visibleStatuses.map((status) => {
          const value = counters[status];
          const count = value.toLocaleString(locale);
          const hint = `${legendLabels[status]}: ${count}${onStatusClick ? launchOverviewText.openFilteredResults : ""}`;
          const segmentProps = {
            className: `is-${status}`,
            style: { flexBasis: 0, flexGrow: value },
            title: hint
          };

          return onStatusClick ? (
            <button
              {...segmentProps}
              key={status}
              type="button"
              aria-label={launchOverviewText.showResults(legendLabels[status], count)}
              onClick={() => onStatusClick(status)}
            >
              <span className="launches-reference-progress-count">{count}</span>
            </button>
          ) : (
            <span {...segmentProps} key={status} aria-label={`${legendLabels[status]}: ${count}`}>
              <span className="launches-reference-progress-count">{count}</span>
            </span>
          );
        })}
        {total === 0 ? (
          <span className="launches-reference-progress-empty">
            {launchOverviewText.noResultsYet}
          </span>
        ) : null}
      </div>
    </div>
  );
}
