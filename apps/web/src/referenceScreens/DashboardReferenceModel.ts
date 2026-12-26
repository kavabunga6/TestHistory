import { dashboardText } from "../i18n/dashboardText.js";
import {
  storedResultsEntity,
  storedMetrics,
  storedDefaultTitles
} from "./dashboardStorageValues.js";
import type { DashboardAggregateWidgetKind, PersonalDashboardWidget } from "@testhistory/contracts";
import { BarChart3, Gauge, LineChart, PieChart, Table2, type LucideIcon } from "lucide-react";

export type WidgetKind = DashboardAggregateWidgetKind;
export type MetricKind = "count" | "passRate" | "averageDuration" | "retryCount";

export type WidgetTypeOption = {
  id: WidgetKind;
  title: string;
  description: string;
  defaultMetric: MetricKind;
  thqlTemplate: string;
  icon: LucideIcon;
};

export type WidgetDraft = Omit<PersonalDashboardWidget, "id" | "kind">;
export type SavedDashboardWidget = PersonalDashboardWidget;

export const dashboardWidgetStorageKey = "testhistory.dashboard.widgets.v1";
export const widgetTypes: WidgetTypeOption[] = [
  {
    id: "metric",
    title: dashboardText.number,
    description: dashboardText.resultCountPassRateOr,
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false measure count()",
    icon: Gauge
  },
  {
    id: "bar",
    title: dashboardText.barChart,
    description: dashboardText.compareResultCountsByStatus,
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false group by status measure count()",
    icon: BarChart3
  },
  {
    id: "line",
    title: dashboardText.lineChart,
    description: dashboardText.trackStabilityFailuresDurationFlakiness,
    defaultMetric: "passRate",
    thqlTemplate: "from results where muted = false group by date(startedAt) measure passRate()",
    icon: LineChart
  },
  {
    id: "donut",
    title: dashboardText.donutChart,
    description: dashboardText.showShareResultsByStatus,
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false group by status measure count()",
    icon: PieChart
  },
  {
    id: "table",
    title: dashboardText.table,
    description: dashboardText.showResultsLinksIndividualTests,
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false order by status desc limit 20",
    icon: Table2
  }
];

export const emptyDraft: WidgetDraft = {
  entity: storedResultsEntity,
  groupBy: "status",
  metric: storedMetrics.count,
  thql: "",
  title: ""
};

export const defaultDashboardWidgets: SavedDashboardWidget[] = [
  {
    entity: storedResultsEntity,
    groupBy: "status",
    id: "dashboard-default-pass-rate",
    kind: "metric",
    metric: storedMetrics.legacyPassRate,
    thql: "from results where muted = false measure passRate()",
    title: storedDefaultTitles.passRate
  },
  {
    entity: storedResultsEntity,
    groupBy: "status",
    id: "dashboard-default-statuses",
    kind: "bar",
    metric: storedMetrics.count,
    thql: "from results where muted = false group by status measure count()",
    title: storedDefaultTitles.statuses
  },
  {
    entity: storedResultsEntity,
    groupBy: "suite",
    id: "dashboard-default-slow-tests",
    kind: "table",
    metric: storedMetrics.legacyDuration,
    thql: "from results where muted = false order by duration desc limit 5",
    title: storedDefaultTitles.slowTests
  }
];
