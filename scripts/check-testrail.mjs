import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { checkDetailsImport } from "./check-testrail-details.mjs";
import { checkAuthoringImport } from "./check-testrail-authoring.mjs";
import { checkProjectImport, checkSettingsCounters } from "./check-testrail-project.mjs";
export { checkManualHistory } from "./check-testrail-details.mjs";

export async function checkTestRail(page) {
  const route = "**/integrations/testrail/analyze";
  let tries = 0;
  const project = {
    id: 4,
    name: "Тестирование мобильного приложения с длинным названием проекта",
    suiteMode: 2,
    completed: false
  };
  await page.route(route, async (request) => {
    const body = request.request().postDataJSON();
    if (++tries === 1) return request.fulfill({ status: 422, json: { reason: "http-401" } });
    if (!body.sourceProjectId)
      return request.fulfill({
        json: { projects: [project, { ...project, id: 8, name: "Второй проект" }] }
      });
    assert.equal(body.sourceProjectId, 4);
    assert.equal(body.deployment, "server");
    assert.equal(body.detailed, true);
    return request.fulfill({
      json: {
        report: {
          deployment: "server",
          project,
          status: "partial",
          detailed: true,
          requests: 34,
          issues: [{ endpoint: "get_history_for_case", reason: "http-403", count: 1 }],
          fields: [{ scope: "case", name: "Команда", typeId: 6 }],
          statuses: [{ id: 4, name: "Retest", results: 6 }],
          counts: {
            cases: 2245,
            suites: 3,
            baselines: 1,
            sections: 20,
            runs: 7,
            tests: 999,
            results: 1340,
            attachments: 213
          },
          findings: { typedFields: 1 },
          skipped: []
        }
      }
    });
  });
  const panel = page.locator(".rail-panel");
  await panel.getByRole("button", { name: "Подключить TestRail" }).click();
  const placement = panel.getByLabel("Размещение");
  await placement.focus();
  await placement.press("End");
  await placement.press("Enter");
  if ((await placement.inputValue()) !== "server") await placement.selectOption("server");
  await panel.getByLabel("Адрес TestRail").fill("https://team.example.test/testrail");
  await panel.getByLabel("Электронная почта или логин").fill("qa@example.test");
  await panel.getByLabel("Ключ API").fill("synthetic-value");
  const connect = panel.getByRole("button", { name: "Получить проекты" });
  await connect.click();
  await panel.getByRole("alert").waitFor();
  await measure(page, panel, "error");
  await connect.click();
  await panel.getByLabel("Проверить также").check();
  await panel.getByRole("button", { name: "Анализировать" }).click();
  await panel.getByText("Частичный отчёт").waitFor();
  await panel.getByText("Статусы и число оценок (1)", { exact: true }).waitFor();
  await panel.getByText("Поля проекта (1)", { exact: true }).waitFor();
  assert.equal(await panel.getByText("get_history_for_case", { exact: false }).count(), 1);
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await panel.evaluate(
      (node, size) => node.style.setProperty("--th-font-body-delta", size),
      width === 1440 ? "0px" : "4px"
    );
    await measure(page, panel, "report-" + width);
    await checkSettingsCounters(page, width);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await checkProjectImport(page, panel, checkImportLayout);
  await checkCaseImport(page, panel);
  await checkRunImport(page, panel);
  await checkAuthoringImport(page, panel, checkImportLayout, singleStage(panel, "authoring"));
  await checkDetailsImport(page, panel, checkImportLayout, singleStage(panel, "details"));
  await panel.getByRole("button", { name: "Закрыть", exact: true }).click();
  await panel.evaluate((node) => node.style.removeProperty("--th-font-body-delta"));
  await page.unroute(route);
}

