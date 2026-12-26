import { commonText } from "../i18n/commonText.js";
import { dashboardText } from "../i18n/dashboardText.js";
import { locale } from "../i18n/language.js";
import type { LaunchDashboardAggregateReadModel } from "@testhistory/contracts";
import { ArrowUpRight, RefreshCw } from "lucide-react";

import type { LaunchListItem, ResultStatus } from "../m1Workspace.js";
import { formatLaunchState, getHashFromRoute } from "../workspaceRouting.js";
import { resultStatusGroupLabels, resultStatusOrder } from "./resultStatusPresentation.js";

import { launchResultFilter, useLaunchSummary } from "./launchWidgetQueries.js";
import "./DashboardLaunchSummary.css";

const summaryStatuses: Array<{ status: ResultStatus; label: string }> = resultStatusOrder.map(
  (status) => ({ status, label: resultStatusGroupLabels[status] })
);

export function DashboardLaunchSummary({
  aggregate,
  launch,
  onRefresh
}: {
  aggregate: LaunchDashboardAggregateReadModel;
  launch: LaunchListItem | undefined;
  onRefresh: () => void;
}) {
  const launchId = launch?.id ?? aggregate.launchId;
  const { config, id } = useLaunchSummary(launchId);
  const report = aggregate.widgets.find((widget) => widget.id === id);
  const filtered = report?.status === "ready" ? report : undefined;
  const total = config.thql ? filtered?.filteredCount : aggregate.totalResults;
  const mode = config.value("presentation");
  const resultsRoute = getHashFromRoute({
    mode: "launch",
    launchId,
    launchTab: "results",
    launchQuery: config.thql ? launchResultFilter(config.thql) : undefined
  });
  const launchRoute = getHashFromRoute({ mode: "launch", launchId });
  const counts = config.thql
    ? filtered && Object.fromEntries(filtered.groups.map((group) => [group.key, group.value]))
    : launch?.counters;
  const counterTotal = counts
    ? summaryStatuses.reduce((sum, { status }) => sum + (counts[status] ?? 0), 0)
    : 0;
  const hasCompleteCounts =
    counts !== undefined && total !== undefined && total > 0 && counterTotal === total;
  const visibleStatuses = summaryStatuses.filter(
    ({ status }) =>
      hasCompleteCounts &&
      mode !== "total" &&
      ((counts[status] ?? 0) > 0 || (!config.thql && status === "passed"))
  );

  return (
    <section aria-label={dashboardText.selectedLaunchSummary} className="dashboard-launch-summary">
      <div className="dashboard-launch-summary__heading">
        <div className="dashboard-launch-summary__identity">
          <span className="dashboard-launch-summary__eyebrow">{config.title}</span>
          <div className="dashboard-launch-summary__title-row">
            <h2 title={launch?.name}>
              <a href={launchRoute}>{launch?.name ?? commonText.selectedLaunch}</a>
            </h2>
            {launch?.state ? (
              <span className="dashboard-launch-summary__state">
                {formatLaunchState(launch.state)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="dashboard-launch-summary__actions">
          {config.settings}
          <a href={launchRoute}>
            {commonText.openLaunch} <ArrowUpRight aria-hidden="true" size={15} />
          </a>
          <button aria-label={commonText.refreshDashboardData} onClick={onRefresh} type="button">
            <RefreshCw aria-hidden="true" size={15} />
            {commonText.refresh}
          </button>
        </div>
      </div>

      {total === undefined ? (
        <p role="alert">{dashboardText.couldntCalculateSummaryEditWidget}</p>
      ) : (
        <div className="dashboard-launch-summary__metrics">
          <a className="dashboard-launch-summary__metric is-total" href={resultsRoute}>
            <strong>{total.toLocaleString(locale)}</strong>
            <span>{commonText.results}</span>
          </a>
          {visibleStatuses.map(({ status, label }) => {
            const count = counts?.[status] ?? 0;
            const condition = status === "muted" ? "muted = true" : `status = "${status}"`;
            const query = config.thql ? launchResultFilter(config.thql, condition) : condition;
            return (
              <a
                className={`dashboard-launch-summary__metric is-${status}`}
                href={getHashFromRoute({
                  mode: "launch",
                  launchId,
                  launchTab: "results",
                  launchQuery: query
                })}
                key={status}
                title={dashboardText.showResults(label.toLowerCase())}
              >
                <strong>{count.toLocaleString(locale)}</strong>
                <span>{label}</span>
              </a>
            );
          })}
        </div>
      )}

      {hasCompleteCounts && mode === "full" ? (
        <div
          aria-label={dashboardText.statusBreakdownFor(
            visibleStatuses
              .map(({ status, label }) => `${label.toLowerCase()} — ${counts?.[status] ?? 0}`)
              .join(", ")
          )}
          className="dashboard-launch-summary__distribution"
          role="img"
        >
          {visibleStatuses.map(({ status }) => (
            <span
              aria-hidden="true"
              className={`is-${status}`}
              key={status}
              style={{ flexGrow: counts?.[status] ?? 0 }}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
