import { commonText } from "../i18n/commonText.js";
import { qualityText } from "../i18n/qualityText.js";
import { unspecifiedGroup } from "./dashboardStorageValues.js";
import { dashboardGroupLabel } from "./dashboardDisplay.js";
import { formatVerdict } from "../resultStatus.js";
import type {
  DashboardAggregateReadyWidget,
  LaunchDashboardAggregateReadModel
} from "@testhistory/contracts";
import {
  ArrowUpRight,
  CircleCheck,
  CircleX,
  RefreshCw,
  Tags,
  Timer,
  Users,
  Wrench
} from "lucide-react";
import { useState } from "react";
import type { LaunchListItem } from "../m1Workspace.js";
import { formatLaunchState, getHashFromRoute } from "../workspaceRouting.js";
import { formatCount, formatDurationMilliseconds } from "./AnalyticsReferenceModel.js";
import type { BoardWidgetConfig } from "./WidgetSettings.js";
import { failureFilter, failureWidgets, launchResultFilter } from "./launchWidgetQueries.js";
import { launchHref } from "./qualityMetrics.js";
export { failureWidgets };

export function FailureDashboard({
  aggregate,
  configs,
  launch,
  onRefresh
}: {
  aggregate: LaunchDashboardAggregateReadModel;
  configs: BoardWidgetConfig[];
  launch?: LaunchListItem | undefined;
  onRefresh: () => void;
}) {
  const { launchId, widgets } = aggregate;
  const [summary, owners, tags, slowest] = failureWidgets.map(({ id }) =>
    widgets.find((widget) => widget.id === id)
  );
  if (
    !summary ||
    !owners ||
    !tags ||
    !slowest ||
    summary.status !== "ready" ||
    owners.status !== "ready" ||
    tags.status !== "ready" ||
    slowest.status !== "ready"
  ) {
    return (
      <div role="alert" className="dashboard-reference-data-state is-error">
        {qualityText.couldntCalculateFailureMetrics}
        <div className="board-recover">
          {configs.map((config, i) => (
            <span key={i}>
              {config.title}
              {config.settings}
            </span>
          ))}
        </div>
        <button className="dashboard-reference-secondary-button" type="button" onClick={onRefresh}>
          {commonText.retry}
        </button>
      </div>
    );
  }
  const main = configs[0]!,
    table = configs[3]!;
  const query = launchResultFilter(main.thql);
  const standard = main.thql === failureFilter;
  const total = summary.filteredCount;
  const statusCount = (status: string) => summary.groups.find((g) => g.key === status)?.value ?? 0;
  return (
    <>
      <section className="board-panel triage-summary">
        <div className="board-section-head">
          <h2>
            <a href={launchHref(launchId)}>
              {launch?.name ?? commonText.selectedLaunch} <ArrowUpRight aria-hidden size={16} />
            </a>
          </h2>
          {launch?.state ? (
            <span className="dashboard-reference-scope">{formatLaunchState(launch.state)}</span>
          ) : null}
          {main.settings}
          <button
            className="board-refresh"
            aria-label={commonText.refreshDashboardData}
            title={qualityText.refreshData}
            type="button"
            onClick={onRefresh}
          >
            <RefreshCw size={16} aria-hidden />
          </button>
        </div>
        {total ? (
          <div className="triage-counts">
            <a href={launchHref(launchId, query)}>
              <strong className="quality-number">{formatCount(total)}</strong>
              <span>{main.title}</span>
            </a>
            {main.value("display") === "total" ? null : standard ? (
              <>
                <a
                  className="is-failed"
                  href={launchHref(launchId, 'status = "failed" and muted = false')}
                >
                  <CircleX size={18} aria-hidden />
                  <strong className="quality-number">{formatCount(statusCount("failed"))}</strong>
                  <span>{commonText.failedCount}</span>
                </a>
                <a
                  className="is-broken"
                  href={launchHref(launchId, 'status = "broken" and muted = false')}
                >
                  <Wrench size={18} aria-hidden />
                  <strong className="quality-number">{formatCount(statusCount("broken"))}</strong>
                  <span>{qualityText.broken}</span>
                </a>
              </>
            ) : (
              summary.groups.map((group) => (
                <a
                  key={group.key}
                  className={"is-" + group.key}
                  href={launchHref(
                    launchId,
                    launchResultFilter(
                      main.thql,
                      group.key === "muted"
                        ? "muted = true"
                        : "status = " + JSON.stringify(group.key)
                    )
                  )}
                >
                  <strong className="quality-number">{formatCount(group.value)}</strong>
                  <span>{dashboardGroupLabel(group)}</span>
                </a>
              ))
            )}
            <a className="quality-link" href={launchHref(launchId, query)}>
              {standard ? qualityText.viewAllFailures : commonText.allResults}{" "}
              <ArrowUpRight aria-hidden size={16} />
            </a>
          </div>
        ) : (
          <p className="quality-empty" role="status">
            {aggregate.totalResults ? (
              <>
                <CircleCheck size={18} aria-hidden />
                {standard ? qualityText.thereAreNoFailedOr : qualityText.noResultsMatchQuery}
              </>
            ) : (
              qualityText.noResultsLaunchYet
            )}
          </p>
        )}
      </section>

      <div className="boards-grid triage-groups">
        <Breakdown launchId={launchId} config={configs[1]!} widget={owners} />
        <Breakdown launchId={launchId} config={configs[2]!} widget={tags} />
      </div>
      <section className="board-panel triage-slowest">
        <div className="board-section-head">
          <h2>
            <Timer size={18} aria-hidden />
            <span>{table.title}</span>
            {table.settings}
          </h2>
          <span>
            {slowest.tableRows.length} {commonText.of} {formatCount(slowest.filteredCount)}
          </span>
        </div>
        {!slowest.tableRows.length && (
          <p className="quality-empty">{qualityText.noResultsMatchQuery}</p>
        )}
        {slowest.tableRows.map((row) => (
          <a
            className="triage-result"
            key={row.uuid}
            href={getHashFromRoute({ mode: "launch", launchId, resultId: row.uuid })}
          >
            <span className={"triage-badge is-" + row.status}>{formatVerdict(row.status)}</span>
            <strong>{row.name}</strong>
            <span>{row.durationMs == null ? "—" : formatDurationMilliseconds(row.durationMs)}</span>
            <ArrowUpRight aria-hidden size={16} />
          </a>
        ))}
      </section>
    </>
  );
}