// The browser starts a single job. State and totals on subsequent requests
// come from the server, including when a job was paused between batches.
function singleStage(panel, stage) {
  let job;
  function merge(previous, current) {
    const next = { ...previous, ...current };
    if (previous)
      for (const [key, value] of Object.entries(current)) {
        if (typeof value === "number") next[key] = (previous[key] ?? 0) + value;
        else if (value?.created !== undefined) next[key] = merge(previous[key], value);
      }
    if (!current.nextOffset) delete next.nextOffset;
    return next;
  }
  return {
    path: /\/integrations\/testrail\/jobs(?:\/[\w-]+)?$/,
    pause(route) {
      assert.ok(
        route
          .request()
          .url()
          .endsWith("/" + job.id + "/pause")
      );
      job.status = "paused";
      return route.fulfill({ json: { job } });
    },
    preview: panel.getByRole("button", { name: "Предпросмотр импорта", exact: true }),
    apply: panel.getByRole("button", { name: "Импортировать проект", exact: true }),
    summary: panel.getByRole("region", { name: "Результаты импорта проекта", exact: true }),
    async select(value = stage) {
      const controls = panel.locator('.rail-stages input[name="stages"]');
      await controls.first().waitFor();
      const all = panel.getByRole("button", { name: "Выбрать всё", exact: true });
      if (await all.isVisible()) await all.click();
      await panel.getByRole("button", { name: "Снять выбор", exact: true }).click();
      assert.equal(
        await panel.getByRole("button", { name: "Предпросмотр импорта", exact: true }).isEnabled(),
        false
      );
      await panel.locator('.rail-stages input[name="stages"][value="' + value + '"]').check();
      assert.deepEqual(
        await controls.evaluateAll((inputs) =>
          inputs.filter((input) => input.checked).map((input) => input.value)
        ),
        [value]
      );
    },
    read(route) {
      const req = route.request();
      if (req.method() === "GET") {
        assert.equal(req.postData(), null);
        assert.ok(req.url().endsWith("/" + job.id));
        return {
          mode: job.mode,
          continued: true,
          sourceProjectId: job.sourceProjectId,
          deployment: job.deployment
        };
      }
      assert.equal(req.method(), "POST");
      const body = req.postDataJSON();
      const { mode, sourceProjectId, deployment } = body;
      assert.deepEqual(body.stages, [stage]);
      for (const field of ["offset", "cursor", "continuation", "detailed"])
        assert.equal(body[field], undefined);
      assert.equal(body.apiKey, "synthetic-value");
      if (mode === "apply") assert.equal(body.previousJobId, job.id);
      job = {
        id: randomUUID(),
        projectId: "project-1",
        mode,
        sourceProjectId,
        deployment,
        stages: [stage],
        stage,
        createdAt: new Date().toISOString(),
        reports: {},
        log: [],
        batches: 0,
        omitted: 0,
        estimates: body.estimates
      };
      return { mode, continued: false, sourceProjectId, deployment };
    },
    reply(route, report, failed = false) {
      if (!failed) {
        job.batches++;
        job.log.push(...report.issues.map((issue) => ({ ...issue, stage, batch: job.batches })));
        job.reports[stage] = merge(job.reports[stage], { ...report, issues: [] });
      }
      job.status = failed
        ? "failed"
        : report.nextOffset !== undefined
          ? "running"
          : report.status === "partial"
            ? "partial"
            : "completed";
      if (failed) job.reason = "connection";
      return route.fulfill({ json: { job } });
    }
  };
}

async function checkCaseImport(page, panel) {
  const { path: route, preview, apply, summary, select, read, reply } = singleStage(panel, "cases");
  await select();
  const source = panel.getByLabel("Проект TestRail");
  const calls = [];
  let fail = true;
  let imported = false;
  await page.route(route, async (request) => {
    const { mode, continued, deployment, sourceProjectId } = read(request);
    calls.push([mode, continued, deployment, sourceProjectId]);
    const report = {
      mode,
      status: "complete",
      processed: 2,
      created: imported ? 0 : 1,
      updated: 0,
      unchanged: imported ? 2 : 1,
      conflicts: 0,
      failed: 0,
      skipped: 0,
      files: 1,
      issues: []
    };
    if (imported) return reply(request, report);
    if (sourceProjectId === 8)
      return reply(request, {
        ...report,
        folders: 1,
        processed: 0,
        created: 0,
        unchanged: 0,
        files: 0
      });
    if (!continued) return reply(request, { ...report, folders: 3, nextOffset: 2 });
    if (fail) return reply(request, report, true);
    imported = mode === "apply";
    return reply(request, {
      ...report,
      status: "partial",
      created: 0,
      updated: 1,
      unchanged: 0,
      conflicts: 1,
      issues: [{ caseId: 7, reason: "local_changes" }]
    });
  });

  await preview.click();
  await summary.getByText("Прервано").waitFor();
  assert.equal(await summary.locator("dd").first().innerText(), "2");
  assert.equal(await apply.count(), 0);
  fail = false;
  await preview.click();
  await apply.waitFor();
  assert.equal(
    calls.some(([mode]) => mode === "apply"),
    false
  );
  await source.selectOption("8");
  assert.equal(await summary.count(), 0);
  await preview.click();
  await apply.waitFor();
  assert.equal(await summary.locator("dd").first().innerText(), "0");
  await source.selectOption("4");
  assert.equal(await apply.count(), 0);
  await preview.click();
  await apply.waitFor();
  assert.deepEqual(await summary.locator("dd").allInnerTexts(), [
    "4",
    "1",
    "1",
    "1",
    "1",
    "0",
    "0",
    "2",
    "3"
  ]);
  await summary.getByRole("button", { name: "Замечания (1)", exact: true }).click();
  await summary.getByText("C7", { exact: false }).waitFor();

  await checkImportLayout(page, panel, "preview");

  await apply.click();
  await summary.getByText("Создано").waitFor();
  await summary.getByText("Есть замечания", { exact: true }).waitFor();
  assert.deepEqual(calls.slice(-4), [
    ["preview", false, "server", 4],
    ["preview", true, "server", 4],
    ["apply", false, "server", 4],
    ["apply", true, "server", 4]
  ]);
  assert.equal(await apply.count(), 0);
  await panel.getByLabel("Размещение").selectOption("cloud");
  assert.equal(await panel.getByLabel("Ключ API").inputValue(), "");
  assert.equal(await summary.count(), 0);
  await panel.getByLabel("Адрес TestRail").fill("https://team.testrail.io");
  await panel.getByLabel("Ключ API").fill("synthetic-value");
  await panel.getByRole("button", { name: "Получить проекты" }).click();
  await select();
  await preview.click();
  await summary.getByText("Готово").waitFor();
  assert.deepEqual(calls.at(-1), ["preview", false, "cloud", 4]);
  assert.equal(await apply.count(), 0);
  assert.equal(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage]).includes("synthetic-value")
    ),
    false
  );
  await page.unroute(route);
}

