import { commonText } from "../i18n/commonText.js";
import { dashboardText } from "../i18n/dashboardText.js";
import { locale } from "../i18n/language.js";
import { widgetTitle, entityLabel, metricLabel, dashboardGroupLabel } from "./dashboardDisplay.js";
import { widgetUnavailableReason } from "./DashboardReferenceQuery.js";
import { formatStatus } from "../resultStatus.js";
import type {
  DashboardAggregateGroup,
  DashboardAggregateReadyWidget,
  DashboardAggregateTableRow,
  LaunchDashboardAggregateReadModel
} from "@testhistory/contracts";
import { AlertCircle, Pencil, Trash2 } from "lucide-react";

import { buildDonutGradient, emptyGroupRows, formatPercent } from "./DashboardReferenceVisuals.js";
import { formatResultCount } from "../localizedCounts.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import type { SavedDashboardWidget } from "./DashboardReferenceModel.js";
import { widgetTypes } from "./DashboardReferenceModel.js";

type AggregateWidget = LaunchDashboardAggregateReadModel["widgets"][number];
type OpenResult = (id: string, launchId: string) => void;

export function DashboardWidgetGrid({
  aggregate,
  onDelete,
  onEdit,
  onOpenResult,
  widgets
}: {
  aggregate: LaunchDashboardAggregateReadModel;
  onDelete: (widgetId: string) => void;
  onEdit: (widget: SavedDashboardWidget) => void;
  onOpenResult?: OpenResult | undefined;
  widgets: SavedDashboardWidget[];
}) {
  const aggregateById = new Map(aggregate.widgets.map((item) => [item.id, item]));
  return (
    <section
      className="dashboard-reference-widget-grid"
      aria-label={dashboardText.dashboardWidgets}
    >
      {widgets.map((widget) => (
        <DashboardWidgetCard
          key={widget.id}
          onDelete={() => onDelete(widget.id)}
          onEdit={() => onEdit(widget)}
          onOpenResult={onOpenResult}
          result={aggregateById.get(widget.id)}
          widget={widget}
        />
      ))}
    </section>
  );
}

function DashboardWidgetCard({
  onDelete,
  onEdit,
  onOpenResult,
  result,
  widget
}: {
  onDelete: () => void;
  onEdit: () => void;
  onOpenResult?: OpenResult | undefined;
  result: AggregateWidget | undefined;
  widget: SavedDashboardWidget;
}) {
  const type = widgetTypes.find((item) => item.id === widget.kind) ?? widgetTypes[0]!;
  const Icon = type.icon;
  const ready = result?.status === "ready" ? result : undefined;

  return (
    <article
      className={`dashboard-reference-widget-card is-${widget.kind}${ready ? "" : " is-unavailable"}`}
    >
      <header>
        <span className="dashboard-reference-widget-icon">
          <Icon aria-hidden="true" size={18} />
        </span>
        <div>
          <strong>{widgetTitle(widget)}</strong>
          <small>
            {ready
              ? `${type.title} · ${formatResultCount(ready.filteredCount)}`
              : dashboardText.setupRequired(type.title)}
          </small>
        </div>
        <div className="dashboard-reference-widget-actions">
          <button
            aria-label={dashboardText.editNamedWidget(widgetTitle(widget))}
            onClick={onEdit}
            type="button"
          >
            <Pencil aria-hidden="true" size={15} />
          </button>
          <button
            aria-label={dashboardText.deleteNamedWidget(widgetTitle(widget))}
            onClick={onDelete}
            type="button"
          >
            <Trash2 aria-hidden="true" focusable="false" size={15} strokeWidth={2.2} />
          </button>
        </div>
      </header>

      {ready ? (
        <WidgetVisualization evaluation={ready} onOpenResult={onOpenResult} widget={widget} />
      ) : (
        <div className="dashboard-reference-widget-unavailable" role="note">
          <AlertCircle aria-hidden="true" size={18} />
          <div>
            <strong>{dashboardText.widgetCantDisplayData}</strong>
            <p>
              {result?.status === "unsupported"
                ? (widgetUnavailableReason(widget) ?? result.reason)
                : dashboardText.serverReturnedNoDataWidget}
            </p>
            <button onClick={onEdit} type="button">
              {dashboardText.editQuery}
            </button>
          </div>
        </div>
      )}

      <details className="dashboard-reference-widget-details">
        <summary>{dashboardText.thqlAndSettings}</summary>
        <dl>
          <div>
            <dt>{dashboardText.entity}</dt>
            <dd>{entityLabel(widget.entity)}</dd>
          </div>
          <div>
            <dt>{dashboardText.metric}</dt>
            <dd>{metricLabel(widget.metric)}</dd>
          </div>
          <div>
            <dt>{dashboardText.groupBy}</dt>
            <dd>{widget.groupBy}</dd>
          </div>
          <div>
            <dt>{dashboardText.scope}</dt>
            <dd>{commonText.selectedLaunch}</dd>
          </div>
        </dl>
        <code>{widget.thql}</code>
      </details>
    </article>
  );
}

