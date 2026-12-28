import { createAccessSettings, createArtifactSettings } from "./settings-interaction-fixtures.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromiumWithFallback } from "./playwright-browser.mjs";
import { checkCaseSearchDialogs, fixedBounds } from "./check-case-dialogs.mjs";
import { checkCaseTabs } from "./check-case-tabs.mjs";
import { checkDashboardPreferences } from "./guard-ui-interactions-dashboard.mjs";
import { checkDefectDetails } from "./check-defect-details.mjs";
import { checkProfile } from "./check-profile.mjs";
import { checkInterfaceLanguage } from "./check-interface-language.mjs";
import { checkTestRail, checkManualHistory } from "./check-testrail.mjs";
import { startPreviewServer, stopPreviewServer } from "./preview-server.mjs";

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.WEB_UI_INTERACTIONS_PORT ?? "5176";
const baseUrl = `http://127.0.0.1:${port}`;

let accessSettings = createAccessSettings();
let artifactSettings = createArtifactSettings();
const savedAccessPayloads = [];
const savedArtifactPayloads = [];

const server = startPreviewServer({ port, workspace });

let serverOutput = "";
server.stdout.on("data", (chunk) => {
  serverOutput += chunk.toString();
});
server.stderr.on("data", (chunk) => {
  serverOutput += chunk.toString();
});

