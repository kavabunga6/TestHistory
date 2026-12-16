import assert from "node:assert/strict";
import { test } from "node:test";
import { createUiFixtureApiResponse } from "./ui-api-fixtures.mjs";

const read = (path, search = "") => createUiFixtureApiResponse(path, "GET", null, search);
const launchId = "L-1289";
const resultsPath = `/api/v1/launches/${launchId}/results`;
const automationBase = "/api/v1/projects/project-1";
const tms = (screen, path, search = "") =>
  createUiFixtureApiResponse(path, "GET", null, search, screen);

test("manual case screenshots connect a paged catalog, revisions and real result evidence", () => {
  const base = "/api/v1/test-cases";
  const first = tms("test-cases", base, "?limit=25&includeFolders=true");
  assert.equal(first.items.length, 25);
  assert.equal(first.page.total, 27);
  assert.equal(first.folders.find(({ path }) => path === "Оплата").count, 5);
  assert.equal(
    tms("test-cases", base, "?limit=25&cursor=" + first.page.nextCursor).items.length,
    2
  );
  const item = tms("selected-test-case", base + "/TC-1042");
  const target = tms("selected-test-case-history", base + "/" + item.testCase.automationId);
  assert.equal(item.automations.length, 2);
  assert.deepEqual(
    item.automations.map((entry) => entry.id),
    item.testCase.automationIds
  );
  for (const link of item.automations) {
    const source = tms("selected-test-case-history", base + "/" + link.id);
    assert.ok(source.linkedCases.some((entry) => entry.id === item.id));
    assert.equal(link.totalResults, source.history.length);
    assert.equal(link.lastStatus, source.history.at(-1).status);
    assert.deepEqual(
      item.history.filter((point) => point.testCaseId === link.id),
      source.history
    );
  }
  assert.equal(
    item.automations.reduce((sum, link) => sum + link.totalResults, 0),
    item.totalResults
  );
  assert.equal(item.history.length, item.totalResults);
  assert.equal(new Set(item.history.map((point) => point.attemptKey)).size, item.totalResults);
  const latest = item.history.at(-1);
  const result = tms(
    "selected-test-case",
    "/api/v1/launches/" + latest.launchId + "/results/" + latest.resultUuid
  );
  assert.equal(result.testCaseId, target.id);
  assert.equal(result.status, item.lastStatus);
  const revisions = automationBase + "/test-cases/" + item.id + "/revisions";
  const list = tms("selected-test-case-changes", revisions).items;
  assert.equal(list.length, 3);
  assert.ok(list.every((entry) => !("snapshot" in entry)));
  const [current, previous] = list.map(
    ({ id }) => tms("selected-test-case-changes", revisions + "/" + id).snapshot
  );
  assert.deepEqual(current.manualSteps, item.testCase.manualSteps);
  assert.notDeepEqual(previous.manualSteps, current.manualSteps);
  assert.equal(read(base).page.total, 100);
});

test("run screenshots use valid plan, milestone and case links, including a failure comment", () => {
  const { items: plans } = tms("test-plans", automationBase + "/test-plans");
  const { items: milestones } = tms("milestones", automationBase + "/milestones");
  const { items: runs } = tms("test-runs", automationBase + "/test-runs");
  assert.ok(plans.some(({ selector }) => selector.thql));
  assert.ok(plans.some(({ selector }) => selector.tags));
  assert.deepEqual(
    runs[0].cases.map((item) => item.id),
    plans[0].selector.testCaseIds
  );
  assert.equal(runs[0].cases[0].result, "failed");
  assert.match(runs[0].cases[0].comment, /PAY-337/);
  for (const run of runs) {
    assert.ok(plans.some((plan) => plan.id === run.testPlanId));
    assert.ok(milestones.some((item) => item.id === run.milestoneId));
    for (const item of run.cases) {
      const current = tms("test-run", "/api/v1/test-cases/" + item.id);
      assert.equal(item.name, current.name);
      assert.equal(item.automationId, current.testCase.automationId);
      assert.deepEqual(item.automationIds, current.testCase.automationIds);
    }
  }
});

