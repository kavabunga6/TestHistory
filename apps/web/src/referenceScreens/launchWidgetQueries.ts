import { commonText } from "../i18n/commonText.js";
import { dashboardText } from "../i18n/dashboardText.js";
import type { SavedDashboardWidget } from "./DashboardReferenceModel.js";
import { useBoardWidget, useBoardWidgets } from "./WidgetSettings.js";
import { issueQuery } from "./qualityMetrics.js";

export const failureFilter = issueQuery + " and muted = false";
const reportGroups: [string, string][] = [
  ["owner", dashboardText.owners],
  ["tag", commonText.tags],
  ["suite", dashboardText.testSuites]
];
const defaults = [
  { id: "triage-status", title: dashboardText.allFailuresOutsideQuarantine, field: "status" },
  { id: "triage-owner", title: dashboardText.owners, field: "owner" },
  { id: "triage-tag", title: commonText.tags, field: "tag" },
  { id: "triage-duration", title: dashboardText.slowestFailedOrBrokenTests, field: "duration" }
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
    entity: commonText.testResults,
    metric: commonText.count,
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
        if (field === "status") return filtered ? dashboardText.resultsMatchingTheQuery : title;
        if (field === "duration") {
          if (draft.options.sort !== "duration desc")
            return filtered
              ? dashboardText.testsMatchingTheQuery
              : dashboardText.failedOrBrokenTests;
          return filtered ? dashboardText.slowestChecks : title;
        }
        return reportGroups.find(([id]) => id === draft.options.group)?.[1] ?? title;
      },
      options:
        field === "status"
          ? [
              {
                key: "display",
                label: dashboardText.display,
                initial: "all",
                choices: [
                  ["all", dashboardText.totalAndStatuses],
                  ["total", dashboardText.totalOnly]
                ]
              }
            ]
          : field === "duration"
            ? [
                {
                  key: "sort",
                  label: commonText.sortBy,
                  initial: "duration desc",
                  choices: [
                    ["duration desc", dashboardText.slowestFirst],
                    ["duration asc", dashboardText.fastestFirst],
                    ["name asc", commonText.byName],
                    ["status asc", dashboardText.status]
                  ]
                },
                {
                  key: "limit",
                  label: dashboardText.resultsToShow,
                  initial: "10",
                  choices: [
                    ["5", "5"],
                    ["10", "10"],
                    ["20", "20"]
                  ]
                }
              ]
            : [
                {
                  key: "group",
                  label: dashboardText.groupBy,
                  initial: field,
                  choices: reportGroups
                },
                {
                  key: "limit",
                  label: dashboardText.groupsToShow,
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
    title: dashboardText.selectedLaunchOverview,
    includeMutedByDefault: true,
    launchId,
    options: [
      {
        key: "presentation",
        label: dashboardText.display,
        initial: "full",
        choices: [
          ["full", dashboardText.statusesAndProgressBar],
          ["counts", dashboardText.countsOnly],
          ["total", dashboardText.totalOnly]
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
