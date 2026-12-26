import { commonText } from "../i18n/commonText.js";
import { dashboardText } from "../i18n/dashboardText.js";
import type { DashboardAggregateGroup } from "@testhistory/contracts";
import { formatStatus } from "../resultStatus.js";
import type { SavedDashboardWidget } from "./DashboardReferenceModel.js";
import {
  storedDefaultTitles,
  storedMetrics,
  storedResultsEntity,
  unspecifiedGroup
} from "./dashboardStorageValues.js";

export function widgetTitle(widget: Pick<SavedDashboardWidget, "id" | "title">) {
  const { id, title } = widget;
  if (id === "dashboard-default-pass-rate" && title === storedDefaultTitles.passRate)
    return dashboardText.launchPassRate;
  if (id === "dashboard-default-statuses" && title === storedDefaultTitles.statuses)
    return dashboardText.statusBreakdown;
  if (id === "dashboard-default-slow-tests" && title === storedDefaultTitles.slowTests)
    return dashboardText.slowestTests;
  return title;
}

export function entityLabel(entity: string) {
  return entity === storedResultsEntity ? commonText.testResults : entity;
}

const labels = new Map<string, string>([
  [storedMetrics.count, commonText.count],
  [storedMetrics.passRate, dashboardText.passRate],
  [storedMetrics.averageDuration, commonText.averageDuration],
  [storedMetrics.retryCount, dashboardText.retryCount],
  [storedMetrics.legacyPassRate, commonText.passRate],
  [storedMetrics.legacyDuration, commonText.duration]
]);
export function metricLabel(metric: string) {
  return labels.get(metric) ?? metric;
}

export function dashboardGroupLabel(group: DashboardAggregateGroup) {
  if (group.status) return formatStatus(group.status);
  if (group.key === "__remaining_groups__") return dashboardText.otherGroups;
  if (group.key === unspecifiedGroup) return dashboardText.unspecifiedGroup;
  if (group.key === "Unassigned") return commonText.unassigned;
  return group.label;
}
