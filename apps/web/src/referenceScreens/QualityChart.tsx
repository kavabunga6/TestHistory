import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { qualityText } from "../i18n/qualityText.js";
import { useEffect, useId, useState } from "react";
import { ArrowUpRight, Activity } from "lucide-react";
import type { QualityView } from "./qualityWidgets.js";
import { formatTrendDate } from "./AnalyticsReferenceModel.js";
import {
  type ChartMode,
  type LaunchPoint,
  formatted,
  pointValue,
  qualityLaunchHref
} from "./qualityMetrics.js";

const measures = [
  { id: "rate", name: commonText.passRate, color: "#365fe9" },
  { id: "issues", name: qualityText.failures, color: "#db4c5d" },
  { id: "duration", name: qualityText.p95Duration, color: "#7954cf" }
] as const;
function deltaLabel(points: LaunchPoint[]) {
  const latest = points.at(-1)?.metrics.passRate;
  const previous = points.at(-2)?.metrics.passRate;
  if (latest == null || previous == null) return null;
  const delta = Math.round((latest - previous) * 1000) / 10;
  return (
    <span className={"quality-change " + (delta > 0 ? "gain" : delta < 0 ? "loss" : "")}>
      {delta > 0 ? "+" : ""}
      {delta.toLocaleString(locale)} {qualityText.ppVsPrevious}
    </span>
  );
}

export function QualityChart({ config, slice: { launches: points }, notice }: QualityView) {
  const preferred = measures.find((m) => m.id === config.value("metric"))?.id ?? "rate";
  const [mode, setMode] = useState<ChartMode>(preferred);
  useEffect(() => setMode(preferred), [preferred]);
  const [focus, setFocus] = useState<string>();
  const id = useId();
  const series = points.map((point) => pointValue(point, mode));
  const peak = Math.max(0, ...series.map((v) => v ?? 0));
  const max = mode === "rate" ? 100 : Math.max(4, Math.ceil(peak / 4) * 4);
  const x = (index: number) => ((index + 0.5) * 100) / series.length;
  const y = (value: number) => 100 - (value * 100) / max;
  const hovered = points.findIndex((p) => p.id === focus);
  const active = hovered < 0 ? points.length - 1 : hovered;
  const selected = points[active];
  const color = measures.find((m) => m.id === mode)!.color;
  const lines: string[][] = [];
  series.forEach((value, i) => {
    if (value === null) return;
    if (series[i - 1] == null) lines.push([]);
    lines.at(-1)!.push(x(i) + "," + y(value));
  });
  const step = Math.ceil(points.length / 6);
  return (
    <section className="board-panel quality-chart" aria-label={config.title}>
      <div className="board-section-head">
        <div className="quality-widget-title">
          <h2>
            <Activity size={18} aria-hidden />
            {config.title}
          </h2>
          {config.settings}
        </div>
        <div role="group" aria-label={qualityText.chartMetric} className="boards-switch">
          {measures.map(({ id, name }) => (
            <button type="button" key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      {notice ? (
        <div className="quality-single" role="status">
          {notice}
        </div>
      ) : points.length === 1 ? (
        <div className="quality-single">
          <strong className="quality-number">{formatted(series[0] ?? null, mode)}</strong>
          <span>
            {config.value("window") === "1"
              ? qualityText.oneLaunchSelectedExpandDate
              : config.thql
                ? qualityText.onlyOneLaunchMatchesFilter
                : qualityText.onlyOneLaunchResultsComparison}
          </span>
        </div>
      ) : series.every((value) => value == null) ? (
        <div className="quality-single">{qualityText.noDataMetricYet}</div>
      ) : (
        <div
          className="quality-plot"
          style={{ color }}
          onMouseLeave={() => setFocus(undefined)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocus(undefined);
          }}
        >
          {[0, 1, 2, 3, 4].map((tick) => (
            <span className="quality-gridline" key={tick} style={{ top: tick * 25 + "%" }}>
              <span>{formatted(((4 - tick) * max) / 4, mode)}</span>
            </span>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={color} stopOpacity="0.015" />
              </linearGradient>
            </defs>
            {lines.map((line, i) => (
              <g key={i}>
                <polygon
                  points={
                    line[0]!.split(",")[0] +
                    ",100 " +
                    line.join(" ") +
                    " " +
                    line.at(-1)!.split(",")[0] +
                    ",100"
                  }
                  fill={"url(#" + id + ")"}
                />
                <polyline
                  points={line.join(" ")}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.6"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </g>
            ))}
          </svg>
          <nav aria-label={qualityText.launchesOverTime} className="quality-hitboxes">
            {points.map((point, i) => {
              const value = series[i] ?? null;
              const date = formatTrendDate(point.createdAt);
              const info = point.name + ", " + date + ", " + formatted(value, mode);
              return (
                <a
                  key={point.id}
                  href={qualityLaunchHref(point.id, config.thql)}
                  aria-label={info}
                  title={info}
                  data-active={active === i}
                  onMouseEnter={() => setFocus(point.id)}
                  onFocus={() => setFocus(point.id)}
                >
                  {value !== null && (
                    <span className="quality-dot" style={{ top: y(value) + "%" }} />
                  )}
                  {i % step === 0 && (
                    <span className={"quality-tick" + ((i / step) % 2 ? " short-hide" : "")}>
                      {date}
                    </span>
                  )}
                </a>
              );
            })}
          </nav>
        </div>
      )}
      {selected && (
        <footer className="quality-focus">
          <a href={qualityLaunchHref(selected.id, config.thql)} title={selected.name}>
            <span>{selected.name}</span>
            <ArrowUpRight size={15} aria-hidden />
          </a>
          <strong>{formatted(series[active] ?? null, mode)}</strong>
          {mode === "rate" && active === points.length - 1 ? deltaLabel(points) : null}
          {mode === "duration" && series[active] != null ? (
            <span>{qualityText.value95TimedTestsFinishedWithin}</span>
          ) : null}
        </footer>
      )}
    </section>
  );
}
