import assert from "node:assert/strict";
import { test } from "node:test";
import { createUiFixtureApiResponse, createUiFixtureSession } from "./ui-api-fixtures.mjs";

const read = (path, search = "") => createUiFixtureApiResponse(path, "GET", null, search);
const launchId = "L-1289";
const resultsPath = `/api/v1/launches/${launchId}/results`;
const automationBase = "/api/v1/projects/project-1";
const tms = (screen, path, search = "") =>
  createUiFixtureApiResponse(path, "GET", null, search, screen);

const coveragePath = automationBase + "/automation-coverage";
const coverage = (search = "") => tms("dashboard-automation", coveragePath, search);

test("dashboard preferences preserve empty layouts and reject stale or cross-user writes", () => {
  const path = automationBase + "/dashboard-preferences";
  const read = createUiFixtureSession("viewer");
  const save = (body) => read(path, "PUT", JSON.stringify(body));
  const defaults = { revision: 0, settings: {}, widgets: null };
  assert.deepEqual(read(path), { projectId: "project-1", userId: "viewer", ...defaults });
  assert.equal(save({ ...defaults, userId: "admin" }).statusCode, 400);
  assert.equal(read(path, "GET", null, "?userId=admin").statusCode, 400);
  const update = { ...defaults, widgets: [] };
  const saved = save(update);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.widgets, []);
  assert.equal(save(defaults).statusCode, 409);
  assert.deepEqual(read(path), saved);
  assert.equal(read(path, "GET", null, "", "other-screen").revision, 0);
  assert.equal(createUiFixtureSession()(path).revision, 0);
  assert.equal(save({ ...defaults, revision: 1 }).revision, 2);
  assert.equal(read(path).widgets, null);
});

test("automation coverage counts manual cases once and links to matching case and automation details", () => {
  const report = coverage();
  assert.equal(report.kind, "automation-coverage");
  assert.equal(report.projectId, "project-1");
  assert.equal(report.total, 18);
  assert.equal(report.items.length, report.total);
  assert.equal(report.linked, 9);
  assert.equal(report.unlinked, report.total - report.linked);
  assert.equal(report.page.limit, 100);
  assert.equal(report.items[0].id, "TC-1046");
  assert.equal(new Set(report.items.map((item) => item.id)).size, report.total);
  assert.ok(new Set(report.items.map((item) => item.assignee)).size > 1);
  assert.deepEqual(
    new Set(report.items.map((item) => item.priority)),
    new Set(["critical", "high", "medium", "low"])
  );
  assert.equal(report.items.filter((item) => item.automationIds.length > 0).length, report.linked);
  assert.ok(report.items.some((item) => item.automationIds.length > 1));
  const detail = (id) => tms("dashboard-automation", "/api/v1/test-cases/" + id);
  const statuses = new Set();
  for (const item of report.items) {
    const { testCase } = detail(item.id);
    statuses.add(testCase.workflowStatus);
    assert.ok(testCase.manual);
    assert.equal(item.name, testCase.name);
    assert.equal(item.section, testCase.caseProperties.section);
    assert.equal(item.assignee, testCase.caseProperties.assignee);
    assert.deepEqual(item.automationIds, testCase.automationIds ?? []);
    for (const id of item.automationIds)
      assert.ok(detail(id).linkedCases.some((link) => link.id === item.id));
  }
  assert.deepEqual(statuses, new Set(["active", "draft"]));
  assert.equal(read("/api/v1/test-cases").page.total, 100);
  assert.equal(createUiFixtureApiResponse(coveragePath, "POST"), undefined);
  assert.equal(read("/api/v1/projects/other/automation-coverage"), undefined);
});

test("coverage history reflects end-of-day UTC additions and removed links across all ranges", () => {
  const report = coverage();
  assert.equal(report.days, 30);
  assert.equal(report.historyPartial, false);
  const full = coverage("?days=90");
  for (const days of [7, 30, 90]) {
    const { series } = coverage("?days=" + days);
    assert.equal(series.length, days);
    assert.deepEqual(series, full.series.slice(-days));
    assert.deepEqual(series.at(-1), {
      date: "2026-06-03",
      total: report.total,
      linked: report.linked
    });
    assert.ok(series[0].linked < series.at(-1).linked);
    assert.ok(series.some((point, index) => index > 0 && point.linked < series[index - 1].linked));
    series.forEach(({ date, total, linked }, index) => {
      assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(linked >= 0 && linked <= total);
      if (index) assert.equal(Date.parse(date) - Date.parse(series[index - 1].date), 86400000);
    });
  }
});