async function checkRunImport(page, panel) {
  const {
    path: route,
    preview,
    apply,
    summary,
    select,
    read,
    reply,
    pause: pauseJob
  } = singleStage(panel, "runs");
  const pausePath = "**/integrations/testrail/jobs/*/pause";
  await page.route(pausePath, pauseJob);
  const calls = [];
  let release;
  const pause = new Promise((resolve) => {
    release = resolve;
  });
  let slow = true;
  let saved = false;
  await page.route(route, async (request) => {
    const { mode, continued, sourceProjectId, deployment } = read(request);
    calls.push([mode, continued, sourceProjectId, deployment]);
    const counts = (created = 0, updated = 0, unchanged = 0) => ({ created, updated, unchanged });
    const report = {
      mode,
      status: "complete",
      processed: 1,
      plans: counts(),
      runs: counts(),
      results: counts(),
      missingCases: 0,
      conflicts: 0,
      failed: 0,
      skipped: 0,
      issues: []
    };
    if (saved)
      return reply(request, {
        ...report,
        plans: counts(0, 0, 1),
        runs: counts(0, 0, 3),
        results: counts(0, 0, 74)
      });
    if (sourceProjectId === 8)
      return reply(request, {
        ...report,
        status: "partial",
        missingCases: 1,
        skipped: 1,
        issues: [{ runId: 4, reason: "no_linked_cases" }]
      });
    if (!continued)
      return reply(request, {
        ...report,
        plans: counts(1),
        runs: counts(2),
        results: counts(68, 1),
        nextOffset: 1
      });
    if (slow) {
      await pause;
      return request.abort().catch(() => {});
    }
    saved = mode === "apply";
    return reply(request, {
      ...report,
      status: "partial",
      runs: counts(0, 1),
      results: counts(2, 0, 3),
      missingCases: 1,
      issues: [{ planId: 12, runId: 48, caseId: 33, reason: "missing_case" }]
    });
  });
  await select();
  assert.equal(await panel.locator(".rail-report").count(), 0);
  await preview.click();
  await summary.getByText("Тест-планы").waitFor();
  assert.equal(await apply.count(), 0);
  await panel.getByRole("button", { name: "Приостановить" }).click();
  await summary.getByText("Прервано").waitFor();
  await page.unroute(pausePath);
  slow = false;
  release();
  assert.equal(await apply.count(), 0);
  await preview.click();
  await apply.waitFor();
  await select("cases");
  assert.equal(await apply.count(), 0);
  await select();
  await panel.getByLabel("Проект TestRail").selectOption("8");
  await preview.click();
  await summary.getByRole("button", { name: "Замечания (1)", exact: true }).click();
  await summary.getByText("Нет связанных кейсов", { exact: false }).waitFor();
  assert.equal(await apply.count(), 0);
  assert.ok(!calls.some(([mode]) => mode === "apply"));
  await panel.getByLabel("Размещение").selectOption("server");
  assert.equal(await summary.count(), 0);
  await panel.getByLabel("Адрес TestRail").fill("https://team.example.test/testrail");
  await panel.getByLabel("Ключ API").fill("synthetic-value");
  await panel.getByRole("button", { name: "Получить проекты" }).click();
  await select();
  await preview.click();
  await apply.waitFor();
  await summary.getByRole("button", { name: "Замечания (1)", exact: true }).click();
  await summary.getByText("План #12 · Прогон #48 · C33", { exact: false }).waitFor();
  assert.deepEqual(await summary.locator("dd").allInnerTexts(), [
    "1",
    "0",
    "0",
    "2",
    "1",
    "0",
    "70",
    "1",
    "3",
    "1",
    "0",
    "0",
    "0"
  ]);
  await checkImportLayout(page, panel, "runs");
  await apply.click();
  await summary.getByText("Импорт проекта", { exact: true }).waitFor();
  await summary.getByText("Есть замечания", { exact: true }).waitFor();
  assert.deepEqual(calls.slice(-4), [
    ["preview", false, 4, "server"],
    ["preview", true, 4, "server"],
    ["apply", false, 4, "server"],
    ["apply", true, 4, "server"]
  ]);
  assert.equal(await apply.count(), 0);
  await preview.click();
  await summary.getByText("Все выбранные данные уже перенесены.", { exact: true }).waitFor();
  assert.equal(await apply.count(), 0);
  await page.unroute(route);
}

