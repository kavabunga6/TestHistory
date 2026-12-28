import { uiTerms } from "../i18n/interfaceTerms.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { qualityText } from "../i18n/qualityText.js";
import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import { ChartNoAxesCombined } from "lucide-react";
import { useId, useState } from "react";
import { formatCount } from "./AnalyticsReferenceModel.js";
import { formatted } from "./qualityMetrics.js";
import type { BoardWidgetConfig } from "./WidgetSettings.js";
import type { CoverageOptions } from "./useAutomationCoverage.js";

type Point = AutomationCoverageReadModel["series"][number];

function day(point: Point, full = false) {
  const [year, month, date] = point.date.split("-");
  return [date, month, ...(full ? [year] : [])].join(".");
}

function rate(point: Point) {
  return point.partial || !point.total ? null : (point.linked / point.total) * 100;
}

function describe(point: Point) {
  if (point.partial) return qualityText.incompleteHistory;
  if (!point.total) return qualityText.noManualTestCases;
  return (
    formatCount(point.linked) +
    (" " + commonText.of + " ") +
    formatCount(point.total) +
    (" " + commonText.withAutomationLowercase)
  );
}

export function CoverageDelta({ series }: { series: Point[] }) {
  const first = series[0],
    last = series.at(-1);
  if (!first || !last) return null;
  const start = rate(first),
    end = rate(last);
  if (start === null || end === null) return null;
  const delta = Math.round((end - start) * 10) / 10;
  return (
    <span className={"quality-change " + (delta > 0 ? "gain" : delta < 0 ? "loss" : "")}>
      {delta > 0 ? "+" : ""}
      {delta.toLocaleString(locale)} {qualityText.ppSince} {day(first)}
    </span>
  );
}

export function CoverageTrend({
  data,
  config,
  onDays
}: {
  data: AutomationCoverageReadModel;
  config: BoardWidgetConfig;
  onDays: (days: CoverageOptions["days"]) => void;
}) {
  const { series } = data;
  const [focus, setFocus] = useState<number>();
  const [hover, setHover] = useState<number>();
  const id = useId();
  const last = series.length - 1;
  const active = Math.min(hover ?? focus ?? last, last);
  const point = series[active]!;
  const x = (index: number) => (index * 100) / last;
  const values = series.map(rate);
  // A step changes on the day the link is edited. Never join dates with missing evidence.
  const paths: { start: number; line: string }[] = [];
  values.forEach((value, i) => {
    if (value === null) return;
    if (values[i - 1] == null) paths.push({ start: i, line: "M " + x(i) + " " + (100 - value) });
    else {
      const current = paths.at(-1)!;
      current.line +=
        config.value("curve") === "line"
          ? " L " + x(i) + " " + (100 - value)
          : " H " + x(i) + " V " + (100 - value);
    }
  });
  const pointRate = rate(point);
  return (
    <section className="board-panel quality-chart coverage-trend">
      <div className="board-section-head">
        <h2>
          <ChartNoAxesCombined aria-hidden size={18} />
          <span>{config.title}</span>
          {config.settings}
        </h2>
        <div className="boards-switch" role="group" aria-label={qualityText.coveragePeriod}>
          {([7, 30, 90] as const).map((days) => (
            <button
              type="button"
              key={days}
              aria-pressed={data.days === days}
              onClick={() => onDays(days)}
            >
              {days} {commonText.daysMany}
            </button>
          ))}
        </div>
      </div>
      {!paths.length ? (
        <div className="quality-single">{qualityText.noCoverageDataPeriod}</div>
      ) : (
        <div className="quality-plot coverage-plot">
          {[0, 25, 50, 75, 100].map((tick) => (
            <span key={tick} className="quality-gridline" style={{ top: 100 - tick + "%" }}>
              <span>{tick}%</span>
            </span>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity=".22" />
                <stop offset="100%" stopColor="currentColor" stopOpacity=".025" />
              </linearGradient>
            </defs>
            {paths.map(({ start, line }) => (
              <g key={start}>
                <path d={line + " V 100 H " + x(start) + " Z"} fill={"url(#" + id + ")"} />
                <path
                  d={line}
                  fill="none"
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}
          </svg>
          {values.map(
            (value, i) =>
              value !== null &&
              (i === last ||
                values[i - 1] == null ||
                values[i + 1] == null ||
                series.length === 7) && (
                <i
                  key={i}
                  className="quality-dot"
                  style={{ left: x(i) + "%", top: 100 - value + "%" }}
                />
              )
          )}
          {[0, 1, 2, 3, 4].map((tick) => {
            const index = Math.round((last * tick) / 4);
            return (
              <span
                key={tick}
                className={"quality-tick" + (tick % 2 ? " short-hide" : "")}
                style={{ left: x(index) + "%" }}
              >
                {day(series[index]!)}
              </span>
            );
          })}
          <span
            className="coverage-cursor"
            aria-hidden
            data-active="true"
            style={{ left: x(active) + "%" }}
          >
            {pointRate !== null && (
              <i className="quality-dot" style={{ top: 100 - pointRate + "%" }} />
            )}
          </span>
          <input
            type="range"
            min={0}
            max={last}
            value={active}
            aria-label={qualityText.coverageChartDate}
            aria-valuetext={
              day(point, true) + ", " + describe(point) + ", " + formatted(pointRate, "rate")
            }
            onChange={(event) => {
              setHover(undefined);
              setFocus(Number(event.target.value));
            }}
            onPointerMove={(event) => {
              if (event.pointerType !== "mouse" || event.buttons) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              setHover(
                Math.max(0, Math.round(((event.clientX - bounds.left) / bounds.width) * last))
              );
            }}
            onPointerLeave={() => setHover(undefined)}
            onKeyDown={() => setHover(undefined)}
          />
        </div>
      )}
      <footer className="quality-focus">
        <span>
          {day(point, true)} · {uiTerms.utc}
        </span>
        <span>{describe(point)}</span>
        <strong>{formatted(pointRate, "rate")}</strong>
      </footer>
    </section>
  );
}
