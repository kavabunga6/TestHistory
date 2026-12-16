import type { LaunchDurationChartReadModel } from "@testhistory/contracts";
import { useEffect, useState } from "react";
import type { LaunchListItem, ResultStatus, TestResult } from "../m1Workspace.js";
import { formatDurationSeconds } from "./LaunchesReferenceFormatters.js";
import {
  analyticsStatusOrder,
  collectTimelineRows,
  getPartialStateMessage,
  type LaunchesReferencePartialState
} from "./LaunchesReferenceModel.js";
import { loadLaunchDurationChart } from "./LaunchDurationChartData.js";
import { ReferenceRouteState } from "./LaunchesReferenceRouteState.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";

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
      ? "нет данных"
      : formatResultDuration(formatDurationSeconds(chart.averageDurationMs / 1_000));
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
      ? "Данные по всему запуску"
      : chart.measuredResults === chart.totalResults
        ? `Весь запуск: ${chart.totalResults} результатов`
        : `Весь запуск: длительность указана для ${chart.measuredResults} из ${chart.totalResults} результатов`;

  return (
    <div className="launches-reference-chart-page">
      <section className="launches-reference-card launches-reference-chart-card">
        <header className="launches-reference-chart-card-head">
          <div className="launches-reference-chart-card-title">
            <h2>Распределение по продолжительности</h2>
            <p>{scope}</p>
          </div>
          <span>
            Средняя по запуску <strong>{averageDuration}</strong>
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
                aria-label="Распределение по продолжительности"
              >
                {buckets.map((bucket) => (
                  <div
                    aria-label={`${formatDurationBucket(bucket.label)}: ${bucket.count} из ${measured}`}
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
              Прокрутите график вправо для остальных интервалов →
            </p>
          </>
        ) : (
          <div className="launches-reference-centered">
            {error ? (
              <span>
                Не удалось загрузить график.{" "}
                {onRetry !== undefined ? (
                  <button
                    className="launches-reference-chart-retry"
                    type="button"
                    onClick={onRetry}
                  >
                    Повторить
                  </button>
                ) : null}
              </span>
            ) : chart === undefined ? (
              "Загружаем данные всего запуска…"
            ) : (
              "Нет данных о продолжительности результатов"
            )}
          </div>
        )}
        {chart !== undefined && chart.measuredResults > 0 ? (
          <div
            className="launches-reference-chart-insights"
            aria-label="Ключевые показатели длительности"
          >
            <div>
              <small>Основной интервал</small>
              <strong>{formatDurationBucket(dominantBucket?.label ?? "")}</strong>
              <span>
                {dominantBucket?.count ?? 0} из {measured} измеренных
              </span>
            </div>
            <div>
              <small>Быстрее 1 с</small>
              <strong>{fasterThanSecond.toLocaleString("ru-RU")}</strong>
              <span>{formatMeasuredPercent(fasterThanSecond, measured)} измеренных</span>
            </div>
            <div>
              <small>От 10 с</small>
              <strong>{slowerThanTenSeconds.toLocaleString("ru-RU")}</strong>
              <span>{formatMeasuredPercent(slowerThanTenSeconds, measured)} измеренных</span>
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
        "<100ms": "<100 мс",
        "100ms-1s": "100 мс–1 с",
        "1s-10s": "1–10 с",
        "10s-1m": "10 с–1 мин",
        "1m-5m": "1–5 мин",
        "5m-30m": "5–30 мин",
        "30m-1h": "30 мин–1 ч",
        "1h+": ">1 ч"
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

export function TimelineTab({
  loading,
  onSelectResult,
  partial,
  results,
  selectedResultId
}: {
  loading: boolean;
  onSelectResult: (id: string) => void;
  partial?: LaunchesReferencePartialState | undefined;
  results: TestResult[];
  selectedResultId: string | undefined;
}) {
  const rows = collectTimelineRows(results).slice(0, 24);
  const partialMessage = getPartialStateMessage(
    partial,
    "Временная шкала построена по загруженным результатам. Поздние точки могут появиться после догрузки."
  );

  return (
    <div className="launches-reference-timeline-page">
      <section className="launches-reference-card">
        <h2>Временная шкала</h2>
        {loading ? (
          <ReferenceRouteState
            compact
            kind="loading"
            title="Загружаем временную шкалу"
            text="Показываем доступные события, пока результаты маршрута догружаются."
          />
        ) : null}
        {partialMessage !== undefined ? (
          <ReferenceRouteState
            compact
            kind="partial"
            title="Шкала построена частично"
            text={partialMessage}
          />
        ) : null}
        {rows.length === 0 ? (
          <div className="launches-reference-centered">
            {loading ? "События еще загружаются" : "Нет данных"}
          </div>
        ) : (
          <div className="launches-reference-timeline">
            {rows.map((row, index) => (
              <button
                className={selectedResultId === row.result.id ? "selected" : ""}
                key={`${row.launchId}-${row.resultUuid}-${index}`}
                type="button"
                onClick={() => onSelectResult(row.result.id)}
              >
                <StatusIcon status={row.status} />
                <strong>{row.result.name}</strong>
                <span>{row.startedAt}</span>
                <em>{formatResultDuration(row.duration)}</em>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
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
    broken: "Сломаны",
    failed: "Провалены",
    muted: "В карантине",
    passed: "Успешные",
    skipped: "Пропущены",
    unknown: "Неизвестны"
  };

  return (
    <div className="launches-reference-progress-wrap">
      {total > 0 && (
        <div className="launches-reference-progress-summary">
          <strong>{Math.round((counters.passed / total) * 100)}% успешно</strong>
          <span>Результатов {total.toLocaleString("ru-RU")}</span>
        </div>
      )}
      <div className="launches-reference-progress">
        {visibleStatuses.map((status) => {
          const value = counters[status];
          const count = value.toLocaleString("ru-RU");
          const hint = `${legendLabels[status]}: ${count}${onStatusClick ? ". Открыть отфильтрованные результаты" : ""}`;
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
              aria-label={`Показать результаты: ${legendLabels[status]} ${count}`}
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
          <span className="launches-reference-progress-empty">Результатов пока нет</span>
        ) : null}
      </div>
    </div>
  );
}