async function checkImportLayout(page, panel, kind) {
  const typography = await page.evaluate(
    () => document.documentElement.dataset.testhistoryTypography
  );
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await panel.evaluate(
      (element, size) => {
        document.documentElement.dataset.testhistoryTypography = "enabled";
        element.style.setProperty("--th-font-body", size + "px");
        element.style.setProperty("--th-font-body-delta", size - 14 + "px");
      },
      width === 1024 ? 14 : 18
    );
    await measure(page, panel, kind + "-" + width);
  }
  await panel.evaluate((element, previous) => {
    if (previous === undefined) delete document.documentElement.dataset.testhistoryTypography;
    else document.documentElement.dataset.testhistoryTypography = previous;
    element.style.removeProperty("--th-font-body");
    element.style.removeProperty("--th-font-body-delta");
  }, typography);
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function measure(page, panel, name) {
  await page.evaluate(() => document.fonts.ready);
  const result = await panel.evaluate((section) => {
    const controls = [
      ...section.querySelectorAll(".rail-connection input,.rail-connection select")
    ];
    const rects = controls.map((el) => el.getBoundingClientRect());
    const paired = rects[1].left > rects[0].left + 1;
    const same = (a, b) => Math.abs(a - b) <= 1;
    const aligned = rects.every((r, i) => {
      if (controls[i].closest("label:only-of-type"))
        return same(rects[0].left, r.left) && same(rects[paired ? 1 : 0].right, r.right);
      const peer = rects[paired ? i % 2 : 0];
      const first = rects[paired ? i - (i % 2) : i];
      return (
        same(r.left, peer.left) &&
        same(r.right, peer.right) &&
        same(r.top, first.top) &&
        same(r.bottom, first.bottom)
      );
    });
    const arrows = [...section.querySelectorAll(".rail-select")].every((box) => {
      const style = getComputedStyle(box.querySelector("select"));
      const arrow = box.querySelector("svg").getBoundingClientRect(),
        select = box.querySelector("select").getBoundingClientRect();
      return (
        style.backgroundImage === "none" &&
        parseFloat(style.paddingInlineEnd) >= 40 &&
        same(select.right - arrow.right, 14) &&
        same(select.top + select.height / 2, arrow.top + arrow.height / 2)
      );
    });
    const buttons = [...section.querySelectorAll("form.rail-form > .rail-row button")].map(
      (button) => button.getBoundingClientRect()
    );
    const actions = buttons.every((button) =>
      paired
        ? same(button.top, buttons[0].top) && same(button.bottom, buttons[0].bottom)
        : same(button.left, rects[0].left) && same(button.right, rects[0].right)
    );
    const stages = [...section.querySelectorAll(".rail-stage-options label")].map((label) => ({
      rect: label.getBoundingClientRect(),
      box: label.querySelector("input").getBoundingClientRect(),
      text: label.querySelector("span").getBoundingClientRect()
    }));
    const stageColumns = stages.filter((item) => same(item.rect.top, stages[0].rect.top)).length;
    const stageAlignment = stages.every(({ rect, box, text }, i) => {
      const peer = stages[i % stageColumns];
      const first = stages[i - (i % stageColumns)];
      return (
        same(rect.left, peer.rect.left) &&
        same(rect.right, peer.rect.right) &&
        same(box.left, peer.box.left) &&
        same(box.top, first.box.top) &&
        same(box.width, stages[0].box.width) &&
        same(box.height, stages[0].box.height) &&
        same(text.left, peer.text.left) &&
        same(text.top, first.text.top) &&
        text.left > box.right &&
        text.right <= rect.right + 1
      );
    });
    const progress = [...section.querySelectorAll(".rail-progress > li")].map((row) =>
      [...row.querySelectorAll(":scope > span,:scope > strong")].map((item) =>
        item.getBoundingClientRect()
      )
    );
    const progressAlignment = progress.every((row) =>
      row.every(
        (rect, i) => same(rect.left, progress[0][i].left) && same(rect.right, progress[0][i].right)
      )
    );
    const issuesAligned = [...section.querySelectorAll(".rail-issues-toggle")].every((toggle) => {
      const rect = toggle.getBoundingClientRect();
      const icon = toggle.querySelector("svg").getBoundingClientRect();
      const row = toggle.closest("li").getBoundingClientRect();
      return (
        same(rect.right, row.right) && same(rect.top + rect.height / 2, icon.top + icon.height / 2)
      );
    });
    const totals = [...section.querySelectorAll(".rail-run-totals > div")].map((group) =>
      [...group.querySelectorAll("strong,dl > div")].map((el) => el.getBoundingClientRect())
    );
    const columns = totals.filter((group) => same(group[0].top, totals[0][0].top)).length;
    const projectRows = [...section.querySelectorAll(".rail-project-table tbody tr")].map((row) =>
      [...row.querySelectorAll("td")].map((cell) => cell.getBoundingClientRect())
    );
    const projectAligned = projectRows.every((row) =>
      row.every((cell, i) => {
        const peer = projectRows[0][i];
        return (
          same(cell.top, row[0].top) &&
          same(cell.bottom, row[0].bottom) &&
          same(cell.left, peer.left) &&
          same(cell.right, peer.right)
        );
      })
    );
    const grouped = totals.every((group, i) =>
      group.every((rect, index) => {
        const row = totals[i - (i % columns)][index];
        const col = totals[i % columns][index];
        return (
          same(rect.left, col.left) &&
          same(rect.right, col.right) &&
          same(rect.top, row.top) &&
          same(rect.bottom, row.bottom)
        );
      })
    );
    return {
      stageAlignment,
      issuesAligned,
      progressAlignment,
      projectAligned,
      grouped,
      aligned,
      arrows,
      paired,
      actions,
      overflow: section.scrollWidth > section.clientWidth + 1
    };
  });
  assert.deepEqual(
    result,
    {
      stageAlignment: true,
      issuesAligned: true,
      progressAlignment: true,
      projectAligned: true,
      grouped: true,
      aligned: true,
      arrows: true,
      paired: page.viewportSize().width > 800,
      actions: true,
      overflow: false
    },
    name + " " + JSON.stringify(result)
  );
  if (process.env.TESTHISTORY_UI_CAPTURE_DIR) {
    await panel.screenshot({
      path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-" + name + ".png",
      animations: "disabled"
    });
    if (/^(runs|details|authoring|project)-/.test(name)) {
      const report = panel.locator(".rail-report");
      await report.evaluate((node) => node.scrollIntoView({ block: "start" }));
      await page.screenshot({
        path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-" + name + "-totals.png",
        animations: "disabled"
      });
      if (name.endsWith("-390")) {
        await report
          .getByRole("button", { name: "Импортировать проект", exact: true })
          .evaluate((node) => node.scrollIntoView({ block: "end" }));
        await page.screenshot({
          path:
            process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-" + name.split("-")[0] + "-bottom.png",
          animations: "disabled"
        });
      }
    }
    if (name === "report-390" || name === "preview-390") {
      await panel
        .locator(".rail-report")
        .evaluate((node) => node.scrollIntoView({ block: "start" }));
      await page.screenshot({
        path:
          process.env.TESTHISTORY_UI_CAPTURE_DIR +
          (name === "report-390" ? "/rail-mobile-bottom.png" : "/rail-preview-bottom.png"),
        animations: "disabled"
      });
    }
  }
}