function WidgetVisualization({
  evaluation,
  onOpenResult,
  widget
}: {
  evaluation: DashboardAggregateReadyWidget;
  onOpenResult?: OpenResult | undefined;
  widget: SavedDashboardWidget;
}) {
  if (widget.kind === "metric") {
    return <MetricWidget evaluation={evaluation} />;
  }
  if (widget.kind === "bar") {
    return <BarWidget evaluation={evaluation} />;
  }
  if (widget.kind === "donut") {
    return <DonutWidget evaluation={evaluation} />;
  }
  if (widget.kind === "line") {
    return <LineWidget groups={evaluation.groups} />;
  }
  if (/\bgroup\s+by\b/i.test(widget.thql)) {
    return (
      <GroupedTableWidget
        evaluation={evaluation}
        groupBy={widget.thql.match(/\bgroup\s+by\s+([a-zA-Z0-9_.]+)/i)?.[1] ?? widget.groupBy}
      />
    );
  }
  return <TableWidget onOpenResult={onOpenResult} rows={evaluation.tableRows} />;
}

function GroupedTableWidget({
  evaluation,
  groupBy
}: {
  evaluation: DashboardAggregateReadyWidget;
  groupBy: string;
}) {
  const groupLabel: Record<string, string> = {
    owner: commonText.owner,
    severity: dashboardText.severity,
    status: commonText.status,
    suite: commonText.suite,
    tag: commonText.tag,
    tags: commonText.tag,
    layer: commonText.layer
  };
  const parsedGroupBy = groupBy.toLowerCase();
  const title = groupLabel[parsedGroupBy] ?? dashboardText.group;

  return (
    <div className="dashboard-reference-widget-visual">
      <div
        aria-label={dashboardText.groupedTable}
        className="dashboard-reference-table-widget is-grouped"
        role="region"
      >
        <table>
          <thead>
            <tr>
              <th>{title}</th>
              <th>{commonText.resultsCount}</th>
            </tr>
          </thead>
          <tbody>
            {evaluation.groups.map((group) => (
              <tr key={group.key}>
                <td>{dashboardGroupLabel(group)}</td>
                <td>
                  <div className="dashboard-reference-grouped-value">
                    <span aria-hidden="true">
                      <i
                        className={group.status ? `is-${group.status}` : undefined}
                        style={{ width: `${group.percent}%` }}
                      />
                    </span>
                    <strong>{group.value.toLocaleString(locale)}</strong>
                  </div>
                </td>
              </tr>
            ))}
            {evaluation.groups.length === 0 ? (
              <tr>
                <td colSpan={2}>{dashboardText.noResultsMatchThqlQuery}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <GroupLimitNote evaluation={evaluation} />
    </div>
  );
}

function MetricWidget({ evaluation }: { evaluation: DashboardAggregateReadyWidget }) {
  const average =
    evaluation.averageDurationMs === null ? "—" : formatResultDuration(evaluation.averageDuration);
  let description = dashboardText.resultsMatchingThqlQuery;
  if (evaluation.metricKind === "passRate") {
    description = dashboardText.passedResults(evaluation.passedCount.toLocaleString(locale));
  } else if (evaluation.metricKind === "averageDuration") {
    description = dashboardText.averageResultDuration;
  }

  return (
    <div className="dashboard-reference-metric-widget">
      <strong>{evaluation.metricKind === "averageDuration" ? average : evaluation.value}</strong>
      <span>{description}</span>
      <div className="dashboard-reference-metric-strip">
        {evaluation.metricKind !== "passRate" ? (
          <span className="is-passed">
            {commonText.passRate} {formatPercent(evaluation.passRate)}
          </span>
        ) : null}
        {evaluation.metricKind !== "averageDuration" ? (
          <span>
            {dashboardText.average} {average}
          </span>
        ) : null}
        {evaluation.retryCount !== null ? (
          <span>
            {dashboardText.retries} {evaluation.retryCount}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function BarWidget({ evaluation }: { evaluation: DashboardAggregateReadyWidget }) {
  const groups = evaluation.groups.length > 0 ? evaluation.groups : emptyGroupRows();

  return (
    <div className="dashboard-reference-widget-visual">
      <div className="dashboard-reference-bar-widget">
        {groups.map((group) => (
          <div className="dashboard-reference-bar-row" key={group.key}>
            <span title={dashboardGroupLabel(group)}>{dashboardGroupLabel(group)}</span>
            <div>
              <i
                className={group.status ? `is-${group.status}` : undefined}
                style={{ width: `${Math.max(group.percent, group.value > 0 ? 3 : 0)}%` }}
              />
            </div>
            <strong>{group.value.toLocaleString(locale)}</strong>
          </div>
        ))}
      </div>
      <GroupLimitNote evaluation={evaluation} />
    </div>
  );
}

function DonutWidget({ evaluation }: { evaluation: DashboardAggregateReadyWidget }) {
  const segments = evaluation.groups.length > 0 ? evaluation.groups : emptyGroupRows();
  const gradient = buildDonutGradient(segments);
  const groupedCount = evaluation.groups.reduce((sum, group) => sum + group.value, 0);

  return (
    <div className="dashboard-reference-widget-visual">
      <div className="dashboard-reference-donut-widget">
        <div className="dashboard-reference-donut" style={{ background: gradient }}>
          <strong>{groupedCount.toLocaleString(locale)}</strong>
          <span>{dashboardText.inGroups}</span>
        </div>
        <div className="dashboard-reference-donut-legend">
          {segments.map((group) => (
            <span key={group.key}>
              <i className={group.status ? `is-${group.status}` : undefined} />
              {dashboardGroupLabel(group)} {group.value.toLocaleString(locale)}
            </span>
          ))}
        </div>
      </div>
      <GroupLimitNote evaluation={evaluation} />
    </div>
  );
}

function GroupLimitNote({ evaluation }: { evaluation: DashboardAggregateReadyWidget }) {
  return evaluation.groupsTruncated ? (
    <small className="dashboard-reference-group-limit">
      {evaluation.groups.some((group) => group.key === "__remaining_groups__")
        ? dashboardText.showingLargestGroupsRestCombined(evaluation.groupCount)
        : dashboardText.showingOfGroups(evaluation.groups.length, evaluation.groupCount)}
    </small>
  ) : null;
}

function LineWidget({ groups }: { groups: DashboardAggregateGroup[] }) {
  const values = groups.length > 0 ? groups : emptyGroupRows();
  const maxValue = Math.max(...values.map((item) => item.value), 1);
  const points = values
    .map((item, index) => {
      const x = values.length === 1 ? 50 : (index / (values.length - 1)) * 100;
      const y = 88 - (item.value / maxValue) * 74;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <div className="dashboard-reference-line-widget">
      <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
        <polyline points={points} />
        {values.map((item, index) => {
          const x = values.length === 1 ? 50 : (index / (values.length - 1)) * 100;
          const y = 88 - (item.value / maxValue) * 74;
          return <circle cx={x} cy={y} key={item.key} r="2.8" />;
        })}
      </svg>
      <div>
        {values.map((item) => (
          <span key={item.key}>
            <small>{item.label}</small>
            <strong>{item.value}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

function TableWidget({
  onOpenResult,
  rows
}: {
  onOpenResult?: OpenResult | undefined;
  rows: DashboardAggregateTableRow[];
}) {
  return (
    <div className="dashboard-reference-table-widget">
      <table>
        <thead>
          <tr>
            <th>{commonText.status}</th>
            <th>{commonText.test}</th>
            <th>{commonText.dur}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((result) => (
            <tr key={result.uuid}>
              <td>
                <span className={`dashboard-reference-status is-${result.status}`}>
                  {formatStatus(result.status)}
                </span>
              </td>
              <td>
                {onOpenResult ? (
                  <button
                    className="dashboard-reference-result-link"
                    onClick={() => onOpenResult(result.uuid, result.launchId)}
                    title={commonText.openResultWithValue(result.uuid)}
                    type="button"
                  >
                    {result.name}
                  </button>
                ) : (
                  result.name
                )}
              </td>
              <td>{formatResultDuration(result.duration)}</td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={3}>{dashboardText.noResultsMatchThqlQuery}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
