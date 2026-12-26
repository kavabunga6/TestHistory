import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

export async function checkSettingsHeader(page, width) {
  const activeTab = page.locator(".project-settings__tabs button[aria-current=page]");
  const picker = page.locator(".project-settings__mobile-tab-picker select");
  const showTabs = await activeTab.isVisible();
  const desktop = width === 1440;
  if (desktop) assert.ok(showTabs, "Missing desktop settings tabs");
  if (showTabs) {
    assert.equal(await activeTab.textContent(), "Интеграции");
    const tabs = page.locator(".project-settings__tabs");
    const aligned = await tabs.evaluate((bar, equalWidths) => {
      const buttons = [...bar.querySelectorAll("button")];
      const rects = buttons.map((el) => el.getBoundingClientRect());
      const bounds = bar.getBoundingClientRect();
      const style = getComputedStyle(bar);
      const same = (a, b) => Math.abs(a - b) <= 1;
      return (
        same(rects[0].left, bounds.left + parseFloat(style.paddingLeft)) &&
        same(rects.at(-1).right, bounds.right - parseFloat(style.paddingRight)) &&
        rects.every((rect, i) => {
          const icon = buttons[i].querySelector("svg").getBoundingClientRect();
          const label = buttons[i].querySelector("span").getBoundingClientRect();
          return (
            (!equalWidths || same(rect.width, rects[0].width)) &&
            same(rect.top, rects[0].top) &&
            same(rect.bottom, rects[0].bottom) &&
            same(icon.left - rect.left, rect.right - label.right) &&
            same(icon.top + icon.height / 2, label.top + label.height / 2) &&
            buttons[i].scrollWidth <= buttons[i].clientWidth + 1
          );
        })
      );
    }, desktop);
    assert.ok(aligned, "Project tabs should fill the row with centered labels at " + width + "px");
  } else {
    await picker.waitFor();
    assert.equal(await picker.inputValue(), "integrations");
    assert.equal(await picker.locator("option:checked").textContent(), "Интеграции");
  }
  const centers = await page.locator(".project-settings__summary-item").evaluateAll((items) =>
    items.map((item) => {
      const x = (el) => {
        const r = el.getBoundingClientRect();
        return r.left + r.width / 2;
      };
      return Math.abs(x(item.querySelector("strong")) - x(item.querySelector("span")));
    })
  );
  assert.equal(centers.length, 3);
  assert.ok(
    centers.every((delta) => delta <= 1),
    "Settings counts at " + width + "px " + centers
  );
}

const stages = ["cases", "authoring", "runs", "details", "extras"];
function pageFor(stage, mode, second, saved) {
  const counts = (n = 0) => ({ created: saved ? 0 : n, updated: 0, unchanged: saved ? n : 0 });
  const base = {
    mode,
    status: "complete",
    processed: 1,
    skipped: 0,
    failed: 0,
    conflicts: 0,
    issues: []
  };
  if (stage === "cases")
    return {
      ...base,
      ...counts(1),
      folders: saved || second ? 0 : 3,
      files: 1,
      ...(second ? {} : { nextOffset: 1 })
    };
  if (stage === "authoring")
    return {
      ...base,
      fields: counts(6),
      templates: counts(1),
      sharedSteps: counts(2),
      cases: { created: 0, updated: saved ? 0 : 2, unchanged: saved ? 2 : 0 },
      missingCases: 0
    };
  if (stage === "runs")
    return { ...base, plans: counts(1), runs: counts(2), results: counts(120), missingCases: 0 };
  if (stage === "extras")
    return {
      ...base,
      ...Object.fromEntries(
        [
          "suites",
          "baselines",
          "sections",
          "planEntries",
          "configurations",
          "caseTypes",
          "priorities",
          "statuses",
          "resultFields",
          "resultValues",
          "caseMetadata",
          "runMetadata",
          "changes",
          "files"
        ].map((key) => [key, counts(1)])
      )
    };
  return {
    ...base,
    users: counts(2),
    milestones: counts(1),
    files: counts(3),
    linkedPlans: 0,
    linkedRuns: saved ? 0 : 1,
    unlinked: 0
  };
}