function maxStepDepth(steps, depth = 1) {
  return Math.max(
    0,
    ...steps.map((step) => Math.max(depth, maxStepDepth(step.steps ?? [], depth + 1)))
  );
}

function collectAttachments(steps) {
  return steps.flatMap((step) => [
    ...(step.attachments ?? []),
    ...collectAttachments(step.steps ?? [])
  ]);
}

function assertStepTiming(steps, parent) {
  for (const step of steps) {
    assert.ok(step.start <= step.stop, `Invalid duration: ${step.name}`);
    if (parent !== undefined) {
      assert.ok(step.start >= parent.start, `Step starts before parent: ${step.name}`);
      assert.ok(step.stop <= parent.stop, `Step ends after parent: ${step.name}`);
    }
    assertStepTiming(step.steps ?? [], step);
  }
}

test("UI fixture exposes 100 varied results with navigable details and evidence", () => {
  const launch = read("/api/v1/projects/project-1/launches").items[0];
  const page = read(resultsPath, "?limit=100");

  assert.equal(page.page.total, 100);
  assert.equal(page.items.length, 100);
  assert.equal(new Set(page.items.map((item) => item.uuid)).size, 100);
  assert.deepEqual(launch.counters, {
    broken: 8,
    failed: 18,
    passed: 62,
    skipped: 8,
    unknown: 4
  });
  assert.deepEqual(
    Object.fromEntries(
      Object.keys(launch.counters).map((status) => [
        status,
        page.items.filter((item) => item.status === status).length
      ])
    ),
    launch.counters
  );
  assert.deepEqual(
    new Set(page.items.map((item) => item.labels.layer[0])),
    new Set(["UI", "API", "E2E"])
  );
  for (const code of new Set(page.items.map((item) => item.uuid.split("-")[0]))) {
    assert.ok(
      page.items.some(
        (item) => item.uuid.startsWith(`${code}-`) && ["failed", "broken"].includes(item.status)
      ),
      `No problematic result for ${code}`
    );
  }

  for (const item of page.items) {
    const details = read(`${resultsPath}/${item.uuid}`);
    assert.equal(details.uuid, item.uuid);
    assert.ok(details.attachments.length >= 2);
    assert.ok(maxStepDepth(details.steps) >= 2);
    assert.ok(collectAttachments(details.steps).length >= 2);
    assertStepTiming(details.steps);
  }
  const selected = read(`${resultsPath}/PAY-1042`);
  assert.ok(maxStepDepth(selected.steps) >= 6);
  assert.ok(selected.attachments.some((attachment) => attachment.type === "video/mp4"));
  assert.ok(
    selected.attachments.some((attachment) => attachment.previewUrl?.startsWith("data:image/"))
  );
  let failedStep = selected.steps.find((step) => step.status === "failed");
  while (failedStep?.steps?.some((step) => step.status === "failed")) {
    failedStep = failedStep.steps.find((step) => step.status === "failed");
  }
  assert.equal(failedStep?.name, "Проверить итоговое состояние");
  assert.equal(failedStep.statusDetails.message, selected.statusDetails.message);
  assert.equal(failedStep.statusDetails.trace, selected.statusDetails.trace);
});

