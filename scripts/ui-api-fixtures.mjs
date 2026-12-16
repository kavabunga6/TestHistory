import {
  project,
  launch,
  historyPoint,
  result,
  resultDetails,
  results,
  testCase,
  testCases,
  defect,
  defects
} from "./ui-api-fixture-data.mjs";
import {
  createResultDetails,
  createStoredScreenshotResultDetails
} from "./ui-api-fixture-evidence.mjs";
import { createLaunchErrorSummaryFixture } from "./ui-api-fixture-errors.mjs";
import {
  createAnalyticsItem,
  createDashboardWidget,
  createProjectLaunchTrend
} from "./ui-api-fixture-analytics.mjs";
import { createAutomationFixtureResponse } from "./ui-api-fixture-automation.mjs";
import { createCoverageFixture, withCoverageAssignee } from "./ui-api-fixture-coverage.mjs";
import { createTmsFixtureResponse } from "./ui-api-fixtures-tms.mjs";
import {
  baselineLaunch,
  earlierLaunch,
  createLaunchComparisonFixtureResponse
} from "./ui-api-fixtures-comparison.mjs";

const dashboardTrendLaunches = [
  {
    id: "L-1285",
    name: "Сменка · UI · Jenkins #13 · прервано (10 из 50)",
    passed: 8,
    unknown: 2,
    p95: 3250
  },
  { id: "L-1286", name: "Сменка · UI · Jenkins #14", passed: 90, failed: 10, p95: 6320 },
  {
    id: "L-1287",
    name: "Сменка · UI · Jenkins #13 · восстановленный отчёт · прервано (10 из 50)",
    passed: 8,
    unknown: 2,
    p95: 3700
  },
  { id: "L-1288", name: "Сменка · UI · Jenkins #15", passed: 90, failed: 10, p95: 8530 },
  { id: launch.id, name: "Сменка · UI · Jenkins #16" }
].map((item, index) => ({
  ...launch,
  id: item.id,
  name: item.name,
  p95: item.p95,
  branch: index === 1 ? "release/2.1" : launch.branch,
  createdAt: `2026-06-0${index + 1}T09:41:00.000Z`,
  counters:
    item.id === launch.id
      ? { ...launch.counters }
      : {
          broken: 0,
          failed: item.failed ?? 0,
          passed: item.passed,
          skipped: 0,
          unknown: item.unknown ?? 0
        }
}));

function createDashboardTrendFixture() {
  const base = createProjectLaunchTrend();
  const statusCounters = Object.fromEntries(
    Object.keys(launch.counters).map((status) => [
      status,
      dashboardTrendLaunches.reduce((sum, item) => sum + item.counters[status], 0)
    ])
  );
  const total = Object.values(statusCounters).reduce((sum, value) => sum + value, 0);
  return {
    ...base,
    result: {
      ...base.result,
      metrics: {
        ...base.result.metrics,
        count: total,
        statusCounters,
        passRate: statusCounters.passed / total
      },
      series: dashboardTrendLaunches.map((item) => {
        const count = Object.values(item.counters).reduce((sum, value) => sum + value, 0);
        return {
          id: item.id,
          name: item.name,
          createdAt: item.createdAt,
          branch: item.branch,
          metrics: {
            ...base.result.metrics,
            count,
            p95DurationMs: item.p95 ?? base.result.metrics.p95DurationMs,
            statusCounters: item.counters,
            passRate: item.counters.passed / count
          }
        };
      })
    }
  };
}

// A browser page can capture multiple independent screens. Preserve writes across reloads
// of the same screen without sharing one user's saved layout with the next screenshot.
export function createUiFixtureSession(userId = "admin") {
  const preferences = new Map();
  return (pathname, method = "GET", requestBody = null, search = "", screenName = "") => {
    if (pathname !== `/api/v1/projects/${project.id}/dashboard-preferences`) {
      return fixtureResponse(pathname, method, requestBody, search, screenName);
    }
    const invalid = { statusCode: 400, message: "Invalid dashboard preferences", redacted: true };
    if (new URLSearchParams(search).size) return invalid;
    let current = preferences.get(screenName) ?? {
      projectId: project.id,
      userId,
      revision: 0,
      settings: {},
      widgets: null
    };
    if (method === "GET") return structuredClone(current);
    if (method !== "PUT") return undefined;
    let update;
    try {
      update = JSON.parse(requestBody);
    } catch {
      return invalid;
    }
    if (
      !update ||
      Object.keys(update).length !== 3 ||
      !Number.isInteger(update.revision) ||
      update.revision < 0 ||
      !update.settings ||
      typeof update.settings !== "object" ||
      Array.isArray(update.settings) ||
      (update.widgets !== null && !Array.isArray(update.widgets))
    )
      return invalid;
    if (screenName === "dialog-dashboard-widget-conflict" && current.revision === 0) {
      // Another device saved this card after the editor loaded revision zero.
      current = {
        ...current,
        revision: 1,
        settings: {
          "coverage-current": {
            title: "Покрытие критичных кейсов",
            thql: 'priority = "critical"',
            options: { metric: "linked" },
            columns: []
          }
        }
      };
      preferences.set(screenName, current);
    }
    if (update.revision !== current.revision) {
      return { statusCode: 409, message: "Dashboard preferences changed", redacted: true };
    }
    const next = { ...current, ...update, revision: current.revision + 1 };
    preferences.set(screenName, next);
    return structuredClone(next);
  };
}