let browser;
try {
  await waitForEndpoint(baseUrl);
  browser = await launchBrowserForGuard();
  const page = await browser.newPage({
    deviceScaleFactor: 1,
    viewport: { width: 1440, height: 1000 }
  });
  page.setDefaultTimeout(5_000);
  page.setDefaultNavigationTimeout(15_000);

  await installApiMocks(page);
  await page.addInitScript(() => {
    localStorage.setItem("testhistory.sessionToken", "ts_session_ui_guard");
    localStorage.setItem("testhistory.actorId", "admin");
    localStorage.setItem("testhistory.userRole", "admin");
  });

  await page.goto(`${baseUrl}/#settings/integrations`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Интеграции", pressed: true, exact: true }).waitFor();
  await page.getByRole("heading", { name: "Провайдеры ссылок", exact: true }).waitFor();
  await checkTestRail(page);
  await expectCount(page, ".project-settings__integrations-table-row", 1);

  await page.getByRole("button", { name: "Добавить" }).click();
  await expectVisibleText(page, "Добавление интеграции");
  await assertDialogLayout(page, "new integration dialog");
  await expectCount(page, ".project-settings__integrations-table-row", 1);
  await page.getByRole("button", { name: "Отмена" }).click();
  await expectCount(page, ".project-settings__integrations-table-row", 1);

  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByRole("textbox", { name: "Название *" }).fill("GitHub Issues");
  await page.getByRole("textbox", { name: "Имя источника *" }).fill("GITHUB_ISSUE");
  await page
    .getByRole("textbox", { name: "Шаблон ссылки *" })
    .fill("https://github.com/acme/app/issues/{value}");
  await page.getByRole("textbox", { name: "Пример значения" }).fill("42");
  await page.getByRole("dialog").getByRole("button", { name: "Добавить" }).click();
  await expectCount(page, ".project-settings__integrations-table-row", 2);
  assert(
    savedAccessPayloads
      .at(-1)
      ?.integrationProviders?.some(
        (provider) => provider.name === "GitHub Issues" && provider.source.name === "GITHUB_ISSUE"
      ),
    "Saving a new integration should persist it through the settings access API"
  );

  const firstSwitch = page.getByRole("switch").first();
  const initialChecked = await firstSwitch.getAttribute("aria-checked");
  await firstSwitch.click();
  await page.waitForFunction(
    (checked) =>
      document.querySelector("[role='switch']")?.getAttribute("aria-checked") !== checked,
    initialChecked
  );
  assert(
    savedAccessPayloads.at(-1)?.integrationProviders?.[0]?.enabled === false,
    "Switching an integration off should persist enabled=false"
  );
  assert(
    savedAccessPayloads.length === 2 &&
      savedAccessPayloads.every(
        (payload, index) =>
          payload.expectedVersion === 7 + index &&
          Object.keys(payload).sort().join(",") === "expectedVersion,integrationProviders"
      ),
    "A provider edit must only send providers and the latest version for that section"
  );

  await page.getByRole("button", { name: "Доступ" }).click();
  await expectVisibleText(page, "Участники проекта");
  await page.getByTitle("Показать матрицу прав").click();
  await expectVisibleText(page, "Матрица прав");
  await page.getByRole("button", { name: "Закрыть матрицу прав" }).click();
  await expectHiddenText(page, "Матрица прав");
  await page
    .locator(".project-settings__member-card .project-settings__icon-button")
    .first()
    .click();
  await assertDialogLayout(page, "member edit dialog");
  await page.getByRole("button", { name: "Отмена" }).click();

  await page.getByRole("button", { name: "Хранение" }).click();
  const grace = page.getByLabel("Отсрочка очистки, дней");
  const screenshots = page.getByLabel("Скриншоты, дней для успешных тестов");
  for (const [field, invalid] of [
    [grace, "366"],
    [grace, ""],
    [screenshots, "1.5"],
    [screenshots, "-1"],
    [screenshots, "3651"]
  ]) {
    await field.fill(invalid);
    assert(
      await field.evaluate((input) => !input.validity.valid),
      "Out-of-range retention accepted"
    );
    await page.getByRole("button", { name: "Сохранить" }).click();
    assert(savedArtifactPayloads.length === 0, "Invalid values must never reach the API");
  }
  await grace.fill("0");
  await screenshots.fill("90");
  const flags = page.locator(".project-settings__retention [role=switch]");
  await flags.nth(0).click();
  await flags.nth(1).click();
  await page.getByLabel("Хранить вложения, дней").fill("21");
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().endsWith("/settings/artifacts") && res.request().method() === "PATCH"
    ),
    page.getByRole("button", { name: "Сохранить" }).click()
  ]);
  assert(
    savedArtifactPayloads.at(-1)?.attachmentRetentionDays === 21 &&
      savedArtifactPayloads.at(-1)?.cleanupGraceDays === 0 &&
      savedArtifactPayloads.at(-1)?.compressRetainedTextArtifacts === false &&
      savedArtifactPayloads.at(-1)?.deleteBinaryArtifactsAfterRetention === false &&
      savedArtifactPayloads.at(-1)?.retentionPolicies?.[0]?.passedDays === 90 &&
      savedArtifactPayloads.at(-1)?.retentionPolicies?.[0]?.quarantinedDays === 120 &&
      savedArtifactPayloads.at(-1)?.retentionPolicies?.[1]?.passedDays === 180 &&
      savedArtifactPayloads.at(-1)?.expectedVersion === 4,
    "Artifact retention should persist all edits and preserve reference and custom values"
  );
  await page.locator(".project-settings__retention button[type=submit]:disabled").waitFor();
  assert((await screenshots.inputValue()) === "90", "Saved project settings did not persist");

  const inaccessibleControls = await page.evaluate(() =>
    Array.from(document.querySelectorAll("button, [role='button'], [role='switch']")).flatMap(
      (control) => {
        if (!(control instanceof HTMLElement)) {
          return [];
        }
        const style = window.getComputedStyle(control);
        const rect = control.getBoundingClientRect();
        if (style.display === "none" || style.visibility === "hidden" || rect.width === 0) {
          return [];
        }

        const label =
          control.getAttribute("aria-label") ||
          control.getAttribute("title") ||
          control.textContent?.replace(/\s+/g, " ").trim();

        return label ? [] : [control.outerHTML.slice(0, 160)];
      }
    )
  );
  assert(
    inaccessibleControls.length === 0,
    `Every visible button/switch should have text, title, or aria-label:\n${inaccessibleControls.join(
      "\n"
    )}`
  );

  await checkManualHistory(page, baseUrl);
  await checkCaseTabs(page, baseUrl);
  await checkCaseEditor(page);
  await checkDashboardPreferences(page, baseUrl);
  await checkDefectDetails(page, baseUrl);
  await checkProfile(page, baseUrl);
  await checkInterfaceLanguage(browser, baseUrl, installApiMocks);
  await browser.close();
  console.log("UI interaction guard passed");
} catch (error) {
  console.error(formatGuardError(error));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  stopPreviewServer(server);
}

