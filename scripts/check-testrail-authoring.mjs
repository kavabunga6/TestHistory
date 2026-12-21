import assert from "node:assert/strict";

const directory = "**/integrations/testrail/fields";
const fields = Array.from({ length: 26 }, (_, index) => {
  const name = index === 25 ? "Платформа" : "Поле " + (index + 1);
  return {
    id: "field-" + index,
    projectId: "demo",
    sourceProjectId: 4,
    fieldId: index + 1,
    label: name,
    key: name,
    systemName: "custom_platform_" + index,
    typeId: 6,
    required: true,
    description: "Поддерживаемая платформа приложения",
    defaultValue: "Android",
    options: [
      { id: 1, label: "Android" },
      { id: 2, label: "iOS" }
    ],
    templateIds: [7, 12]
  };
});

async function checkWidths(page, locator, name) {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await locator.scrollIntoViewIfNeeded();
    assert.ok(
      await locator.evaluate(async (node) => {
        await document.fonts.ready;
        if (node.scrollWidth > node.clientWidth + 1) return false;
        const rect = node.querySelector("input").getBoundingClientRect();
        return [...node.querySelectorAll(".rail-fields__body li button")].every((button) => {
          const bounds = button.getBoundingClientRect();
          return (
            Math.abs(bounds.right - rect.right) <= 1 && Math.abs(bounds.height - rect.height) <= 1
          );
        });
      }),
      name + " at " + width
    );
    if (process.env.TESTHISTORY_UI_CAPTURE_DIR)
      await page.screenshot({
        path: process.env.TESTHISTORY_UI_CAPTURE_DIR + "/rail-" + name + "-" + width + ".png",
        animations: "disabled"
      });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

export async function checkAuthoringImport(page, panel, checkImportLayout, controls) {
  const { path, preview, apply, summary, select, read, reply } = controls;

  const calls = [];
  let saved = false;
  let loads = 0;
  await page.route(directory, async (route) => {
    const req = route.request();
    assert.equal(req.method(), "GET");
    assert.equal(req.postData(), null);
    assert.ok(!req.url().includes("synthetic-value"));
    loads++;
    return route.fulfill({ json: { items: fields } });
  });
  await page.route(path, async (route) => {
    const { mode, continued, sourceProjectId, deployment } = read(route);
    assert.equal(sourceProjectId, 4);
    assert.equal(deployment, "server");
    calls.push([mode, continued]);
    const counts = (created = 0, updated = 0, unchanged = 0) => ({ created, updated, unchanged });
    const report = {
      mode,
      status: "complete",
      processed: 1,
      fields: counts(),
      templates: counts(),
      sharedSteps: counts(),
      cases: counts(),
      missingCases: 0,
      conflicts: 0,
      failed: 0,
      skipped: 0,
      issues: []
    };
    if (saved) {
      report.fields = counts(0, 0, 26);
      report.templates = counts(0, 0, 2);
      report.sharedSteps = counts(0, 0, 4);
      report.cases = counts(0, 0, 1);
    } else if (!continued) {
      report.fields = counts(26);
      report.templates = counts(1, 1);
      report.sharedSteps = counts(2, 1, 1);
      report.cases = counts(0, 1);
      report.nextOffset = 1;
    } else {
      report.status = "partial";
      report.skipped = 1;
      report.missingCases = 1;
      report.issues.push({ caseId: 42, reason: "missing_case" });
      saved = mode === "apply";
    }
    await reply(route, report);
  });
  await select();
  assert.equal(await panel.locator(".rail-report").count(), 0);
  await preview.click();
  await apply.waitFor();
  assert.deepEqual(calls, [
    ["preview", false],
    ["preview", true]
  ]);
  await summary.getByRole("button", { name: "Замечания (1)", exact: true }).click();
  await summary.getByText("C42", { exact: false }).waitFor();
  assert.deepEqual(await summary.locator("dd").allInnerTexts(), [
    "26",
    "0",
    "0",
    "1",
    "1",
    "0",
    "2",
    "1",
    "1",
    "0",
    "1",
    "0",
    "1",
    "0",
    "0",
    "1"
  ]);
  await checkImportLayout(page, panel, "authoring");
  await apply.click();
  await summary.getByText("Импорт проекта", { exact: true }).waitFor();
  await summary.getByText("Есть замечания", { exact: true }).waitFor();
  assert.deepEqual(calls.slice(-2), [
    ["apply", false],
    ["apply", true]
  ]);
  await preview.click();
  await summary.getByText("Все выбранные данные уже перенесены.", { exact: true }).waitFor();
  assert.equal(await apply.count(), 0);
  assert.equal(loads, 0);
  const list = panel.locator(".rail-fields");
  await list.locator("summary").click();
  await list.getByRole("button", { name: "Далее" }).click();
  await list.getByText("Платформа", { exact: true }).waitFor();
  await list.getByRole("searchbox").fill("#26");
  await list.getByText("Варианты — Android, iOS").waitFor();
  await list.getByText("Шаблоны — #7, #12").waitFor();
  assert.equal(await list.locator("li").count(), 1);
  assert.equal(loads, 1);
  await checkWidths(page, list, "fields");
  await list.locator("summary").click();
  await page.unroute(directory);
  await page.unroute(path);
}

export async function checkAuthoringEditor(page) {
  const item = {
    id: "group",
    kind: "step",
    name: "Авторизация",
    archived: false,
    testRail: { sourceProjectId: 4, sourceId: 27 },
    content: {
      manualSteps: [
        { action: "Ввести логин", expected: "Доступен ввод пароля" },
        { action: "Ввести пароль", expected: "Открыт личный кабинет" }
      ]
    }
  };
  const libraryPath = "**/case-library";
  const libraryRoute = (route) => route.fulfill({ json: { canWrite: true, items: [item] } });
  await page.route(libraryPath, libraryRoute);
  await page.route(directory, (route) => route.fulfill({ json: { items: fields } }));
  const form = page.locator("form.case-editor");
  const list = form.locator(".rail-fields");
  await list.locator("summary").click();
  await list.getByRole("searchbox").fill("#26");
  const add = list.getByRole("button", { name: "Добавить «Платформа»" });
  await add.click();
  const value = form.getByLabel("Значение поля 1");
  assert.equal(await value.inputValue(), "Android");
  await value.fill("iOS");
  await add.click();
  assert.equal(await value.inputValue(), "iOS");
  assert.equal(await form.locator('[name="customKey"]').count(), 1);
  await checkWidths(page, list, "editor-fields");
  await list.locator("summary").click();
  await form.getByRole("button", { name: "Вставить шаг из библиотеки" }).click();
  const library = page.locator(".case-library");
  await library.getByLabel("Поиск в библиотеке").fill("#27");
  await library.locator("summary").click();
  await library.getByText("Ввести пароль → Открыт личный кабинет").waitFor();
  await checkWidths(page, library, "shared-steps");
  await library.getByRole("button", { name: "Вставить", exact: true }).click();
  assert.equal(await form.locator('[name="stepAction"]').count(), 2);
  assert.equal(
    await form.locator('[name="stepExpected"]').last().inputValue(),
    "Открыт личный кабинет"
  );
  await page.unroute(libraryPath, libraryRoute);
  await page.unroute(directory);
  await form.getByRole("button", { name: "Закрыть", exact: true }).click();
  await form.getByRole("button", { name: "Выйти без сохранения" }).click();
  await form.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Создать тест-кейс", exact: true }).click();
}
