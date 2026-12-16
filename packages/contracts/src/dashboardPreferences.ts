import type { DashboardAggregateWidgetKind } from "./dashboardAggregate.js";

export type DashboardWidgetSettings = {
  title: string;
  thql: string;
  options: Record<string, string>;
  columns: string[];
};

export type PersonalDashboardWidget = {
  id: string;
  kind: DashboardAggregateWidgetKind;
  title: string;
  entity: string;
  metric: string;
  groupBy: string;
  thql: string;
};

export type DashboardPreferences = {
  projectId: string;
  userId: string;
  revision: number;
  settings: Record<string, DashboardWidgetSettings>;
  /** null uses the application defaults. An empty array is an intentionally empty dashboard. */
  widgets: PersonalDashboardWidget[] | null;
};

export type DashboardPreferencesUpdate = Pick<
  DashboardPreferences,
  "revision" | "settings" | "widgets"
>;