function Breakdown({
  launchId,
  config,
  widget
}: {
  launchId: string;
  config: BoardWidgetConfig;
  widget: DashboardAggregateReadyWidget;
}) {
  const [expanded, setExpanded] = useState(false);
  const field = config.value("group"),
    limit = Number(config.value("limit"));
  const owner = field === "owner";
  const Icon = owner ? Users : Tags;
  const shown = widget.groups.slice(0, expanded ? undefined : limit);
  return (
    <section className="board-panel triage-breakdown">
      <div className="board-section-head">
        <h2>
          <Icon size={18} aria-hidden />
          <span>{config.title}</span>
          {config.settings}
        </h2>
        <span>{widget.groupCount}</span>
      </div>
      {!shown.length && <p className="quality-empty">{qualityText.noResultsMatchQuery}</p>}
      {shown.map((group) => {
        const missing = field === "tag" && group.key === unspecifiedGroup;
        const label =
          owner && group.key === "Unassigned"
            ? commonText.unassigned
            : missing
              ? qualityText.noTags
              : group.key;
        const content = (
          <>
            <span>{label}</span>
            <b>{formatCount(group.value)}</b>
            <span className="triage-bar">
              <i
                style={{ width: Math.min(100, (100 * group.value) / widget.filteredCount) + "%" }}
              />
            </span>
          </>
        );
        return missing ? (
          <div className="triage-line" key={group.key}>
            {content}
          </div>
        ) : (
          <a
            className="triage-line"
            key={group.key}
            href={launchHref(
              launchId,
              launchResultFilter(config.thql, field + " = " + JSON.stringify(group.key))
            )}
          >
            {content}
          </a>
        );
      })}
      {widget.groups.length > limit && (
        <button type="button" className="quality-more" onClick={() => setExpanded(!expanded)}>
          {expanded
            ? commonText.collapse
            : qualityText.showMore + (widget.groups.length - limit) + ")"}
        </button>
      )}
      {widget.groupsTruncated && (
        <small>
          {qualityText.showingTheLargestGroups} {widget.groups.length} {commonText.of}{" "}
          {widget.groupCount}
        </small>
      )}
      {field === "tag" && <small>{qualityText.resultCanHaveMultipleTags}</small>}
    </section>
  );
}