async function checkCaseEditor(page) {
  await page.goto(`${baseUrl}/#case`, { waitUntil: "domcontentloaded" });
  await checkCaseSearchDialogs(page);
  const form = page.locator('form.case-editor[role="dialog"]');
  await form.locator('[name="name"]').fill("Регресс длинного сценария");
  const actions = form.locator('[name="stepAction"]');
  await form.locator('[name="section"]').fill("Платежи");
  await form.locator('[name="priority"]').selectOption("high");
  await form.locator('[name="type"]').selectOption("Smoke");
  await form.locator('[name="reference"]').fill("QA-42, https://example.com/tasks/42");
  await form.getByRole("button", { name: "Добавить ссылку или задачу" }).click();
  await form.getByRole("button", { name: "Вставить список шагов" }).click();
  const checkPaste = await fixedBounds(form.locator(".case-paste"));
  await form
    .getByLabel("Текст или строки таблицы")
    .fill("Действие 2\tОтвет 2\nДействие 1\tОтвет 1");
  await checkPaste();
  await form.getByRole("button", { name: "Вставить шаги", exact: true }).click();
  await form
    .getByRole("button", { name: "Перетащить шаг 1" })
    .dragTo(form.getByRole("button", { name: "Перетащить шаг 2" }));
  assert(
    (await actions.first().inputValue()) === "Действие 1" &&
      (await form.locator('[name="stepExpected"]').first().inputValue()) === "Ответ 1",
    "Reordering should move each action with its expectation"
  );
  const actionLabels = form.locator(".case-editor__step label:first-of-type > span");
  await actionLabels.nth(1).dragTo(actionLabels.first());
  assert(
    (await actions.first().inputValue()) === "Действие 2",
    "The action label should also drag its step"
  );
  for (let n = 3; n <= 12; n++) {
    await form.getByRole("button", { name: "Добавить шаг" }).click();
    await actions.last().fill(`Действие ${n}`);
  }
  await form.getByRole("button", { name: "Перейти к дополнительным полям" }).click();
  await form.getByRole("button", { name: "Добавить поле" }).click();
  await form.getByLabel("Название поля 1").fill("Окружение");
  await form.getByLabel("Значение поля 1").fill("P1");
  await form.getByRole("button", { name: "Удалить поле 1" }).click();
  await form.getByRole("button", { name: "Вернуть поле" }).click();
  assert(
    (await form.getByLabel("Значение поля 1").inputValue()) === "P1",
    "Undo should restore the field value"
  );
  await form.getByRole("button", { name: "Перейти к файлам" }).click();
  await form.getByLabel("Выбрать файлы для тест-кейса").setInputFiles({
    name: "Реквизиты.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("123")
  });
  await form.getByRole("button", { name: "Убрать файл Реквизиты.txt" }).waitFor();
  for (const [width, height] of [
    [1440, 900],
    [1024, 720]
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const propertiesFit = await form.locator(".case-properties").evaluate((properties) => {
      const fields = [...properties.querySelectorAll('input:not([type="hidden"]),select')];
      const boxes = fields.map((field) => field.getBoundingClientRect());
      return (
        fields.length === 7 &&
        properties.scrollWidth <= properties.clientWidth + 1 &&
        boxes.every((box) =>
          boxes.every(
            (other) =>
              Math.abs(box.top - other.top) >= box.height - 1 ||
              (Math.abs(box.top - other.top) <= 1 && Math.abs(box.height - other.height) <= 1)
          )
        )
      );
    });
    assert(propertiesFit, `Standard case fields should align with reference chips at ${width} px`);
    const stacked = await form.locator(".case-editor__content").evaluate((content) => {
      const style = getComputedStyle(content);
      const origin = content.getBoundingClientRect().left + content.clientLeft;
      const left = origin + parseFloat(style.paddingLeft);
      const right = origin + content.clientWidth - parseFloat(style.paddingRight);
      const rect = (name) =>
        content.querySelector(`textarea[name="${name}"]`).getBoundingClientRect();
      const description = rect("description");
      const precondition = rect("precondition");
      return (
        precondition.top >= description.bottom - 1 &&
        [description, precondition].every(
          (box) =>
            box.height > 0 && Math.abs(box.left - left) <= 1 && Math.abs(box.right - right) <= 1
        )
      );
    });
    assert(stacked, `Description and preconditions should each fill a separate row at ${width} px`);
    const aligned = await form.locator(".case-fields__row").evaluate((row) => {
      const rect = (tag) => row.querySelector(tag).getBoundingClientRect();
      const name = rect("input");
      const value = rect("textarea");
      const remove = rect("button");
      return (
        row.scrollWidth <= row.clientWidth + 1 &&
        Math.abs(name.top - remove.top) <= 1 &&
        Math.abs(name.height - remove.height) <= 1 &&
        Math.abs(name.height - value.height) <= 1 &&
        (value.top >= name.bottom || Math.abs(value.top - name.top) <= 1)
      );
    });
    assert(aligned, `Custom field controls should align at ${width} px`);
    await actions.last().scrollIntoViewIfNeeded();
    const fits = await form.evaluate((editor) => {
      const bounds = editor.getBoundingClientRect();
      const save = editor.querySelector('button[type="submit"]').getBoundingClientRect();
      const close = editor
        .querySelector('header button[aria-label="Закрыть"]')
        .getBoundingClientRect();
      return (
        Math.abs(bounds.width - innerWidth) <= 1 &&
        Math.abs(bounds.height - innerHeight) <= 1 &&
        editor.scrollWidth <= editor.clientWidth + 1 &&
        save.bottom <= innerHeight + 1 &&
        save.top > 0 &&
        close.top >= 0 &&
        close.bottom < innerHeight
      );
    });
    assert(fits, `Case editor and its actions should fit the full ${width} × ${height} viewport`);
  }
  await form.getByRole("button", { name: "Отмена", exact: true }).click();
  await form.getByRole("button", { name: "Продолжить работу" }).click();
  assert(
    (await actions.last().inputValue()) === "Действие 12",
    "Resuming editing should preserve all steps"
  );
  await page.keyboard.press("Escape");
  await form.getByRole("button", { name: "Выйти без сохранения" }).click();
  await form.waitFor({ state: "detached" });
}

async function launchBrowserForGuard() {
  return launchChromiumWithFallback();
}

function formatGuardError(error) {
  if (!(error instanceof Error)) {
    return String(error);
  }

  return error.message;
}

async function installApiMocks(page) {
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const pathname = url.pathname;

    if (pathname === "/api/v1/auth/me") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          auth: { method: "session" },
          user: {
            email: "admin",
            id: "admin",
            name: "Admin",
            role: "admin",
            status: "active"
          }
        })
      });
    }

    if (pathname === "/api/v1/auth/tokens") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ items: [] })
      });
    }

    if (pathname === "/api/v1/capabilities") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          apiVersion: "v1",
          ingestion: {
            modes: ["json-batch", "chunked-json"],
            policy: {
              chunkBytes: 524288,
              compressionMinBytes: 1024,
              maxUploadConcurrency: 4,
              retentionDays: 14
            }
          },
          modules: ["launches", "results", "test-cases", "artifacts", "defects"],
          openapiJson: "/docs/json",
          swagger: "/docs"
        })
      });
    }

    if (pathname === "/api/v1/projects" && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify([{ id: "project-1", key: "WS", name: "Web Sandbox" }])
      });
    }

    if (pathname.endsWith("/settings/access") && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(accessSettings)
      });
    }

    if (pathname.endsWith("/settings/access") && method === "PATCH") {
      const payload = request.postDataJSON();
      savedAccessPayloads.push(payload);
      const { expectedVersion, ...changes } = payload;
      const version = accessSettings.sectionVersions.integrationProviders;
      if (expectedVersion !== version)
        return route.fulfill({ status: 409, json: { message: "Version conflict" } });
      accessSettings = {
        ...accessSettings,
        ...changes,
        sectionVersions: { ...accessSettings.sectionVersions, integrationProviders: version + 1 },
        project: {
          ...accessSettings.project,
          ...(payload.project ?? {})
        },
        updatedAt: new Date().toISOString()
      };
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(accessSettings)
      });
    }

    if (pathname.endsWith("/settings/artifacts") && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(artifactSettings)
      });
    }

    if (pathname.endsWith("/settings/artifacts") && method === "PATCH") {
      const payload = request.postDataJSON();
      savedArtifactPayloads.push(payload);
      const { expectedVersion, ...changes } = payload;
      if (expectedVersion !== artifactSettings.retention.version)
        return route.fulfill({ status: 409, json: { message: "Version conflict" } });
      artifactSettings = {
        ...artifactSettings,
        retention: {
          ...artifactSettings.retention,
          ...changes,
          version: expectedVersion + 1,
          updatedAt: new Date().toISOString()
        }
      };
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(artifactSettings)
      });
    }

    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(emptyApiResponse(pathname))
    });
  });
}