async function checkLog(page, panel, id) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    panel.locator(".rail-job-journal").getByRole("button", { name: "Скачать JSON" }).click()
  ]);
  const raw = await readFile(await download.path(), "utf8");
  assert.doesNotMatch(raw, /synthetic-value|qa@example\.test|continuation|team\.example\.test/);
  const item = JSON.parse(raw);
  assert.equal(item.status, "paused");
  assert.equal(item.id, id);
  assert.equal(item.stage, "runs");
  assert.equal(item.sourceProjectId, 4);
  assert.equal(item.reports.cases.processed, 2);
  assert.equal(item.reports.authoring.processed, 1);
}

async function checkArchive(page, panel) {
  const archive = panel.locator(".rail-archive");
  const path = "**/integrations/testrail/archive**";
  await page.route(path, (route) => {
    const url = new URL(route.request().url());
    assert.equal(route.request().method(), "GET");
    assert.equal(route.request().postData(), null);
    if (url.pathname.endsWith("/a-1/file"))
      return route.fulfill({ body: "Synthetic archive file" });
    const file = url.searchParams.get("kind") === "file";
    const item = file
      ? {
          id: "a-1",
          kind: "file",
          name: "plan.txt",
          ownerId: "tr-P12",
          sourceKey: "file-digest",
          data: { attachmentId: "13" }
        }
      : {
          id: "a-2",
          kind: "change",
          ownerId: "tr-C42",
          sourceKey: "42-3",
          data: { id: 3, title: "Название в TestRail" }
        };
    return route.fulfill({ json: { items: [item] } });
  });
  await archive.locator(":scope > summary").click();
  await archive.getByText("История правок кейсов · 3").click();
  await archive.getByText(/Название в TestRail/).waitFor();
  await archive.getByLabel("Данные архива").selectOption("file");
  await archive.getByText("Дополнительные вложения · plan.txt").click();
  await archive.getByText("ID в источнике · 13").waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    archive.getByRole("button", { name: "Скачать файл" }).click()
  ]);
  assert.equal(download.suggestedFilename(), "plan.txt");
  assert.equal(await readFile(await download.path(), "utf8"), "Synthetic archive file");
  await archive.locator(":scope > summary").click();
  await page.unroute(path);
}