test("UI fixture pagination, analytics and dashboard agree on 100 results", () => {
  const first = read(resultsPath, "?limit=25");
  const second = read(resultsPath, `?limit=25&cursor=${first.page.nextCursor}`);
  assert.equal(first.page.total, 100);
  assert.equal(first.items.length, 25);
  assert.equal(second.items.length, 25);
  assert.equal(new Set([...first.items, ...second.items].map((item) => item.uuid)).size, 50);

  const failed = read(resultsPath, "?limit=25&status=failed");
  assert.equal(failed.page.total, 18);
  assert.ok(failed.items.every((item) => item.status === "failed"));
  const broken = read(resultsPath, "?limit=25&status=broken");
  assert.equal(broken.page.total, 8);
  const brokenWithUnknown = read(resultsPath, "?limit=25&status=broken,unknown");
  assert.equal(brokenWithUnknown.page.total, 12);
  assert.ok(brokenWithUnknown.items.every((item) => ["broken", "unknown"].includes(item.status)));
  const problematic = read(
    resultsPath,
    `?limit=25&q=${encodeURIComponent('status in ["failed", "broken"]')}`
  );
  assert.equal(problematic.page.total, 26);
  const errorSummary = read(`/api/v1/launches/${launchId}/errors/summary`);
  assert.equal(errorSummary.totalResults, 100);
  assert.equal(errorSummary.failedResults + errorSummary.brokenResults, 26);
  assert.equal(
    errorSummary.groups.reduce((total, group) => total + group.failed + group.broken, 0),
    26
  );
  assert.ok(
    errorSummary.groups.some((group) =>
      group.examples.some((example) => example.resultUuid === "PAY-1042")
    )
  );
  const quarantined = read(resultsPath, "?limit=25&q=muted%20%3D%20true");
  assert.equal(quarantined.page.total, 0);

  const analytics = read("/api/v1/analytics/results", "?limit=50");
  assert.equal(analytics.metrics.total, 100);
  assert.equal(analytics.metrics.matched, 100);
  assert.equal(analytics.page.total, 100);
  assert.equal(analytics.items.length, 50);
  assert.equal(analytics.metrics.openRisks, 26);
  assert.equal(analytics.metrics.statusCounters.passed, 62);

  const projectTrend = createUiFixtureApiResponse("/api/v1/analytics/run", "POST", "{}");
  assert.equal(projectTrend.result.metrics.count, analytics.metrics.total);
  assert.equal(projectTrend.result.series[0].id, launchId);
  assert.equal(projectTrend.result.series[0].metrics.passRate, 0.62);

  const aggregate = createUiFixtureApiResponse(
    `/api/v1/launches/${launchId}/dashboard/aggregate`,
    "POST",
    JSON.stringify({
      widgets: [
        {
          id: "pass",
          kind: "metric",
          metric: "Успешность",
          groupBy: "status",
          thql: "from results measure passRate()"
        },
        {
          id: "status",
          kind: "bar",
          metric: "Количество",
          groupBy: "status",
          thql: "from results group by status measure count()"
        },
        {
          id: "slow",
          kind: "table",
          metric: "Длительность",
          groupBy: "suite",
          thql: "from results order by duration desc limit 5"
        }
      ]
    })
  );
  assert.equal(aggregate.totalResults, 100);
  assert.equal(aggregate.widgets[0].passRate, 62);
  assert.equal(
    aggregate.widgets[1].groups.reduce((sum, group) => sum + group.value, 0),
    100
  );
  assert.equal(aggregate.widgets[2].tableRows.length, 5);
  assert.ok(
    aggregate.widgets[2].tableRows[0].durationMs >= aggregate.widgets[2].tableRows[1].durationMs
  );
});

test("dashboard trend screenshot fixture isolates five launches and keeps selected data consistent", () => {
  const launchList = "/api/v1/projects/project-1/launches";
  const defaultList = read(launchList, "?limit=100");
  const dashboardList = createUiFixtureApiResponse(
    launchList,
    "GET",
    null,
    "?limit=100",
    "dashboard-trend"
  );
  const trend = createUiFixtureApiResponse(
    "/api/v1/analytics/run",
    "POST",
    JSON.stringify({ query: { entity: "results", projectId: "project-1" } }),
    "",
    "dashboard-trend"
  );

  assert.equal(defaultList.page.total, 1);
  assert.equal(dashboardList.page.total, 5);
  assert.equal(trend.result.series.length, 5);
  assert.deepEqual(
    trend.result.series.map((point) => point.metrics.passRate),
    [0.8, 0.9, 0.8, 0.9, 0.62]
  );
  assert.ok(trend.result.series[2].name.includes("восстановленный отчёт"));
  assert.ok(trend.result.series[0].name.includes("прервано (10 из 50)"));
  assert.deepEqual(
    new Set(dashboardList.items.map((item) => item.id)),
    new Set(trend.result.series.map((item) => item.id))
  );
  assert.equal(dashboardList.items[0].id, launchId);
  assert.deepEqual(dashboardList.items[0].counters, defaultList.items[0].counters);
  assert.equal(trend.result.series.at(-1).metrics.count, 100);
  assert.equal(trend.result.metrics.count, 500);
});

