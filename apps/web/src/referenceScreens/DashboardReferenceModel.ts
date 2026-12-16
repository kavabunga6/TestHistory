import type { DashboardAggregateWidgetKind, PersonalDashboardWidget } from "@testhistory/contracts";
import { BarChart3, Gauge, LineChart, PieChart, Table2, type LucideIcon } from "lucide-react";

import type { ResultStatus } from "../m1Workspace.js";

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
export const statusLabels: Record<ResultStatus, string> = {
  broken: "Сломан",
  failed: "Провален",
  muted: "Карантин",
  passed: "Успешный",
  skipped: "Пропущен",
  unknown: "Неизвестен"
};

export const widgetTypes: WidgetTypeOption[] = [
  {
    id: "metric",
    title: "Число",
    description: "Количество результатов, доля успешных или средняя длительность.",
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false measure count()",
    icon: Gauge
  },
  {
    id: "bar",
    title: "Столбцы",
    description: "Сравнение числа результатов по статусам, тегам или ответственным.",
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false group by status measure count()",
    icon: BarChart3
  },
  {
    id: "line",
    title: "Линия",
    description: "Динамика во времени: стабильность, падения, длительность, flaky.",
    defaultMetric: "passRate",
    thqlTemplate: "from results where muted = false group by date(startedAt) measure passRate()",
    icon: LineChart
  },
  {
    id: "donut",
    title: "Кольцо",
    description: "Доли результатов по статусам, серьёзности или ответственным.",
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false group by status measure count()",
    icon: PieChart
  },
  {
    id: "table",
    title: "Таблица",
    description: "Результаты с переходом к проверке или сводка по группам.",
    defaultMetric: "count",
    thqlTemplate: "from results where muted = false order by status desc limit 20",
    icon: Table2
  }
];

export const emptyDraft: WidgetDraft = {
  entity: "Результаты тестов",
  groupBy: "status",
  metric: "Количество",
  thql: "",
  title: ""
};

export const defaultDashboardWidgets: SavedDashboardWidget[] = [
  {
    entity: "Результаты тестов",
    groupBy: "status",
    id: "dashboard-default-pass-rate",
    kind: "metric",
    metric: "Успешность",
    thql: "from results where muted = false measure passRate()",
    title: "Успешность запуска"
  },
  {
    entity: "Результаты тестов",
    groupBy: "status",
    id: "dashboard-default-statuses",
    kind: "bar",
    metric: "Количество",
    thql: "from results where muted = false group by status measure count()",
    title: "Распределение статусов"
  },
  {
    entity: "Результаты тестов",
    groupBy: "suite",
    id: "dashboard-default-slow-tests",
    kind: "table",
    metric: "Длительность",
    thql: "from results where muted = false order by duration desc limit 5",
    title: "Самые долгие тесты"
  }
];
