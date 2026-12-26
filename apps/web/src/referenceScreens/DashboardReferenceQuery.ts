import { dashboardText } from "../i18n/dashboardText.js";
import { storedResultsEntity, storedMetrics } from "./dashboardStorageValues.js";
import type { SavedDashboardWidget, WidgetDraft } from "./DashboardReferenceModel.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";

const supportedFilterFields = new Set([
  "allureid",
  "cf",
  "customfield",
  "defect",
  "duration",
  "durationms",
  "fullname",
  "historyid",
  "id",
  "issue",
  "label",
  "labels",
  "layer",
  "link",
  "muted",
  "status",
  "tag",
  "tags",
  "text",
  "name",
  "owner",
  "parameter",
  "severity",
  "suite",
  "testcaseid",
  "testkey",
  "uuid"
]);
const supportedGroupFields = new Set([
  "status",
  "tag",
  "tags",
  "owner",
  "severity",
  "layer",
  "suite"
]);

export function widgetUnavailableReason(
  widget: Pick<SavedDashboardWidget, "entity" | "kind" | "metric" | "groupBy" | "thql">
): string | undefined {
  if (widget.entity !== storedResultsEntity) {
    return dashboardText.widgetsDontSupportEntityYet;
  }
  if (widget.kind === "line") {
    return dashboardText.timeSeriesChartRequiresResult;
  }
  if (/\b(?:retry|retries)\b|ретра/i.test(`${widget.metric} ${widget.thql}`)) {
    return dashboardText.launchsResultListDoesntProvide;
  }

  const query = widget.thql.trim();
  const fromResults = /^from\s+results\b/i.test(query);
  const shorthand = /^[a-z.]+\s*:/i.test(query);
  if (!fromResults && !shorthand && !isLikelyThqlQuery(query)) {
    return dashboardText.useThqlQueryResultsSuch;
  }
  if (fromResults) {
    const tail = query.replace(/^from\s+results\b/i, "").trim();
    if (tail !== "" && !/^(?:where|group\s+by|order\s+by|measure|limit)\b/i.test(tail)) {
      return dashboardText.queryContainsUnsupportedExpression;
    }
  }

  const where = fromResults
    ? query
        .match(/\bwhere\b([\s\S]*?)(?:\bgroup\s+by\b|\border\s+by\b|\bmeasure\b|\blimit\b|$)/i)?.[1]
        ?.trim()
    : query;
  if (fromResults && /\bwhere\b/i.test(query) && !where) {
    return dashboardText.enterConditionAfterWhere;
  }
  if (where && /\s+or\s+/i.test(where) && !isLikelyThqlQuery(where)) {
    return dashboardText.shorthandQueriesDontSupportOr;
  }
  const filters = (where ?? "")
    .split(/\s+and\s+/i)
    .map((term) => term.trim())
    .filter(Boolean);
  if (where && isLikelyThqlQuery(where)) {
    const leadingField = where.match(/^\s*(?:(?:not\s+|\(\s*)*)([a-z_][a-z0-9_.]*)/i)?.[1];
    if (leadingField && !isSupportedField(leadingField)) {
      return dashboardText.widgetDoesntSupportConditionYet(leadingField);
    }
  } else if (where) {
    for (const filter of filters) {
      const match = filter.match(/^([a-zA-Z0-9_.]+)\s*(?::|=)\s*(.+)$/);
      if (!match || !isSupportedField(match[1]!)) {
        return dashboardText.widgetDoesntSupportConditionYet(filter);
      }
    }
  }

  const groupMatch = fromResults ? query.match(/\bgroup\s+by\s+([a-zA-Z0-9_.]+)/i) : null;
  if (fromResults && /\bgroup\s+by\b/i.test(query) && groupMatch === null) {
    return dashboardText.enterFieldAfterGroupBy;
  }
  const group = groupMatch?.[1] ?? widget.groupBy;
  if ((widget.kind === "bar" || widget.kind === "donut") && group && !isSupportedGroup(group)) {
    return dashboardText.widgetDoesntSupportGroupingBy(group);
  }

  const orderMatch = fromResults ? query.match(/\border\s+by\s+([a-zA-Z0-9_.]+)/i) : null;
  if (fromResults && /\border\s+by\b/i.test(query) && orderMatch === null) {
    return dashboardText.enterFieldAfterOrderBy;
  }
  const order = orderMatch?.[1];
  if (
    order &&
    (widget.kind !== "table" || !["duration", "name", "status"].includes(order.toLowerCase()))
  ) {
    return dashboardText.widgetDoesntSupportSortingBy(order);
  }

  const measure = fromResults ? query.match(/\bmeasure\s+([a-zA-Z0-9_]+)\s*\(/i)?.[1] : undefined;
  if (fromResults && /\bmeasure\b/i.test(query) && measure === undefined) {
    return dashboardText.enterSupportedMetricAfterMeasure;
  }
  if (measure && !["count", "passrate", "averageduration", "avg"].includes(measure.toLowerCase())) {
    return dashboardText.widgetDoesntSupportMetricYet(measure);
  }

  if (fromResults && /\blimit\b/i.test(query) && !/\blimit\s+\d+/i.test(query)) {
    return dashboardText.enterNumberAfterLimit;
  }

  return undefined;
}

function isSupportedField(field: string) {
  const normalized = field.toLowerCase();
  return supportedFilterFields.has(normalized) || normalized.startsWith("custom.");
}

function isSupportedGroup(field: string) {
  const normalized = field.toLowerCase();
  return supportedGroupFields.has(normalized) || normalized.startsWith("custom.");
}

// The aggregate API gives an explicit measure or group in THQL precedence over the form.
// Match only trailing clauses so that changing a control never rewrites a quoted filter.
const measureClause =
  /\bmeasure\s+(count|passRate|averageDuration|avg)\s*\([^()]*\)(?=\s*(?:limit\s+\d+)?\s*$)/i;
const groupClause =
  /\bgroup\s+by\s+([a-z0-9_.]+)(?=\s*(?:measure\s+\w+\s*\([^()]*\))?\s*(?:limit\s+\d+)?\s*$)/i;
const measures: Record<string, string> = {
  [storedMetrics.count]: "count()",
  [storedMetrics.passRate]: "passRate()",
  [storedMetrics.averageDuration]: "averageDuration()"
};

export function updateWidgetDraft(draft: WidgetDraft, patch: Partial<WidgetDraft>): WidgetDraft {
  const next = { ...draft, ...patch };
  if (!/^\s*from\s+results\b/i.test(next.thql)) return next;
  if (patch.metric && measures[patch.metric]) {
    next.thql = next.thql.replace(measureClause, "measure " + measures[patch.metric]);
  }
  if (patch.groupBy !== undefined) {
    next.thql = next.thql.replace(groupClause, () =>
      patch.groupBy?.trim() ? "group by " + patch.groupBy.trim() : ""
    );
  }
  const metric = next.thql.match(measureClause)?.[1]?.toLowerCase();
  if (metric)
    next.metric =
      metric === "count"
        ? storedMetrics.count
        : metric === "passrate"
          ? storedMetrics.passRate
          : storedMetrics.averageDuration;
  next.groupBy = next.thql.match(groupClause)?.[1] ?? next.groupBy;
  return next;
}