test("automation screenshot fixtures retain the empty state and populate all review tabs", () => {
  const paths = [
    `${automationBase}/test-plans`,
    `${automationBase}/automation-jobs`,
    `${automationBase}/integrations/notifications`,
    `${automationBase}/integrations/issue-trackers`,
    `${automationBase}/integration-deliveries`
  ];
  for (const path of paths) {
    const empty = createUiFixtureApiResponse(path, "GET", null, "", "automation");
    const filled = createUiFixtureApiResponse(path, "GET", null, "", "automation-plans");
    assert.equal(empty.items.length, 0, `${path} must stay empty in automation.png`);
    assert.ok(filled.items.length > 0, `${path} must be populated in automation tabs`);
  }

  const plans = createUiFixtureApiResponse(paths[0], "GET", null, "", "automation-plans");
  const jobs = createUiFixtureApiResponse(paths[1], "GET", null, "", "automation-jobs");
  const notifications = createUiFixtureApiResponse(
    paths[2],
    "GET",
    null,
    "",
    "automation-integrations"
  );
  const trackers = createUiFixtureApiResponse(paths[3], "GET", null, "", "automation-integrations");
  const deliveries = createUiFixtureApiResponse(
    paths[4],
    "GET",
    null,
    "",
    "automation-integrations"
  );

  assert.deepEqual(
    plans.items.map((item) => item.status),
    ["active", "active", "disabled"]
  );
  assert.deepEqual(
    new Set(jobs.items.map((item) => item.status)),
    new Set(["succeeded", "running", "failed", "queued"])
  );
  assert.ok(jobs.items.every((item) => plans.items.some((plan) => plan.id === item.testPlanId)));
  assert.equal(notifications.items.length, 2);
  assert.equal(trackers.items.length, 2);
  assert.deepEqual(
    new Set(deliveries.items.map((item) => item.status)),
    new Set(["delivered", "retrying"])
  );
});

test("comparison screenshot fixture adds a baseline only to its own launch list", () => {
  const launchList = `/api/v1/projects/project-1/launches`;
  assert.equal(read(launchList, "?limit=100").items.length, 1);

  const comparisonList = createUiFixtureApiResponse(
    launchList,
    "GET",
    null,
    "?limit=100",
    "launch-comparison"
  );
  assert.deepEqual(
    comparisonList.items.map((item) => item.id),
    ["L-1289", "L-1288"]
  );

  const response = createUiFixtureApiResponse(
    `/api/v1/projects/project-1/launches/compare`,
    "GET",
    null,
    "?baseLaunchId=L-1288&targetLaunchId=L-1289&limit=25&offset=0",
    "launch-comparison"
  );
  assert.equal(response.kind, "launch-comparison");
  assert.equal(response.page.total, 5);
  assert.equal(response.summary.regressed, 2);
  assert.ok(response.rows.some((row) => row.change === "fixed"));
  assert.ok(response.rows.some((row) => row.change === "regressed"));
});

test("matrix screenshot fixture shows an intermediate-only test across three launches", () => {
  const launchList = createUiFixtureApiResponse(
    `/api/v1/projects/project-1/launches`,
    "GET",
    null,
    "?limit=100",
    "launch-comparison-matrix"
  );
  assert.deepEqual(
    launchList.items.map((item) => item.id),
    ["L-1289", "L-1288", "L-1287"]
  );
  const response = createUiFixtureApiResponse(
    `/api/v1/projects/project-1/launches/compare/matrix`,
    "GET",
    null,
    "?launchIds=L-1287%2CL-1288%2CL-1289&focus=all&limit=25&offset=0",
    "launch-comparison-matrix"
  );
  assert.equal(response.kind, "launch-comparison-matrix");
  assert.equal(response.summary.testCases, 6);
  assert.deepEqual(
    response.rows
      .find((row) => row.testCaseId === "PAY-1047")
      ?.points.map((point) => point?.status ?? null),
    [null, "failed", null]
  );
});
