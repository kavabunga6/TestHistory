import {
  ArrowUpRight,
  GitCompareArrows,
  Timer,
  TriangleAlert,
  type LucideIcon
} from "lucide-react";
import type { ReactNode } from "react";
import type { LaunchListItem } from "../m1Workspace.js";
import { loadLaunchDurationChart } from "./LaunchDurationChartData.js";
import { loadLaunchErrorSummary } from "./LaunchErrorSummaryData.js";
import { formatDurationSeconds } from "./LaunchesReferenceFormatters.js";
import { getLaunchTotal } from "./LaunchesReferenceModel.js";
import { branchHistory, useOverviewRead } from "./LaunchesReferenceOverviewData.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";

export type OpenLaunchSection = (
  tab: "errors" | "charts" | "comparison",
  baselineId?: string
) => void;

function rate(launch: LaunchListItem) {
  return (100 * launch.counters.passed) / getLaunchTotal(launch);
}

function Metric({
  icon: Icon,
  label,
  value,
  note,
  onOpen,
  children,
  title
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  note: string;
  onOpen: () => void;
  children?: ReactNode;
  title?: string | undefined;
}) {
  return (
    <button type="button" onClick={onOpen} title={title}>
      <span className="launch-metric-label">
        <Icon aria-hidden="true" size={16} />
        {label}
      </span>
      <ArrowUpRight aria-hidden="true" size={16} />
      <span className="launch-metric-value">
        {value}
        {children}
      </span>
      <small>{note}</small>
    </button>
  );
}

export function OverviewDiagnostics({
  launch,
  launches,
  onOpen
}: {
  launch: LaunchListItem;
  launches: LaunchListItem[];
  onOpen: OpenLaunchSection;
}) {
  const total = getLaunchTotal(launch);
  const problems = launch.counters.failed + launch.counters.broken;
  const errors = useOverviewRead(launch, loadLaunchErrorSummary, problems > 0);
  const duration = useOverviewRead(launch, loadLaunchDurationChart, total > 0);
  const average = duration.data?.averageDurationMs;
  const measured = duration.data?.measuredResults ?? 0;
  const slow = duration.data?.buckets.slice(3).reduce((sum, bucket) => sum + bucket.count, 0) ?? 0;
  const previous = branchHistory(launch, launches);
  const baseline = previous.at(-1);
  const delta = baseline ? Math.round((rate(launch) - rate(baseline)) * 10) / 10 : 0;
  const series = baseline ? [...previous, launch] : [];
  const repeated = errors.data?.groups.filter((group) => group.failed + group.broken > 1).length;
  const count = (value: number) => value.toLocaleString("ru-RU");

  return (
    <div className="launch-overview-diagnostics" role="group" aria-label="Диагностика запуска">
      <Metric
        icon={TriangleAlert}
        label="Группы ошибок"
        value={
          errors.loading ? "…" : errors.data ? count(errors.data.totalGroups) : problems ? "—" : "0"
        }
        note={
          errors.error
            ? "Открыть подробный отчёт"
            : errors.data && errors.data.totalGroups === errors.data.groups.length && repeated
              ? "Групп с повторами · " + count(repeated)
              : problems
                ? "Проблемных результатов · " + count(problems)
                : "Нет падений и сбоев"
        }
        onOpen={() => onOpen("errors")}
      />
      <Metric
        icon={Timer}
        label="Среднее время теста"
        value={
          duration.loading
            ? "…"
            : measured && average != null
              ? formatResultDuration(formatDurationSeconds(average / 1000))
              : "—"
        }
        note={
          duration.error
            ? "Открыть графики"
            : duration.loading
              ? "Загрузка данных…"
              : measured
                ? "От 10 с · " + count(slow) + " из " + count(measured)
                : "Нет замеров"
        }
        onOpen={() => onOpen("charts")}
      />
      <Metric
        icon={GitCompareArrows}
        label={baseline ? "Успешность в ветке" : "Сравнение запусков"}
        value={
          baseline ? (
            <strong data-change={delta < 0 ? "down" : delta > 0 ? "up" : "flat"}>
              {delta > 0 ? "+" : ""}
              {delta.toLocaleString("ru-RU")} п. п.
            </strong>
          ) : (
            "Сравнить"
          )
        }
        note={
          baseline
            ? Math.round(rate(baseline)) +
              "% → " +
              Math.round(rate(launch)) +
              "% · " +
              (baseline.build ? "к сборке " + baseline.build : "к запуску " + baseline.name)
            : "Выбрать другой запуск"
        }
        title={
          baseline
            ? [
                launch.branch,
                ...series.map((item) => item.name + " · " + Math.round(rate(item)) + "%")
              ].join("\n")
            : undefined
        }
        onOpen={() => onOpen("comparison", baseline?.id)}
      >
        {baseline && (
          <svg viewBox="0 0 90 30" width="90" height="30" aria-hidden="true">
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              points={series
                .map(
                  (item, i) => 4 + (i * 82) / (series.length - 1) + "," + (27 - rate(item) * 0.24)
                )
                .join(" ")}
            />
            {series.map((item, i) => (
              <circle
                key={item.id}
                cx={4 + (i * 82) / (series.length - 1)}
                cy={27 - rate(item) * 0.24}
                r={i === series.length - 1 ? 3.5 : 2.5}
                fill="currentColor"
              />
            ))}
          </svg>
        )}
      </Metric>
    </div>
  );
}
