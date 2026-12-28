import { uiTerms } from "../i18n/interfaceTerms.js";
import { commonText } from "../i18n/commonText.js";
import { qualityText } from "../i18n/qualityText.js";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CircleCheck,
  CircleX,
  GitBranch,
  Layers,
  ListChecks,
  PieChart,
  RefreshCw,
  Timer,
  TriangleAlert
} from "lucide-react";
import { getHashFromRoute } from "../workspaceRouting.js";
import { useQualityWidgets, type QualityView } from "./qualityWidgets.js";
import "./qualityWidgets.css";
import { formatCount, formatTrendDate } from "./AnalyticsReferenceModel.js";
import { resultStatusGroupLabels } from "./resultStatusPresentation.js";
import { QualityChart } from "./QualityChart.js";
import {
  formatted,
  getCounts,
  launchHref,
  qualityLaunchHref,
  pointValue,
  statuses
} from "./qualityMetrics.js";

export function ProjectQuality({ projectId }: { projectId: string }) {
  const [limit, setLimit] = useState(10);
  const [branch, setBranch] = useState("");
  const { trend, branches, selected, launches, view } = useQualityWidgets(projectId, branch, limit);
  const first = launches.at(0);
  const last = launches.at(-1);
  const loading = trend.status === "loading" || trend.status === "idle";

  return (
    <>
      <div className="boards-filter">
        <div className="boards-range">
          <Layers aria-hidden size={17} />
          {last && first ? (
            <>
              <strong>{qualityText.launchesWithResultsCount(formatCount(launches.length))}</strong>
              <span>
                {formatTrendDate(first.createdAt)}
                {last.id !== first.id ? " – " + formatTrendDate(last.createdAt) : ""}
              </span>
            </>
          ) : (
            <strong>{qualityText.launchesWithResults}</strong>
          )}
        </div>
        <div className="boards-controls">
          <label>
            <GitBranch aria-hidden size={16} />
            <select
              aria-label={commonText.branch}
              disabled={!branches.length}
              value={selected}
              onChange={(event) => setBranch(event.target.value)}
            >
              <option value="">{qualityText.allBranches}</option>
              {branches.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <select
            aria-label={qualityText.numberOfRecentLaunches}
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            {[5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {qualityText.last} {n}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="board-refresh"
            aria-label={commonText.refreshDashboardData}
            title={qualityText.refreshData}
            disabled={loading}
            onClick={trend.retry}
          >
            <RefreshCw size={16} aria-hidden />
          </button>
        </div>
      </div>
      {loading ? (
        <div className="dashboard-reference-data-state" role="status">
          {qualityText.loadingProjectMetrics}
        </div>
      ) : trend.status === "error" || trend.status === "denied" ? (
        <div className="dashboard-reference-data-state is-error" role="alert">
          <strong>
            {trend.status === "denied"
              ? qualityText.youNeedAnalyticsPermissionsView
              : qualityText.couldntLoadProjectMetrics}
          </strong>
          <a href={getHashFromRoute({ mode: "dashboard", dashboardTab: "widgets" })}>
            {qualityText.openMyWidgets}
          </a>
        </div>
      ) : !last ? (
        <div className="dashboard-reference-data-state" role="status">
          <strong>{qualityText.noLaunchesWithResults}</strong>
          <a href={getHashFromRoute({ mode: "launch" })}>{qualityText.viewLaunches}</a>
        </div>
      ) : null}
      <Summary view={view} />
      <div className="boards-grid">
        <QualityChart {...view("chart")} />
        <Distribution {...view("distribution")} />
      </div>
      <LaunchQueue {...view("queue")} />
    </>
  );
}

function rateCard({ slice, config }: QualityView) {
  const executed = config.value("denominator") === "executed";
  const { counts } = slice;
  const total = executed && counts ? counts.passed + counts.failed + counts.broken : slice.count;
  return {
    value: formatted(counts && total ? (counts.passed / total) * 100 : null, "rate"),
    note: counts
      ? formatCount(counts.passed) +
        (" " + commonText.of + " ") +
        formatCount(total) +
        (executed ? " " + qualityText.testsExecuted : " " + commonText.resultMany)
      : qualityText.noStatusBreakdown
  };
}
function issuesCard({ slice: { counts }, config }: QualityView) {
  const kind = config.value("kind");
  if (!counts) return { value: "—", note: qualityText.noStatusBreakdown };
  if (kind === "failed" || kind === "broken")
    return {
      value: formatCount(counts[kind]),
      note: kind === "failed" ? qualityText.failedOnly : qualityText.brokenOnly
    };
  return {
    value: formatCount(counts.failed + counts.broken),
    note:
      commonText.failedCount +
      " " +
      formatCount(counts.failed) +
      (" " + qualityText.brokenSuffix + " ") +
      formatCount(counts.broken)
  };
}
function affectedCard({ slice: { launches, withIssues }, config }: QualityView) {
  const percent = config.value("display") === "percent";
  if (withIssues === null) return { value: "—", note: qualityText.noStatusBreakdown };
  const fraction = withIssues + (" " + commonText.of + " ") + launches.length;
  return {
    value: percent ? formatted((withIssues / launches.length) * 100, "rate") : fraction,
    note: percent
      ? fraction + (" " + commonText.launchMany)
      : qualityText.withoutFailures + " " + (launches.length - withIssues)
  };
}
function durationCard({ slice: { launches }, config }: QualityView) {
  const maximum = config.value("measure") === "maximum";
  const point = maximum
    ? launches
        .filter((p) => p.metrics.p95DurationMs != null)
        .sort((a, b) => b.metrics.p95DurationMs! - a.metrics.p95DurationMs!)
        .at(0)
    : launches.at(-1);
  return {
    value: formatted(point?.metrics.p95DurationMs ?? null, "duration"),
    note: maximum ? qualityText.highestInPeriod : qualityText.latestLaunch,
    link: point && { title: point.name, href: qualityLaunchHref(point.id, config.thql) }
  };
}

function Summary({ view }: Pick<ReturnType<typeof useQualityWidgets>, "view">) {
  const rate = view("rate");
  const issues = view("issues");
  const affected = view("affected");
  const duration = view("duration");
  const cards = [
    { ...rate, ...rateCard(rate), Icon: CircleCheck, tone: "green" },
    { ...issues, ...issuesCard(issues), Icon: CircleX, tone: "red" },
    { ...affected, ...affectedCard(affected), Icon: TriangleAlert, tone: "amber" },
    { ...duration, ...durationCard(duration), Icon: Timer, tone: "purple" }
  ];
  return (
    <section className="boards-cards" aria-label={qualityText.projectMetrics}>
      {cards.map((card) => (
        <article className={"board-panel board-stat " + card.tone} key={card.tone}>
          <div className="quality-stat-title">
            <span className="board-icon">
              <card.Icon size={18} aria-hidden />
            </span>
            <span className="quality-stat-label">{card.config.title}</span>
            {card.config.settings}
          </div>
          <strong className="quality-number">{card.notice ? "—" : card.value}</strong>
          {"link" in card && card.link ? (
            <a {...card.link}>
              {card.note}
              <ArrowUpRight size={14} aria-hidden />
            </a>
          ) : (
            <span>{card.notice ?? card.note}</span>
          )}
        </article>
      ))}
    </section>
  );
}

function Distribution({ config, notice, slice: { counts, count: total } }: QualityView) {
  let angle = 0;
  const segments =
    counts && total
      ? statuses.map((status) => {
          const start = angle;
          angle += (counts[status] / total) * 360;
          return "var(--board-" + status + ") " + start + "deg " + angle + "deg";
        })
      : [];
  return (
    <section className="board-panel quality-distribution">
      <div className="quality-widget-title">
        <h2>
          <PieChart size={18} aria-hidden />
          {config.title}
        </h2>
        {config.settings}
      </div>
      {notice ? (
        <div className="quality-single" role="status">
          {notice}
        </div>
      ) : (
        <div className="quality-share">
          <div
            aria-hidden
            className="quality-ring"
            style={
              segments.length
                ? { backgroundImage: "conic-gradient(" + segments.join(",") + ")" }
                : undefined
            }
          >
            <div>
              <strong className="quality-number">{formatCount(total)}</strong>
              <span>{commonText.total}</span>
            </div>
          </div>
          {counts ? (
            <ul>
              {statuses.map((status) => (
                <li key={status}>
                  <i className={"board-dot is-" + status} />
                  <span>{resultStatusGroupLabels[status]}</span>
                  <b>
                    {config.value("display") === "percent"
                      ? formatted(total ? (counts[status] / total) * 100 : null, "rate")
                      : formatCount(counts[status])}
                  </b>
                </li>
              ))}
            </ul>
          ) : (
            <span>{qualityText.breakdownUnavailable}</span>
          )}
        </div>
      )}
      <a className="quality-link" href={getHashFromRoute({ mode: "analytics" })}>
        {qualityText.allProjectResults} <ArrowUpRight size={15} aria-hidden />
      </a>
    </section>
  );
}

function LaunchQueue({ config, notice, slice: { launches } }: QualityView) {
  const rows = Number(config.value("rows"));
  const showRate = config.shown("rate");
  const showDuration = config.shown("duration");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [rows, config.thql]);
  const hasCounts = launches.every((point) => getCounts(point) !== null);
  const recent = launches
    .slice()
    .reverse()
    .filter((p) => !hasCounts || !issuesOnly || (pointValue(p, "issues") ?? 0) > 0);
  return (
    <section className="board-panel quality-queue">
      <div className="board-section-head">
        <div className="quality-widget-title">
          <h2>
            <ListChecks size={18} aria-hidden />
            {config.title}
          </h2>
          {config.settings}
        </div>
        <label>
          <input
            type="checkbox"
            checked={hasCounts && issuesOnly}
            disabled={!hasCounts || !!notice}
            onChange={(e) => {
              setIssuesOnly(e.target.checked);
              setExpanded(false);
            }}
          />
          {qualityText.withFailuresOnly}
        </label>
      </div>
      {!recent.length && <p role="status">{notice ?? qualityText.noFailedOrBrokenTests}</p>}
      {recent.slice(0, expanded ? undefined : rows).map((point) => {
        const counts = getCounts(point);
        const issues = pointValue(point, "issues");
        return (
          <div
            key={point.id}
            className="quality-run"
            data-rate={showRate}
            data-duration={showDuration}
          >
            <a href={qualityLaunchHref(point.id, config.thql)} className="quality-run-name">
              <span
                className={
                  "board-icon " +
                  (issues === null
                    ? ""
                    : issues
                      ? "red"
                      : counts?.passed === point.metrics.count
                        ? "green"
                        : "amber")
                }
              >
                {issues ? (
                  <CircleX size={18} />
                ) : counts?.passed === point.metrics.count ? (
                  <CircleCheck size={18} />
                ) : (
                  <Layers size={18} />
                )}
              </span>
              <span>
                <strong>{point.name}</strong>
                <small>
                  {formatTrendDate(point.createdAt)} ·{" "}
                  {config.shown("branch") && point.branch ? point.branch + " · " : ""}
                  {commonText.resultsCount} {formatCount(point.metrics.count)}
                </small>
              </span>
            </a>
            {showRate && (
              <div className="quality-run-rate">
                <div className="quality-stack" aria-hidden>
                  {counts &&
                    statuses.map((status) =>
                      counts[status] ? (
                        <i
                          key={status}
                          className={"is-" + status}
                          style={{ flex: counts[status] }}
                        />
                      ) : null
                    )}
                </div>
                <strong>{formatted(pointValue(point, "rate"), "rate")}</strong>
              </div>
            )}
            {showDuration && (
              <span className="quality-duration">
                {uiTerms.p95} · {formatted(pointValue(point, "duration"), "duration")}
              </span>
            )}
            {issues ? (
              <a
                className="quality-issue-link"
                href={qualityLaunchHref(point.id, config.thql, true)}
                aria-label={qualityText.viewFailures + " " + point.name}
              >
                {qualityText.failureCount(formatCount(issues))}
                <ArrowUpRight size={14} aria-hidden />
              </a>
            ) : (
              <a className="quality-link" href={launchHref(point.id)}>
                {commonText.overview} <ArrowUpRight size={14} aria-hidden />
              </a>
            )}
          </div>
        );
      })}
      {recent.length > rows && (
        <button type="button" className="quality-more" onClick={() => setExpanded(!expanded)}>
          {expanded ? commonText.collapse : qualityText.showAll + recent.length + ")"}
        </button>
      )}
    </section>
  );
}