export const createUiFixtureApiResponse = createUiFixtureSession();

function fixtureResponse(
  pathname,
  method = "GET",
  requestBody = null,
  search = "",
  screenName = ""
) {
  if (method === "POST" && pathname === `/api/v1/launches/${launch.id}/dashboard/aggregate`) {
    const widgets = JSON.parse(requestBody ?? "{}").widgets ?? [];
    return {
      kind: "launch-dashboard-aggregate",
      launchId: launch.id,
      projectId: project.id,
      totalResults: results.length,
      widgets: widgets.map(createDashboardWidget)
    };
  }
  if (method === "POST" && pathname === "/api/v1/analytics/run") {
    return screenName === "dashboard-trend"
      ? createDashboardTrendFixture()
      : createProjectLaunchTrend();
  }
  if (method !== "GET") {
    return undefined;
  }
  if (pathname === `/api/v1/projects/${project.id}/automation-coverage`) {
    return createCoverageFixture(search, paged, paginate);
  }
  const tmsScreen = screenName === "dashboard-automation" ? "test-cases" : screenName;
  const management = createTmsFixtureResponse(pathname, search, tmsScreen, paged);
  if (screenName === "dashboard-automation" && management) {
    if (management.kind === "test-case-list") {
      return { ...management, items: management.items.map(withCoverageAssignee) };
    }
    return withCoverageAssignee(management);
  }
  if (management !== undefined) return management;
  const automation = createAutomationFixtureResponse(pathname, screenName);
  if (automation !== undefined) {
    return automation;
  }
  const comparison = createLaunchComparisonFixtureResponse(pathname, search);
  if (comparison !== undefined) {
    return comparison;
  }
  if (pathname === "/api/v1/projects") {
    return [project];
  }
  if (pathname === `/api/v1/projects/${project.id}/settings/access`) {
    return {
      kind: "project-access-settings",
      project: { ...project, visibility: "private" },
      memberships: [
        {
          id: "admin",
          displayName: "Администратор",
          subject: "admin",
          email: "admin@example.test",
          role: "owner",
          source: "manual",
          status: "active",
          lastActiveAt: "2026-06-03T09:41:00.000Z"
        }
      ],
      apiTokens: [
        {
          id: "token-1",
          name: "Загрузка регрессии",
          prefix: "th_live_83f4",
          ownerSubject: "admin",
          status: "active",
          scopes: ["launches:write", "results:write"],
          createdAt: "2026-06-01T09:41:00.000Z",
          lastUsedAt: "2026-06-03T09:41:00.000Z",
          expiresAt: "2026-12-01T09:41:00.000Z"
        }
      ],
      visibilityPolicies: [],
      integrationProviders: [
        {
          id: "jira-defects",
          name: "Дефекты Jira",
          preset: "jira",
          enabled: true,
          encodeSuffix: true,
          baseUrl: "https://jira.example.test/browse/",
          source: { kind: "issue", matchMode: "all", name: "issue" },
          suffixTemplate: "{value}"
        }
      ],
      customFieldMappings: [
        { id: "owner", field: "owner", source: "label:owner", fallback: "unknown", required: true }
      ]
    };
  }
  if (pathname === `/api/v1/projects/${project.id}/enterprise-access`) {
    return {
      kind: "enterprise-access",
      projectId: project.id,
      oidcProviders: [],
      scimUsers: 0
    };
  }
  if (pathname === `/api/v1/projects/${project.id}/settings/artifacts`) {
    return {
      kind: "project-artifact-settings",
      projectId: project.id,
      retention: {
        attachmentRetentionDays: 14,
        cleanupGraceDays: 3,
        compressRetainedTextArtifacts: true,
        deleteBinaryArtifactsAfterRetention: true,
        retentionPolicies: []
      },
      retentionPolicies: [
        {
          id: "screenshots",
          artifact: "Скриншоты",
          passedDays: 14,
          failedDays: 90,
          quarantinedDays: 120,
          maxSizeMb: 25
        }
      ]
    };
  }
  if (pathname === `/api/v1/projects/${project.id}/launches`) {
    const launchItems =
      screenName === "dashboard-trend"
        ? dashboardTrendLaunches.slice().reverse()
        : screenName === "launch-detail"
          ? [
              launch,
              ...[baselineLaunch, earlierLaunch].map((item) => ({ ...item, branch: launch.branch }))
            ]
          : screenName === "launch-comparison-matrix"
            ? [launch, baselineLaunch, earlierLaunch]
            : screenName === "launch-comparison"
              ? [launch, baselineLaunch]
              : [launch];
    return paged("launch-list", launchItems, { projectId: project.id }, search);
  }
  if (pathname === `/api/v1/launches/${launch.id}/results/${result.uuid}`) {
    return resultDetails;
  }
  if (pathname === `/api/v1/launches/${launch.id}/linked-issues`) {
    return paged(
      "launch-linked-issues",
      [{ id: "PAY-337", resultUuid: result.uuid, resultName: result.name }],
      { launchId: launch.id },
      search
    );
  }
  if (pathname === `/api/v1/launches/${launch.id}/errors/summary`) {
    return createLaunchErrorSummaryFixture(launch, project, results);
  }
  if (pathname === `/api/v1/launches/${launch.id}/charts/duration`) {
    const boundariesMs = [100, 1_000, 10_000, 60_000, 300_000, 1_800_000, 3_600_000];
    const labels = ["<100ms", "100ms-1s", "1s-10s", "10s-1m", "1m-5m", "5m-30m", "30m-1h", "1h+"];
    const durations = results
      .map((item) => item.durationMs)
      .filter((duration) => Number.isFinite(duration) && duration >= 0);
    const buckets = labels.map((label, index) => ({
      label,
      count: durations.filter((duration) => {
        const lower = index === 0 ? 0 : boundariesMs[index - 1];
        const upper = boundariesMs[index] ?? Infinity;
        return duration >= lower && duration < upper;
      }).length
    }));
    return {
      kind: "launch-duration-chart",
      launchId: launch.id,
      projectId: project.id,
      totalResults: results.length,
      measuredResults: durations.length,
      averageDurationMs:
        durations.length === 0
          ? null
          : durations.reduce((sum, duration) => sum + duration, 0) / durations.length,
      buckets
    };
  }
  if (pathname === `/api/v1/launches/${launch.id}/results`) {
    return paged(
      "launch-result-list",
      results,
      {
        launchId: launch.id,
        projectId: project.id
      },
      search
    );
  }
  if (pathname.startsWith(`/api/v1/launches/${launch.id}/results/`)) {
    const resultId = decodeURIComponent(
      pathname.slice(`/api/v1/launches/${launch.id}/results/`.length)
    );
    const index = results.findIndex((item) => item.uuid === resultId);
    if (index < 0) return undefined;
    return screenName === "launch-result-attachment"
      ? createStoredScreenshotResultDetails(results[index], index)
      : createResultDetails(results[index], index);
  }
  if (pathname === "/api/v1/analytics/results") {
    const query = new URLSearchParams(search).get("q")?.trim().toLowerCase() ?? "";
    const matched =
      query === ""
        ? results
        : results.filter((item) =>
            [
              item.name,
              item.fullName,
              item.uuid,
              item.status,
              ...item.labels.tag,
              ...item.labels.owner
            ]
              .join(" ")
              .toLowerCase()
              .includes(query)
          );
    const statusCounters = { failed: 0, broken: 0, passed: 0, skipped: 0, unknown: 0, muted: 0 };
    for (const item of matched) statusCounters[item.status] += 1;
    const averageDurationMs =
      matched.length === 0
        ? null
        : Math.round(matched.reduce((sum, item) => sum + item.durationMs, 0) / matched.length);
    const sortedByDuration = matched
      .slice()
      .sort((left, right) => right.durationMs - left.durationMs);
    const pageRead = paginate(matched.map(createAnalyticsItem), search);
    return {
      kind: "analytics-result-list",
      projectId: project.id,
      page: pageRead.page,
      metrics: {
        total: results.length,
        matched: matched.length,
        statusCounters,
        averageDurationMs,
        flakyCount: 0,
        flakyDataComplete: true,
        slowCount: matched.filter((item) => item.durationMs >= 2_000).length,
        openRisks: statusCounters.failed + statusCounters.broken
      },
      prioritySignals: sortedByDuration
        .filter((item) => item.status === "failed" || item.status === "broken")
        .slice(0, 6)
        .map(createAnalyticsItem),
      slowSignals: sortedByDuration
        .filter((item) => item.durationMs >= 2_000)
        .slice(0, 6)
        .map(createAnalyticsItem),
      items: pageRead.items
    };
  }
  if (pathname === `/api/v1/test-cases/${testCase.id}/history`) {
    return {
      kind: "test-case-history",
      testCaseId: testCase.id,
      projectId: project.id,
      totalPoints: 1,
      returnedPoints: 1,
      omittedPoints: 0,
      page: page(1),
      points: [historyPoint]
    };
  }
  if (pathname === `/api/v1/test-cases/${testCase.id}`) {
    return testCase;
  }
  if (pathname === "/api/v1/test-cases") {
    return paged("test-case-list", testCases, { projectId: project.id }, search);
  }
  if (pathname.startsWith("/api/v1/test-cases/") && pathname.endsWith("/history")) {
    const id = decodeURIComponent(pathname.slice("/api/v1/test-cases/".length, -"/history".length));
    const selected = testCases.find((item) => item.id === id);
    return selected === undefined
      ? undefined
      : {
          kind: "test-case-history",
          testCaseId: id,
          projectId: project.id,
          totalPoints: selected.history.length,
          returnedPoints: selected.history.length,
          omittedPoints: 0,
          page: page(selected.history.length),
          points: selected.history
        };
  }
  if (pathname.startsWith("/api/v1/test-cases/")) {
    const id = decodeURIComponent(pathname.slice("/api/v1/test-cases/".length));
    return testCases.find((item) => item.id === id);
  }
  if (pathname === "/api/v1/defects") {
    return paged("defect-list", defects, { projectId: project.id }, search);
  }
  return undefined;
}