test("coverage filters and search paginate only the case list, including secondary automation IDs", () => {
  const all = coverage("?filter=all");
  const linked = coverage("?filter=linked");
  const unlinked = coverage("?filter=unlinked");
  assert.equal(linked.page.total, all.linked);
  assert.equal(unlinked.page.total, all.unlinked);
  assert.ok(linked.items.every((item) => item.automationIds.length > 0));
  assert.ok(unlinked.items.every((item) => item.automationIds.length === 0));
  const first = coverage("?q=mob-0003&filter=linked&limit=1");
  assert.deepEqual(first.page, {
    cursor: null,
    offset: 0,
    limit: 1,
    total: 2,
    returned: 1,
    hasMore: true,
    nextCursor: "1"
  });
  assert.equal(first.items[0].id, "TC-1042");
  const next = coverage("?q=mob-0003&limit=1&offset=1");
  assert.equal(next.page.hasMore, false);
  assert.equal(next.page.offset, 1);
  assert.equal(next.page.cursor, "1");
  assert.equal(next.items[0].id, "TC-1045");
  const beyond = coverage("?filter=linked&offset=98&limit=500");
  assert.equal(beyond.page.limit, 500);
  assert.equal(beyond.page.offset, all.linked);
  assert.equal(beyond.page.returned, 0);
  const none = coverage("?filter=unlinked&q=mob-0003");
  assert.equal(none.page.total, 0);
  assert.deepEqual(none.items, []);
  for (const result of [linked, unlinked, first, next, none]) {
    assert.equal(result.total, all.total);
    assert.equal(result.linked, all.linked);
    assert.equal(result.unlinked, all.unlinked);
    assert.deepEqual(result.series, all.series);
  }
  assert.equal(coverage("?q=tc-1047").items[0].id, "TC-1047");
  assert.equal(coverage("?q=" + encodeURIComponent(" СОХРАНЁННОЙ карты ")).items[0].id, "TC-1047");
});

test("coverage THQL uses each day's metadata and link state before narrowing the list", () => {
  const report = (thql, options) => coverage(new URLSearchParams({ thql, ...options }));
  const critical = report('priority = "critical"', { filter: "unlinked" });
  assert.equal(critical.linked, 1);
  assert.equal(critical.page.total, 0);
  assert.deepEqual(critical.series.slice(-2), [
    { date: "2026-06-02", total: 0, linked: 0 },
    { date: "2026-06-03", total: 1, linked: 1 }
  ]);
  const all = coverage();
  const unlinked = report("linked = false");
  assert.equal(unlinked.total, 9);
  assert.deepEqual(
    unlinked.series,
    all.series.map(({ date, total, linked }) => ({
      date,
      total: total - linked,
      linked: 0
    }))
  );
  const removed = report('id = "TC-1047" and linked = true');
  assert.equal(removed.total, 0);
  assert.equal(removed.series.find(({ date }) => date === "2026-05-15").linked, 1);
  assert.equal(removed.series.find(({ date }) => date === "2026-05-16").linked, 0);
  const smoke = report('tag = "smoke" and assignee = "Илья Серов"', { q: "TC-1055" });
  assert.equal(smoke.total, 3);
  assert.equal(smoke.page.total, 1);
  assert.equal(report('tag != "smoke"').total, all.total - smoke.total);
  const byLink = report('automationId = "MOB-0003"');
  assert.equal(byLink.total, 2);
  assert.equal(byLink.historyPartial, true);
  assert.equal(byLink.series.at(-1).partial, undefined);
});

test("coverage sorts before pagination and keeps report totals and history stable", () => {
  const all = coverage();
  const first = {
    name: "TC-1056",
    id: "TC-1059",
    priority: "TC-1042",
    section: "TC-1058",
    assignee: "TC-1059",
    automationCount: "TC-1042"
  };
  for (const [sort, id] of Object.entries(first)) {
    const page = coverage(new URLSearchParams({ sort, order: "desc", limit: 1 }));
    assert.equal(page.items[0].id, id, sort);
    assert.equal(page.page.total, all.total);
    assert.deepEqual(page.series, all.series);
  }
  assert.equal(coverage("?sort=id&order=asc&offset=1&limit=1").items[0].id, "TC-1043");
  assert.equal(coverage("?sort=priority").items[0].priority, "low");
});

test("coverage rejects invalid THQL, unsupported execution fields and unknown sorts", () => {
  for (const thql of ["", "x".repeat(4001), "priority =", 'status = "failed"', 'linked = "true"']) {
    const error = coverage(new URLSearchParams({ thql }));
    assert.equal(error.statusCode, 400);
    assert.ok(error.message);
  }
  assert.equal(coverage("?sort=bad").statusCode, 400);
  assert.equal(coverage("?order=descending").statusCode, 400);
});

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

test("failure dashboard groups drill down to the same unmuted results", () => {
  const query = 'status in ["failed", "broken"] and muted = false';
  const fields = ["status", "owner", "tag"];
  const { widgets } = createUiFixtureApiResponse(
    `/api/v1/launches/${launchId}/dashboard/aggregate`,
    "POST",
    JSON.stringify({
      widgets: fields.map((field) => ({
        id: field,
        kind: "bar",
        metric: "Количество",
        groupBy: field,
        thql: `from results where ${query} group by ${field} measure count()`
      }))
    })
  );
  for (const widget of widgets) {
    assert.equal(widget.filteredCount, 26);
    assert.ok(widget.groups.length > 1);
    for (const { key, value } of widget.groups) {
      const filter = `${query} and ${widget.id} = ${JSON.stringify(key)}`;
      const rows = read(resultsPath, `?limit=50&q=${encodeURIComponent(filter)}`);
      assert.equal(rows.page.total, value, filter);
      assert.ok(
        rows.items.every((item) => !item.muted && ["failed", "broken"].includes(item.status))
      );
    }
  }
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
  assert.deepEqual(
    trend.result.series.map((point) => point.metrics.count),
    [10, 100, 10, 100, 100]
  );
  assert.equal(trend.result.metrics.count, 320);
  assert.equal(trend.result.metrics.passRate, 258 / 320);
  assert.deepEqual(trend.result.metrics.statusCounters, {
    passed: 258,
    failed: 38,
    broken: 8,
    unknown: 8,
    skipped: 8
  });
  assert.equal(trend.result.series[1].branch, "release/2.1");
  assert.equal(trend.result.series[1].metrics.p95DurationMs, 6320);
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