async function expectVisibleText(page, text) {
  await page.getByText(text, { exact: false }).first().waitFor({ state: "visible" });
}

async function expectHiddenText(page, text) {
  await page.getByText(text, { exact: false }).first().waitFor({ state: "hidden" });
}

async function expectCount(page, selector, expected) {
  await page.waitForFunction(
    ({ selector: itemSelector, expectedCount }) =>
      document.querySelectorAll(itemSelector).length === expectedCount,
    { expectedCount: expected, selector }
  );
}

async function assertDialogLayout(page, context) {
  const failures = await page.evaluate(() => {
    const tolerance = 2;
    const dialogs = Array.from(document.querySelectorAll("[role='dialog']"));

    return dialogs.flatMap((dialog, dialogIndex) => {
      if (!(dialog instanceof HTMLElement)) {
        return [];
      }

      const body = dialog.querySelector(".project-settings__dialog-body");
      if (!(body instanceof HTMLElement)) {
        return [];
      }

      const bodyRect = body.getBoundingClientRect();
      const bodyContentLeft = bodyRect.left + body.clientLeft;
      const bodyContentRight = bodyContentLeft + body.clientWidth;
      const problems = [];
      const labels = Array.from(body.querySelectorAll("label")).filter(
        (label) => label instanceof HTMLElement
      );

      for (const label of labels) {
        const rect = label.getBoundingClientRect();
        if (Math.abs(rect.left - bodyContentLeft) > tolerance) {
          problems.push(
            `label "${compactText(label)}" starts at ${Math.round(rect.left)}, body content starts at ${Math.round(
              bodyContentLeft
            )}`
          );
        }
        if (Math.abs(rect.right - bodyContentRight) > tolerance) {
          problems.push(
            `label "${compactText(label)}" ends at ${Math.round(rect.right)}, body content ends at ${Math.round(
              bodyContentRight
            )}`
          );
        }
      }

      const controls = Array.from(
        body.querySelectorAll("input:not([type='checkbox']), select, textarea, [role='switch']")
      ).filter((control) => control instanceof HTMLElement);
      for (const control of controls) {
        const rect = control.getBoundingClientRect();
        if (rect.left < bodyContentLeft - tolerance || rect.right > bodyContentRight + tolerance) {
          problems.push(
            `control "${compactText(control)}" ${formatRect(rect)} outside body ${formatRect(bodyRect)}`
          );
        }
      }

      return problems.map((problem) => `dialog ${dialogIndex}: ${problem}`);
    });

    function compactText(element) {
      return (
        element.getAttribute("aria-label") ||
        element.textContent?.replace(/\s+/g, " ").trim() ||
        element.getAttribute("title") ||
        element.tagName
      ).slice(0, 80);
    }

    function formatRect(rect) {
      return `${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(
        rect.height
      )}`;
    }
  });

  assert(
    failures.length === 0,
    `Dialog layout guard failed for ${context}:\n${failures.join("\n")}`
  );
}

async function waitForEndpoint(url) {
  const deadline = Date.now() + 30_000;
  let lastError;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for ${url}\n${serverOutput}\n${lastError?.message ?? ""}`);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function emptyApiResponse(pathname) {
  if (pathname.includes("/launches")) {
    return { items: [], kind: "launch-list", page: emptyPage() };
  }
  if (pathname.includes("/test-cases")) {
    return { items: [], kind: "test-case-list", canWrite: true, page: emptyPage() };
  }
  if (pathname.includes("/defects")) {
    return { items: [], kind: "defect-list", page: emptyPage() };
  }
  return { items: [], page: emptyPage() };
}

function emptyPage() {
  return {
    cursor: null,
    hasMore: false,
    limit: 10,
    nextCursor: null,
    offset: 0,
    returned: 0,
    total: 0
  };
}
