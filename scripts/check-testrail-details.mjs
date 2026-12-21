import assert from "node:assert/strict";

export async function checkManualHistory(page, baseUrl) {
  const route =
    /\/api\/v1\/projects\/[^/]+\/(test-runs|milestones|test-plans|suite-baselines)(?:[/?].*)?$/;
  const run = {
    id: "regress",
    name: "Мобильная регрессия",
    status: "open",
    createdAt: "2026-01-03T00:00:00Z",
    context: { baselineId: "v1", configurations: [{ group: "Платформа", name: "Android" }] },
    cases: [
      {
        id: "case",
        name: "Вход с одноразовым кодом",
        result: "retest",
        comment: "Нужно проверить повторно"
      }
    ]
  };
  const parent = { id: "m10", name: "Релиз 2.4", status: "closed", testRail: { milestoneId: 10 } };
  const child = {
    id: "m14",
    name: "Проверка релиза",
    status: "closed",
    parentId: parent.id,
    testRail: { milestoneId: 14 }
  };
  const plan = {
    id: "p",
    name: "Релиз",
    testRail: { planId: 12, createdByName: "Светлана", localMilestoneId: child.id },
    selector: { testCaseIds: ["case"] },
    status: "archived"
  };
  const test = {
    testId: 49,
    statusId: 7,
    status: "Отложено",
    assignedTo: 25,
    assignedToName: "Леонид"
  };
  const source = {
    runId: 81,
    planId: 12,
    config: "iOS",
    createdByName: "Алиса",
    tests: [{ ...test, caseId: 33 }]
  };
  const imported = {
    ...run,
    id: "rail-run",
    status: "closed",
    testPlanId: plan.id,
    milestoneId: child.id,
    context: { testRail: source },
    cases: [{ id: "case", name: run.cases[0].name, result: "skipped" }]
  };
  await page.route(route, async (request) => {
    const { pathname } = new URL(request.request().url());
    if (pathname.endsWith("/test-runs"))
      return request.fulfill({ json: { items: [run, imported], canWrite: true } });
    if (pathname.endsWith("/test-plans"))
      return request.fulfill({ json: { items: [plan], canWrite: true } });
    if (pathname.endsWith("/milestones"))
      return request.fulfill({ json: { items: [parent, child], canWrite: true } });
    if (pathname.endsWith("/rail-run/result-files/file-1"))
      return request.fulfill({
        body: "Synthetic evidence",
        contentType: "application/octet-stream"
      });
    if (pathname.endsWith("/rail-run/results")) {
      const testRail = {
        ...test,
        resultId: 231,
        createdByName: "Елена",
        version: "3.2.1",
        elapsed: "36s",
        defects: "TH-114",
        steps: [
          {
            content: "Ввести код",
            statusId: 5,
            expected: "Открыт профиль",
            actual: "Истёк срок кода"
          }
        ]
      };
      const event = {
        id: "r",
        kind: "result",
        result: "skipped",
        testRail,
        actorId: "TestRail #15",
        files: [{ id: "file-1", name: "result-evidence.txt" }],
        createdAt: run.createdAt
      };
      return request.fulfill({ json: { items: [event] } });
    }
    if (pathname.endsWith("/suite-baselines/v1"))
      return request.fulfill({
        json: {
          cases: [
            { id: "case", manualSteps: [{ action: "Ввести код", expected: "Виден профиль" }] }
          ]
        }
      });
    if (pathname.endsWith("/results"))
      return request.fulfill({
        json: {
          items: [
            {
              id: "2",
              kind: "result",
              result: "retest",
              actorId: "Виктор",
              createdAt: run.createdAt,
              comment: "Нужно проверить повторно"
            },
            {
              id: "1",
              kind: "result",
              result: "failed",
              actorId: "Елена",
              createdAt: run.createdAt,
              comment: "Не получен код"
            }
          ]
        }
      });
    return request.fulfill({ json: { items: [], canWrite: true } });
  });
  await page.goto(baseUrl + "/#runs/regress");
  await page.getByRole("button", { name: "История проверок" }).click();
  await page.getByText("Не получен код").waitFor();
  await page.getByText("Сценарий базовой версии").click();
  await page.getByText("Виден профиль", { exact: false }).first().waitFor();
  for (const width of [1440, 1024, 320, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const fits = await page.locator(".runs-page").evaluate(async (panel) => {
      await document.fonts.ready;
      const buttons = [...panel.querySelectorAll(".runs-marks button,.runs-outcomes button")];
      return (
        buttons.length === 12 &&
        buttons.every(
          (button) =>
            button.scrollWidth <= button.clientWidth + 1 &&
            button.getBoundingClientRect().right <= innerWidth + 1
        )
      );
    });
    assert.ok(fits, "Check verdict and filter widths at " + width);
    if (process.env.TESTHISTORY_UI_CAPTURE_DIR)
      await page.screenshot({
        path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/run-" + width + ".png",
        animations: "disabled"
      });
  }
  await page.goto(baseUrl + "/#runs/milestones");
  await page.getByText("Проверка релиза · TestRail M14").waitFor();
  await page.getByText("Родительский майлстоун · Релиз 2.4 · TestRail M10").waitFor();
  await page.goto(baseUrl + "/#runs/plans");
  await page.getByText("Релиз · TestRail P12").waitFor();
  await page.getByText("Автор · Светлана · Проверка релиза · TestRail M14").waitFor();
  await page.getByLabel("Статус", { exact: true }).selectOption("archived");
  assert.equal(await page.getByRole("button", { name: "Включить", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Прогоны (1)" }).click();
  await page.locator('.runs-row[href="#runs/rail-run"]').click();
  await page
    .locator(".runs-summary")
    .getByText(/TestRail R81 · P12 · iOS · Автор · Алиса · Проверка релиза · TestRail M14/)
    .waitFor();
  assert.equal(await page.getByLabel("Майлстоун прогона").inputValue(), child.id);
  await page
    .locator(".runs-case")
    .getByText(/Исполнитель · Леонид \(#25\)/)
    .waitFor();
  await page.getByRole("button", { name: "История проверок" }).click();
  await page.getByRole("button", { name: "Результаты шагов (1)" }).click();
  const history = page.locator(".runs-log");
  for (const text of [
    "Отложено (#7)",
    "Елена · TestRail #15",
    "Исполнитель · Леонид (#25)",
    "Версия 3.2.1 · Время 36s · Дефекты TH-114",
    "Истёк срок кода"
  ])
    await history.getByText(text).waitFor();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    history.getByRole("button", { name: "Скачать result-evidence.txt" }).click()
  ]);
  assert.equal(file.suggestedFilename(), "result-evidence.txt");
  const chunks = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), "Synthetic evidence");
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await history.scrollIntoViewIfNeeded();
    assert.ok(await history.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.TESTHISTORY_UI_CAPTURE_DIR)
      await page.screenshot({
        path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-history-" + width + ".png",
        animations: "disabled"
      });
  }
  await page.unroute(route);
}

export async function checkDetailsImport(page, panel, checkImportLayout, controls) {
  const { path, preview, apply, summary, select, read, reply } = controls;
  const source = panel.getByLabel("Проект TestRail");
  const directory = "**/integrations/testrail/users";
  const calls = [];
  let saved = false;
  await page.route(path, async (route) => {
    const { mode, continued, sourceProjectId, deployment } = read(route);
    calls.push([mode, continued, sourceProjectId, deployment]);
    const counts = (created = 0, updated = 0, unchanged = 0) => ({ created, updated, unchanged });
    const report = {
      mode,
      status: "complete",
      processed: 1,
      users: counts(),
      milestones: counts(),
      files: counts(),
      linkedPlans: 0,
      linkedRuns: 0,
      unlinked: 0,
      conflicts: 0,
      failed: 0,
      skipped: 0,
      issues: []
    };
    if (sourceProjectId === 8) report.linkedRuns = 1;
    else if (saved) {
      report.milestones = counts(0, 0, 3);
      report.users = counts(0, 0, 6);
      report.files = counts(0, 0, 8);
    } else if (!continued) {
      report.milestones = counts(2, 1);
      report.users = counts(4, 0, 2);
      report.files = counts(1, 1);
      report.linkedPlans = 2;
      report.linkedRuns = 3;
      report.nextOffset = 1;
    } else {
      report.files = counts(2, 0, 4);
      report.status = "partial";
      report.skipped = 1;
      report.unlinked = 1;
      report.issues.push({ runId: 81, testId: 49, reason: "missing_result" });
      saved = mode === "apply";
    }
    await reply(route, report);
  });
  await select();
  assert.equal(await panel.locator(".rail-report").count(), 0);
  await source.selectOption("8");
  await preview.click();
  await apply.waitFor();
  assert.equal(await summary.locator("dd").nth(10).innerText(), "1");
  await source.selectOption("4");
  assert.equal(await apply.count(), 0);
  await preview.click();
  await apply.waitFor();
  assert.equal(
    calls.some(([mode]) => mode === "apply"),
    false
  );
  await summary.getByRole("button", { name: "Замечания (1)", exact: true }).click();
  await summary.getByText("Прогон #81 · T49", { exact: false }).waitFor();
  assert.deepEqual(await summary.locator("dd").allInnerTexts(), [
    "2",
    "1",
    "0",
    "4",
    "0",
    "2",
    "3",
    "1",
    "4",
    "2",
    "3",
    "1",
    "0",
    "0",
    "1"
  ]);
  await checkImportLayout(page, panel, "details");
  await apply.click();
  await summary.getByText("Импорт проекта", { exact: true }).waitFor();
  await summary.getByText("Есть замечания", { exact: true }).waitFor();
  assert.deepEqual(calls.slice(-4), [
    ["preview", false, 4, "server"],
    ["preview", true, 4, "server"],
    ["apply", false, 4, "server"],
    ["apply", true, 4, "server"]
  ]);
  await panel.getByLabel("Размещение").selectOption("cloud");
  assert.equal(await summary.count(), 0);
  await panel.getByLabel("Адрес TestRail").fill("https://team.testrail.io");
  await panel.getByLabel("Ключ API").fill("synthetic-value");
  await panel.getByRole("button", { name: "Получить проекты" }).click();
  await select();
  await preview.click();
  await summary.getByText("Все выбранные данные уже перенесены.", { exact: true }).waitFor();
  assert.deepEqual(calls.at(-1), ["preview", false, 4, "cloud"]);
  assert.equal(await apply.count(), 0);
  await page.unroute(path);
  await panel.getByLabel("Ключ API").fill("");
  let loads = 0;
  await page.route(directory, async (route) => {
    const req = route.request();
    assert.equal(req.method(), "GET");
    assert.equal(req.postData(), null);
    assert.equal(req.url().includes("synthetic-value"), false);
    loads++;
    const items = Array.from({ length: 51 }, (_, i) => ({
      id: "person" + i,
      name: i === 50 ? "Светлана" : "Пользователь " + i,
      email: i === 50 ? "qa-user-with-a-long-address@example.test" : undefined,
      sourceProjectId: 4,
      userId: i + 1,
      active: i % 2 === 1
    }));
    return route.fulfill({ json: { items } });
  });
  const people = panel.locator(".rail-directory");
  await people.locator("summary").click();
  await people.getByRole("button", { name: "Далее" }).click();
  await people.getByText("Светлана").waitFor();
  await people.getByRole("searchbox").fill("пользователь 1");
  await people.getByText("Пользователь 1", { exact: true }).waitFor();
  assert.equal(await people.getByText("Светлана").count(), 0);
  await people.getByRole("searchbox").fill("#51");
  await people.getByText("Светлана").waitFor();
  await people.getByText("Отключён").waitFor();
  assert.equal(loads, 1);
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await people.scrollIntoViewIfNeeded();
    assert.ok(
      await people.evaluate(async (node) => {
        await document.fonts.ready;
        return node.scrollWidth <= node.clientWidth + 1;
      })
    );
    if (process.env.TESTHISTORY_UI_CAPTURE_DIR)
      await people.screenshot({
        path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-people-" + width + ".png",
        animations: "disabled"
      });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await people.locator("summary").click();
  await page.unroute(directory);
}