export async function checkProjectImport(page, panel, checkImportLayout) {
  const path = "**/integrations/testrail/jobs**";
  const controls = panel.locator('.rail-stages input[name="stages"]');
  const selected = () =>
    controls.evaluateAll((items) => items.filter((i) => i.checked).map((i) => i.value));
  const preview = panel.getByRole("button", { name: "Предпросмотр импорта", exact: true });
  const apply = panel.getByRole("button", { name: "Импортировать проект", exact: true });
  const summary = panel.getByRole("region", { name: "Результаты импорта проекта" });
  const recheck = summary.getByRole("button", { name: "Повторить проверку", exact: true });
  const calls = [];
  const jobs = [];
  let outcome = "encryption";
  await page.route(path, async (route) => {
    const req = route.request();
    const [, id, action] = new URL(req.url()).pathname.split("/jobs").at(-1).split("/");
    if (req.method() === "GET") {
      assert.equal(req.postData(), null);
      if (!id) return route.fulfill({ json: { items: jobs.map((job) => ({ ...job, log: [] })) } });
      const job = jobs.find((j) => j.id === id);
      assert.ok(job);
      return route.fulfill({ json: { job } });
    }
    assert.equal(req.method(), "POST");
    const body = req.postDataJSON();
    if (outcome === "encryption" || outcome === "outage") {
      if (action) assert.deepEqual([action, body], ["resume", {}]);
      return route.fulfill({
        status: 503,
        json: {
          reason: outcome === "encryption" ? "encryption_required" : "synthetic-value",
          message: "synthetic-value"
        }
      });
    }
    if (action) {
      const job = jobs[0];
      assert.equal(job.id, id);
      assert.deepEqual(body, {});
      if (action === "pause") {
        assert.equal(job.status, "running");
        job.status = "paused";
      } else {
        assert.equal(action, "resume");
        assert.equal(job.status, "paused");
        assert.equal(job.stage, "runs");
        job.status = "partial";
        job.stage = "extras";
        for (const key of stages.slice(2)) job.reports[key] = pageFor(key, "apply", true, false);
        const issue = { runId: 26, testId: 18, reason: "attachment-size" };
        Object.assign(job.reports.details, {
          status: "partial",
          failed: 1,
          skipped: 1,
          unlinked: 1,
          noticeCount: 1,
          issues: []
        });
        job.batches += 3;
        job.log.push(
          { ...issue, kind: "error", stage: "details", batch: 5 },
          {
            runId: 26,
            testId: 67,
            reason: "missing_result",
            kind: "notice",
            stage: "details",
            batch: 5
          }
        );
      }
      return route.fulfill({ json: { job } });
    }
    const { mode, stages: chosen, deployment, sourceProjectId, estimates, previousJobId } = body;
    assert.equal(body.apiKey, "synthetic-value");
    assert.equal(deployment, "server");
    assert.equal(sourceProjectId, 4);
    assert.deepEqual(
      chosen,
      stages.filter((key) => chosen.includes(key))
    );
    for (const key of ["offset", "cursor", "continuation", "stage", "detailed"])
      assert.equal(body[key], undefined);
    calls.push({ mode, chosen, previousJobId });
    if (outcome === "limit")
      return route.fulfill({ status: 413, json: { reason: "synthetic-value" } });
    if (outcome === "expired")
      return route.fulfill({ status: 409, json: { reason: "synthetic-value" } });
    const pause = outcome === "pause";
    const reports = {};
    for (const key of chosen) {
      if (pause && key === "runs") break;
      const report = pageFor(key, mode, true, outcome === "saved");
      if (key === "cases")
        Object.assign(report, {
          processed: 2,
          files: 2,
          folders: outcome === "saved" ? 0 : 3,
          created: outcome === "saved" ? 0 : 2,
          unchanged: outcome === "saved" ? 2 : 0
        });
      reports[key] = report;
    }
    if (mode === "apply") assert.equal(previousJobId, jobs[0].id);
    const job = {
      id: randomUUID(),
      projectId: "project-1",
      sourceProjectId,
      deployment,
      mode,
      estimates,
      stages: chosen,
      stage: pause ? "runs" : chosen.at(-1),
      status: pause ? "running" : "completed",
      needsConnection: false,
      reports,
      createdAt: new Date().toISOString(),
      batches: Object.keys(reports).length + Number(!!reports.cases),
      log: [],
      omitted: 0
    };
    if (outcome === "previewIssues") {
      job.status = "partial";
      Object.assign(reports.cases, { status: "partial", failed: 1, created: 1 });
      Object.assign(reports.details, { status: "partial", skipped: 1, noticeCount: 1 });
      job.log.push(
        { stage: "cases", batch: 1, reason: "invalid-step", caseId: 7, kind: "error" },
        { stage: "details", batch: 5, reason: "missing_result", testId: 67, kind: "notice" }
      );
    }
    jobs.unshift(job);
    await route.fulfill({ status: 202, json: { job } });
  });
  assert.deepEqual(await selected(), stages);
  await panel.getByRole("button", { name: "Снять выбор" }).click();
  assert.equal(await preview.isDisabled(), true);
  await controls.nth(1).check();
  await panel.getByText("только с уже перенесёнными кейсами", { exact: false }).waitFor();
  await controls.nth(3).check();
  await panel.getByText("только к ранее перенесённым прогонам", { exact: false }).waitFor();
  await panel.getByRole("button", { name: "Выбрать всё" }).click();
  await panel.getByText("ключ API хранит в зашифрованном виде", { exact: false }).waitFor();
  await preview.click();
  const encryptionError = panel
    .getByRole("alert")
    .filter({ hasText: "TESTHISTORY_INTEGRATION_MASTER_KEY" });
  await encryptionError.waitFor();
  assert.match(await encryptionError.innerText(), /32 случайных символов/);
  assert.doesNotMatch(await panel.innerText(), /synthetic-value/);
  assert.equal(await apply.count(), 0);
  await checkImportLayout(page, panel, "encryption");
  outcome = "outage";
  await preview.click();
  await panel.getByRole("alert").filter({ hasText: "Сервис временно недоступен" }).waitFor();
  assert.equal(await encryptionError.count(), 0);
  assert.doesNotMatch(await panel.innerText(), /synthetic-value/);
  outcome = "limit";
  await preview.click();
  await panel.getByRole("alert").filter({ hasText: "лимит памяти" }).waitFor();
  assert.equal(await apply.count(), 0);
  outcome = "expired";
  await preview.click();
  await panel.getByRole("alert").filter({ hasText: "та же установка" }).waitFor();
  assert.equal(await apply.count(), 0);
  assert.doesNotMatch(await panel.innerText(), /synthetic-value/);
  outcome = "previewIssues";
  await preview.click();
  await recheck.waitFor();
  assert.equal(await recheck.count(), 1);
  assert.equal(await summary.locator(".rail-progress .project-settings__button").count(), 0);
  assert.equal(await apply.count(), 1);
  const previousJobId = jobs[0].id;
  const beforeRecheck = calls.length;
  outcome = "ready";
  await recheck.click();
  await summary.getByText("Готово", { exact: true }).waitFor();
  assert.equal(await recheck.count(), 0);
  assert.equal(calls.length, beforeRecheck + 1);
  assert.deepEqual(calls.at(-1), { mode: "preview", chosen: stages, previousJobId });
  await apply.waitFor();
  assert.equal(await apply.count(), 1);
  assert.equal(
    calls.some((row) => row.mode === "apply"),
    false
  );
  assert.deepEqual(calls.at(-1).chosen, stages);
  assert.equal(await summary.locator(".rail-progress > li").count(), 5);
  assert.deepEqual(await summary.locator("tbody tr").first().locator("td").allTextContents(), [
    "Создать2",
    "Обновить0",
    "Без изменений0"
  ]);
  await summary.locator("tbody").getByText("История правок кейсов").waitFor();
  await checkImportLayout(page, panel, "project");

  outcome = "pause";
  await apply.click();
  const progress = summary.locator(".rail-progress > li > strong");
  await summary.getByText("В работе", { exact: true }).waitFor();
  assert.equal(await controls.first().isDisabled(), true);
  const id = jobs[0].id;
  const before = calls.length;
  await page.reload({ waitUntil: "domcontentloaded" });
  await panel.getByText("Можно закрыть вкладку.", { exact: false }).waitFor();
  assert.equal(await panel.locator('input[name="apiKey"]').count(), 0);
  assert.deepEqual(await progress.allInnerTexts(), [
    "Завершён",
    "Завершён",
    "В работе",
    "Ожидает",
    "Ожидает"
  ]);
  assert.deepEqual(await summary.locator(".rail-progress-count").allInnerTexts(), [
    "Обработано (2 из 2)",
    "Обработано (10 из 10)",
    "Обработано (0 из 1)",
    "Обработано (0 из 4)",
    "Обработано (0 из 1)"
  ]);
  await panel.getByRole("button", { name: "Приостановить" }).click();
  await summary.getByText("Прервано", { exact: true }).waitFor();
  await checkLog(page, panel, id);
  await page.reload({ waitUntil: "domcontentloaded" });
  await summary.getByText("Прервано", { exact: true }).waitFor();
  outcome = "encryption";
  await panel.getByRole("button", { name: "Продолжить импорт" }).click();
  await encryptionError.waitFor();
  assert.equal(await panel.locator('input[name="apiKey"]').count(), 0);
  assert.equal(jobs[0].status, "paused");
  outcome = "ready";
  await panel.getByRole("button", { name: "Продолжить импорт" }).click();
  await summary.getByText("Есть замечания", { exact: true }).waitFor();
  assert.equal(calls.length, before);
  assert.equal(jobs[0].id, id);
  const error = "Прогон #26 · T18 · Размер вложения не совпадает с заявленным или превышает 2 МиБ.";
  const stage = summary
    .locator(".rail-progress > li")
    .filter({ hasText: "Майлстоуны, пользователи" });
  const toggle = stage.getByRole("button", { name: "Ошибки (1)", exact: true });
  assert.equal(await recheck.count(), 0);
  const notices = stage.getByRole("button", { name: "Замечания (1)", exact: true });
  const inline = stage.locator(".rail-stage-errors li").filter({ hasText: error });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await summary.locator(".rail-issues li").count(), 0);
  await toggle.press("Enter");
  await inline.waitFor();
  await inline.getByText("attachment-size", { exact: true }).waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await toggle.press("Space");
  await inline.waitFor({ state: "hidden" });
  await toggle.click();
  await inline.waitFor();
  assert.equal(await notices.getAttribute("aria-expanded"), "false");
  await notices.press("Enter");
  const notice = stage.locator(".rail-stage-notices li");
  await notice.getByText("missing_result", { exact: true }).waitFor();
  assert.match(await notice.innerText(), /Прогон #26 · T67/);
  assert.doesNotMatch(await notice.innerText(), /T18/);
  assert.equal(await inline.isVisible(), true);
  await notices.press("Space");
  await notice.waitFor({ state: "hidden" });
  assert.equal(await inline.isVisible(), true);
  await notices.click();
  await notice.waitFor();
  assert.equal(calls.length, before);
  await panel.getByText("Журнал задания (2)", { exact: true }).waitFor();
  await panel.getByText("Пакеты (6)", { exact: true }).waitFor();
  await panel.getByText("Показать журнал").click();
  const entry = panel.locator(".rail-job-journal li").filter({ hasText: error });
  await entry.getByText("Пакет 5", { exact: false }).waitFor();
  await entry.getByText("attachment-size", { exact: true }).waitFor();
  await panel.getByText("Показать журнал").click();
  assert.equal(await inline.isVisible(), true);

  if (process.env.TESTHISTORY_UI_CAPTURE_DIR) {
    await page
      .locator(".project-settings")
      .evaluate((node) => node.scrollIntoView({ block: "start" }));
    await page.screenshot({
      path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-retry.png",
      animations: "disabled"
    });
  }
  await panel.getByRole("button", { name: "Подключить TestRail" }).click();
  await panel.getByLabel("Размещение").selectOption("server");
  await panel.getByLabel("Адрес TestRail").fill("https://team.example.test/testrail");
  await panel.getByLabel("Электронная почта или логин").fill("qa@example.test");
  await panel.getByLabel("Ключ API").fill("synthetic-value");
  await panel.getByRole("button", { name: "Получить проекты" }).click();
  await preview.waitFor();
  await checkImportLayout(page, panel, "jobs");
  outcome = "ready";
  await summary.getByRole("button", { name: "Повторить импорт" }).click();
  await summary.getByText("Готово", { exact: true }).waitFor();
  assert.deepEqual(await selected(), ["details", "extras"]);
  assert.deepEqual(calls.at(-1), {
    mode: "apply",
    chosen: ["details", "extras"],
    previousJobId: id
  });
  await panel.getByLabel("Серверные задания").selectOption(id);
  await summary.getByText("Есть замечания", { exact: true }).waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await notices.getAttribute("aria-expanded"), "false");
  assert.equal(calls.length, before + 1);
  await panel.getByRole("button", { name: "Выбрать всё" }).click();
  await preview.click();
  await apply.click();
  await summary.getByText("Готово", { exact: true }).waitFor();
  assert.deepEqual(calls.at(-1).chosen, stages);
  outcome = "saved";
  await preview.click();
  await summary.getByText("Все данные проекта уже перенесены.").waitFor();
  assert.equal(await apply.count(), 0);
  assert.doesNotMatch(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
    /synthetic-value|testhistory:testrail-log/
  );
  await checkArchive(page, panel);
  await page.unroute(path);
}
