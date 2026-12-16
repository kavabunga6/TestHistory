import type { SavedDashboardWidget } from "./DashboardReferenceModel.js";
import { useBoardWidget, useBoardWidgets } from "./WidgetSettings.js";
import { issueQuery } from "./qualityMetrics.js";

export const failureFilter = issueQuery + " and muted = false";
const reportGroups: [string, string][] = [
  ["owner", "Ответственные"],
  ["tag", "Теги"],
  ["suite", "Наборы тестов"]
];
const defaults = [
  { id: "triage-status", title: "Все сбои без карантина", field: "status" },
  { id: "triage-owner", title: "Ответственные", field: "owner" },
  { id: "triage-tag", title: "Теги", field: "tag" },
  { id: "triage-duration", title: "Самые долгие проверки со сбоем", field: "duration" }
];

export function launchWidget(
  id: string,
  title: string,
  thql: string,
  groupBy: string,
  order?: string
): SavedDashboardWidget {
  return {
    id,
    title,
    kind: order ? "table" : "bar",
    entity: "Результаты тестов",
    metric: "Количество",
    groupBy,
    thql:
      "from results" +
      (thql ? " where " + thql : "") +
      (order ? " order by " + order : " group by " + groupBy + " measure count()")
  };
}

export const failureWidgets = defaults.map(({ id, title, field }) =>
  launchWidget(
    id,
    title,
    failureFilter,
    field,
    field === "duration" ? "duration desc limit 10" : undefined
  )
);

export function useFailureWidgets(launchId?: string) {
  const settings = useBoardWidgets(
    defaults.map(({ field, id, title }) => ({
      id,
      title,
      source: "launch",
      launchId,
      defaultThql: failureFilter,
      customTitle: (draft) => {
        const filtered = draft.thql.trim() !== failureFilter;
        if (field === "status") return filtered ? "Результаты по запросу" : title;
        if (field === "duration") {
          if (draft.options.sort !== "duration desc")
            return filtered ? "Проверки по запросу" : "Проверки со сбоем";
          return filtered ? "Самые долгие проверки" : title;
        }
        return reportGroups.find(([id]) => id === draft.options.group)?.[1] ?? title;
      },
      options:
        field === "status"
          ? [
              {
                key: "display",
                label: "Отображение",
                initial: "all",
                choices: [
                  ["all", "Итог и статусы"],
                  ["total", "Только итог"]
                ]
              }
            ]
          : field === "duration"
            ? [
                {
                  key: "sort",
                  label: "Сортировать по",
                  initial: "duration desc",
                  choices: [
                    ["duration desc", "Сначала долгие"],
                    ["duration asc", "Сначала быстрые"],
                    ["name asc", "Названию"],
                    ["status asc", "Статусу"]
                  ]
                },
                {
                  key: "limit",
                  label: "Показывать результатов",
                  initial: "10",
                  choices: [
                    ["5", "5"],
                    ["10", "10"],
                    ["20", "20"]
                  ]
                }
              ]
            : [
                { key: "group", label: "Группировка", initial: field, choices: reportGroups },
                {
                  key: "limit",
                  label: "Показывать групп",
                  initial: "5",
                  choices: [
                    ["3", "3"],
                    ["5", "5"],
                    ["10", "10"],
                    ["30", "30"]
                  ]
                }
              ]
    }))
  );
  const requests = defaults.map(({ id, field }, index) => {
    const { value, title, thql } = settings[index]!;
    return launchWidget(
      id,
      title,
      thql,
      value("group") || field,
      field === "duration" ? value("sort") + " limit " + value("limit") : undefined
    );
  });
  return { settings, requests };
}

// The aggregate skips muted results unless the query explicitly addresses quarantine.
export function launchResultFilter(thql: string, extra?: string) {
  let base = thql;
  if (thql !== failureFilter) {
    const mentionsMuted = /\bmuted\s*(?:!?=|in\b)/i.test(
      thql.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "")
    );
    base = thql ? "(" + thql + ")" : "";
    if (!mentionsMuted) base += (base ? " and " : "") + "muted = false";
  }
  return extra ? base + " and " + extra : base;
}

export function useLaunchSummary(launchId?: string) {
  const id = "personal-launch-summary";
  const config = useBoardWidget({
    id,
    source: "launch",
    title: "Обзор выбранного запуска",
    includeMutedByDefault: true,
    launchId,
    options: [
      {
        key: "presentation",
        label: "Отображение",
        initial: "full",
        choices: [
          ["full", "Статусы и шкала"],
          ["counts", "Только счётчики"],
          ["total", "Только итог"]
        ]
      }
    ]
  });
  return {
    config,
    id,
    request: config.thql ? launchWidget(id, config.title, config.thql, "status") : undefined
  };
}