export function createEmptyUiApiResponse(pathname) {
  if (pathname.includes("/launches")) {
    return paged("launch-list", []);
  }
  if (pathname.includes("/test-cases")) {
    return paged("test-case-list", []);
  }
  if (pathname.includes("/defects")) {
    return paged("defect-list", []);
  }
  return { items: [], page: page(0) };
}

function paged(kind, items, extra = {}, search = "") {
  const parameters = new URLSearchParams(search);
  const query = parameters.get("q")?.trim().toLowerCase();
  const status = parameters.get("status")?.trim().toLowerCase();
  const statuses = status?.split(",").map((value) => value.trim());
  const statusFiltered =
    kind === "launch-result-list" && statuses?.length
      ? items.filter((item) => statuses.includes(item.status))
      : items;
  const filtered =
    query === undefined || query === ""
      ? statusFiltered
      : statusFiltered.filter((item) =>
          kind === "launch-result-list"
            ? matchesResultFixtureQuery(item, query)
            : [item.id, item.name, item.title, item.status]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(query)
        );
  return { kind, ...extra, ...paginate(filtered, search) };
}

function matchesResultFixtureQuery(item, query) {
  const terms = query.split(/\s+and\s+/i);
  if (terms.length > 1) return terms.every((term) => matchesResultFixtureQuery(item, term));
  const exact = /^(owner|tag|status)\s*=\s*"([^"]+)"$/i.exec(query);
  if (exact)
    return (exact[1] === "status" ? [item.status] : (item.labels[exact[1]] ?? [])).some(
      (value) => value.toLowerCase() === exact[2]
    );
  const statusSet = /^status\s+in\s+\[([^\]]+)\]$/i.exec(query);
  if (statusSet !== null) {
    const statuses = statusSet[1].split(",").map((value) =>
      value
        .trim()
        .replace(/^['"]|['"]$/g, "")
        .toLowerCase()
    );
    return statuses.includes(item.status);
  }
  const muted = /^muted\s*=\s*(true|false)$/i.exec(query);
  if (muted !== null) {
    return Boolean(item.muted) === (muted[1].toLowerCase() === "true");
  }
  return [item.uuid, item.name, item.fullName, item.status, ...item.labels.tag]
    .join(" ")
    .toLowerCase()
    .includes(query);
}

function paginate(items, search = "", maxLimit = 250) {
  const parameters = new URLSearchParams(search);
  const requestedLimit = Number(parameters.get("limit"));
  const limit =
    Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, maxLimit)
      : Math.max(10, items.length);
  const requestedOffset = Number(parameters.get("cursor") ?? parameters.get("offset") ?? 0);
  const offset = Number.isInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
  const selected = items.slice(offset, offset + limit);
  const hasMore = offset + selected.length < items.length;
  return {
    items: selected,
    page: {
      cursor: parameters.get("cursor"),
      hasMore,
      limit,
      nextCursor: hasMore ? String(offset + selected.length) : null,
      offset,
      returned: selected.length,
      total: items.length
    }
  };
}

function page(total) {
  return {
    cursor: null,
    hasMore: false,
    limit: Math.max(10, total),
    nextCursor: null,
    offset: 0,
    returned: total,
    total
  };
}
