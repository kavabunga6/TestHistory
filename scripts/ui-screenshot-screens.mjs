import { seedDashboardOwnerWidgets, seedDashboardWidget } from "./ui-dashboard-screen-state.mjs";
import { showComparisonMatrix, verifyComparisonMatrix } from "./ui-comparison-screen-state.mjs";
import { verifyLaunchErrorsScreen } from "./ui-launch-error-screen-state.mjs";

export const screens = [
  { name: "auth-login", ready: "#auth-email", hash: "#launch", auth: false },
  {
    name: "auth-register",
    ready: "#auth-name",
    hash: "#launch",
    auth: false,
    interact: async (page, language = "ru") => {
      await page.getByRole("tab", { name: language === "en" ? "Sign up" : "Регистрация" }).click();
    }
  },
  { name: "projects", ready: ".projects-reference__card", hash: "#projects" },
  { name: "dashboard", ready: ".boards-cards .board-stat strong", hash: "#dashboard" },
  {
    name: "dashboard-trend",
    ready: ".quality-change.loss",
    hash: "#dashboard",
    verify: async (page) => {
      const points = page.locator(".quality-hitboxes a");
      await points.first().waitFor();
      if ((await points.count()) !== 5) throw new Error("Missing launch trend points");
      const labels = await points.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("aria-label"))
      );
      if (
        !labels[2]?.includes("восстановленный отчёт") ||
        !labels[0]?.includes("прервано (10 из 50)")
      )
        throw new Error("Missing long launch names");
      await page.locator(".quality-change.loss").waitFor();
    }
  },
  {
    name: "dashboard-automation",
    ready: ".coverage-row",
    hash: "#dashboard/automation",
    verify: async (page) => {
      await page.locator(".coverage-plot input").waitFor({ state: "attached" });
      await page.locator('.coverage-row[data-linked="true"]').first().waitFor();
      await page.locator('.coverage-row[data-linked="false"]').first().waitFor();
      if ((await page.locator(".coverage-row").count()) !== 18)
        throw new Error("Missing manual cases in the coverage list");
    }
  },
  {
    name: "dialog-dashboard-widget-settings",
    hash: "#dashboard/automation",
    prepare: async (page, language = "ru") => {
      await page.locator(".coverage-cases .board-widget-settings").click();
      const dialog = page.getByRole("dialog");
      await dialog.locator("textarea").fill('priority in ["critical", "high"] and linked = false');
      await dialog.locator("select").first().selectOption("priority");
      await dialog.locator("select").last().selectOption("desc");
      await dialog
        .getByRole("button", { name: language === "en" ? "Check query" : "Проверить запрос" })
        .click();
      await dialog
        .getByText(
          language === "en" ? "Test cases matching the query · 5" : "Кейсов по запросу · 5"
        )
        .waitFor();
      await dialog.locator(".board-edit-body").evaluate((body) => {
        body.scrollTop = 0;
      });
    }
  },
  {
    name: "dialog-dashboard-widget-conflict",
    hash: "#dashboard/automation",
    prepare: async (page, language = "ru") => {
      await page.locator(".coverage-current .board-widget-settings").click();
      const dialog = page.getByRole("dialog");
      const title = "Покрытие важных кейсов";
      await dialog.locator("[data-dialog-initial-focus]").fill(title);
      await dialog.locator("textarea").fill('priority in ["critical", "high"]');
      await dialog
        .getByRole("button", { name: language === "en" ? "Save" : "Сохранить", exact: true })
        .click();
      await dialog
        .getByRole("alert")
        .filter({ hasText: language === "en" ? "another device" : "другом устройстве" })
        .waitFor();
      await page
        .locator(".coverage-current h2")
        .filter({ hasText: "Покрытие критичных кейсов" })
        .waitFor();
      if ((await dialog.locator("[data-dialog-initial-focus]").inputValue()) !== title) {
        throw new Error("The conflicting widget draft was lost");
      }
    }
  },
  {
    name: "dashboard-failures",
    ready: ".triage-result",
    hash: "#dashboard/failures",
    verify: async (page) => {
      await page.locator(".triage-result").first().waitFor();
      await page.locator(".triage-line").first().waitFor();
      if (
        (await page.locator(".dashboard-reference-launch-picker select").inputValue()) !== "L-1289"
      )
        throw new Error("Unexpected launch");
    }
  },
  {
    name: "dashboard-owner-groups",
    ready: ".dashboard-reference-table-widget.is-grouped tbody tr",
    hash: "#dashboard/widgets",
    beforeNavigate: seedDashboardOwnerWidgets,
    verify: async (page) => {
      const firstGroup = page
        .locator(".dashboard-reference-table-widget.is-grouped tbody tr")
        .first();
      await firstGroup.waitFor();
      if ((await page.locator(".dashboard-reference-widget-card.is-unavailable").count()) !== 0) {
        throw new Error("Grouped dashboard screenshot contains an unavailable widget");
      }
    }
  },
  {
    name: "test-cases",
    ready: "[data-case-id=TC-1042]",
    hash: "#case",
    verify: async (page) => {
      await page.locator('[data-case-id="TC-1042"]').waitFor();
      await page.getByRole("navigation", { name: "Папки тест-кейсов" }).waitFor();
      if ((await page.locator(".tc-detail-reference-row").count()) !== 25) {
        throw new Error("Case catalog requires the first 25 records");
      }
    }
  },
  { name: "launches", ready: ".launches-reference-list-row", hash: "#launch" },
  {
    name: "launch-detail",
    ready: ".launches-reference-overview-legend-item.is-passed strong",
    hash: "#launch/L-1289",
    verify: async (page) => {
      await page
        .getByRole("button", {
          name: "Успешные: 62 из 100 (62%). Открыть успешные результаты"
        })
        .waitFor();
      for (const [status, count] of [
        ["passed", "62"],
        ["failed", "18"],
        ["broken", "8"],
        ["unknown", "4"],
        ["skipped", "8"]
      ]) {
        const actual = await page
          .locator(`.launches-reference-overview-legend-item.is-${status} strong`)
          .textContent();
        if (actual?.trim() !== count) {
          throw new Error(`Launch overview screenshot has ${status}=${actual}, expected ${count}`);
        }
      }
    }
  },
  {
    name: "launch-results",
    ready: ".launches-reference-result-table > button:nth-of-type(25)",
    hash: "#launch/L-1289/results",
    verify: async (page) => {
      await page.locator(".launches-reference-result-table > button").first().waitFor();
      const rowCount = await page.locator(".launches-reference-result-table > button").count();
      const pageRange = await page
        .locator(".launches-results-pagination .pagination__range")
        .textContent();
      if (rowCount !== 25 || !/1\s*[–-]\s*25\s+из\s+100/.test(pageRange ?? "")) {
        throw new Error(
          `Launch results screenshot requires 25 of 100 rows; got ${rowCount}, ${pageRange}`
        );
      }
    }
  },
  {
    name: "launch-result-attachment",
    ready: ".launches-reference-attachment-body img",
    hash: "#launch/L-1289/result/API-0002/overview",
    interact: async (page) => {
      await page
        .locator(".launches-reference-step-tree .launches-reference-step-node > details > summary")
        .first()
        .click();
      await page
        .locator(".launches-reference-attachment > summary .launches-reference-attachment-name")
        .first()
        .click();
      const preview = page.locator(".launches-reference-attachment-body img").first();
      await preview.waitFor();
    },
    verify: async (page) => {
      const evidence = await page
        .locator(".launches-reference-attachment-body img")
        .first()
        .evaluate((image) => ({
          loaded: image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
          source: image.getAttribute("src")
        }));
      if (!evidence.loaded || !evidence.source?.startsWith("blob:")) {
        throw new Error("Stored screenshot did not render from the binary fixture");
      }
      const lineOverPreview = await page
        .locator(".launches-reference-step-branch")
        .first()
        .evaluate((branch) => getComputedStyle(branch, "::before").content !== "none");
      if (lineOverPreview) {
        throw new Error("Step guide crosses the attachment preview");
      }
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      if (hasOverflow) throw new Error("Attachment preview overflows the viewport");
    }
  },
  {
    name: "launch-result-history",
    ready: ".launches-reference-history-table",
    hash: "#launch/L-1289/result/PAY-1042/history"
  },
  {
    name: "launch-result-defects",
    ready: ".launches-reference-defects article",
    hash: "#launch/L-1289/result/PAY-1042/defects"
  },
  {
    name: "launch-errors",
    ready: ".launches-reference-error-group",
    hash: "#launch/L-1289/errors",
    verify: verifyLaunchErrorsScreen
  },
  {
    name: "launch-charts",
    ready: ".launches-reference-chart-page .launches-reference-chart-card",
    hash: "#launch/L-1289/charts",
    verify: async (page) => {
      await page.getByLabel("Распределение по продолжительности").waitFor();
    }
  },
  {
    name: "launch-comparison",
    ready: ".launches-reference-comparison-row",
    hash: "#launch/L-1289/comparison",
    interact: async (page, language = "ru") => {
      await page
        .getByLabel(
          language === "en" ? "Compare the current launch with" : "Сравнить текущий запуск с"
        )
        .selectOption("L-1288");
      await page
        .getByRole("button", { name: language === "en" ? "Compare" : "Сравнить", exact: true })
        .click();
    },
    verify: async (page) => {
      await page.getByRole("table", { name: "Отличия тестов между запусками" }).waitFor();
      await page.getByText("Оплата картой после повторной авторизации").waitFor();
    }
  },
  {
    name: "launch-comparison-matrix",
    ready: ".launches-reference-matrix-table",
    hash: "#launch/L-1289/comparison",
    interact: showComparisonMatrix,
    verify: verifyComparisonMatrix
  },
  {
    name: "selected-test-case",
    ready: ".case-linked-automations button:enabled",
    hash: "#case/TC-1042/overview",
    verify: async (page) => {
      await verifyVisibleCaseTab(page, "Обзор");
      await page.locator(".case-specification li").first().waitFor();
      const links = page.locator(".case-linked-automations button:enabled");
      await links.filter({ hasText: "Результатов 12 · PAY-1042" }).waitFor();
      await links.filter({ hasText: "Результатов 1 · MOB-0003" }).waitFor();
      await page.getByText("Успешно 10 из 13", { exact: true }).waitFor({ state: "attached" });
      await page
        .getByText("Expected payment confirmation to be visible", { exact: true })
        .first()
        .waitFor();
      const count = await page.locator(".tc-detail-reference-history-item:enabled").count();
      if (count !== 7) throw new Error("Linked manual case requires seven navigable runs");
      await verifyCaseOverview(page);
    }
  },
  {
    name: "test-case-editor",
    hash: "#case/TC-1042/overview",
    prepare: async (page, language = "ru") => {
      await page
        .getByRole("button", { name: language === "en" ? "Edit" : "Изменить", exact: true })
        .first()
        .click();
      await page.locator('[name="stepAction"]').first().waitFor();
      await page.evaluate(() => document.activeElement?.blur());
    },
    verify: async (page) => {
      if ((await page.locator('[name="stepAction"]').count()) !== 4)
        throw new Error("Case editor requires four steps");
      await page.locator(".case-automation-list").waitFor();
    }
  },
  {
    name: "selected-test-case-scenario",
    ready: ".tc-detail-reference-step-failure",
    hash: "#case/PAY-1042/overview",
    interact: async (page, language = "ru") => {
      await page
        .getByRole("heading", {
          name: language === "en" ? "Scenario from test result" : "Сценарий из тестового результата"
        })
        .evaluate((heading) => heading.scrollIntoView({ block: "start" }));
    },
    verify: async (page) => {
      const failure = page.locator(".tc-detail-reference-step-failure").first();
      await failure.waitFor();
      if (
        !(await failure.textContent())?.includes("AssertionError: expected payment confirmation")
      ) {
        throw new Error("Test-case scenario is missing the failed step exception");
      }
    }
  },
  {
    name: "selected-test-case-history",
    ready: ".tc-detail-reference-history-table",
    hash: "#case/PAY-1042/history",
    verify: async (page) => {
      await verifyVisibleCaseTab(page, "История результатов");
      await page.getByRole("heading", { name: "История результатов (12)" }).waitFor();
    }
  },
  {
    name: "selected-test-case-changes",
    ready: ".case-revisions__row mark:not(:empty)",
    hash: "#case/TC-1042/changelog",
    verify: async (page) => {
      await verifyVisibleCaseTab(page, "Изменения");
      await page.locator(".case-revisions__row mark", { hasText: "Товар доступен" }).waitFor();
    }
  },
  {
    name: "selected-test-case-defects",
    ready: ".tc-detail-reference-defects article",
    hash: "#case/PAY-1042/defects",
    verify: (page) => verifyVisibleCaseTab(page, "Дефекты")
  },
  {
    name: "test-runs",
    ready: ".runs-list > li:nth-child(7)",
    hash: "#runs",
    verify: verifyRunList(7)
  },
  {
    name: "test-run",
    ready: ".runs-case .runs-marks",
    hash: "#runs/run-48",
    interact: async (page, language = "ru") => {
      await page
        .getByRole("button", { name: language === "en" ? "Comment" : "Комментарий", exact: true })
        .click();
    },
    verify: async (page) => {
      await page.locator(".runs-case .runs-marks").first().waitFor();
      const comment = await page.getByLabel("Комментарий к проверке").inputValue();
      if (!comment.includes("PAY-337")) throw new Error("Missing failed case comment");
      if ((await page.locator(".runs-case").count()) !== 9)
        throw new Error("Run requires nine cases");
    }
  },
  {
    name: "test-plans",
    ready: ".runs-list > li:nth-child(5)",
    hash: "#runs/plans",
    verify: verifyRunList(5)
  },
  {
    name: "milestones",
    ready: ".runs-list > li:nth-child(4)",
    hash: "#runs/milestones",
    verify: verifyRunList(4)
  },
  { name: "defects-list", ready: ".defects-reference-result-row", hash: "#defects" },
  { name: "defects", ready: ".defects-reference-description", hash: "#defects/PAY-337" },
  { name: "automation", ready: ".automation-empty", hash: "#automation" },
  {
    name: "automation-plans",
    ready: ".automation-plan-card",
    hash: "#automation",
    verify: async (page) => {
      await page.getByText("Регрессия оформления заказа").waitFor();
      if ((await page.locator(".automation-grid .automation-card").count()) !== 3) {
        throw new Error("Automation plans screenshot requires three populated plans");
      }
    }
  },
  {
    name: "automation-jobs",
    ready: ".automation-table[data-kind=jobs] .automation-table-row:not(.automation-table-head)",
    hash: "#automation",
    interact: async (page, language = "ru") => {
      await page.getByRole("tab", { name: language === "en" ? /CI jobs/ : /CI-задачи/ }).click();
    },
    verify: async (page) => {
      await page.getByText("Checkout regression #7842").waitFor();
      if ((await page.locator('[aria-label="CI-задачи"] .automation-table-row').count()) !== 5) {
        throw new Error("Automation jobs screenshot requires four populated jobs");
      }
    }
  },
  {
    name: "automation-integrations",
    ready: ".automation-integration-card",
    hash: "#automation",
    interact: async (page, language = "ru") => {
      await page
        .getByRole("tab", { name: language === "en" ? /Integrations/ : /Интеграции/ })
        .click();
    },
    verify: async (page) => {
      await page.getByText("QA: результаты прогонов").waitFor();
      await page
        .getByRole("table", { name: "Доставки интеграций" })
        .getByText("automation-job.failed")
        .first()
        .waitFor();
    }
  },
  { name: "analytics", ready: ".analytics-reference-table-panel", hash: "#analytics" },
  {
    name: "dialog-dashboard-widget-delete",
    hash: "#dashboard/widgets",
    beforeNavigate: async (page) => {
      await seedDashboardWidget(page);
    },
    prepare: async (page) => {
      await page.locator(".dashboard-reference-widget-actions button").last().click();
    }
  },
  { name: "settings-access", ready: ".project-settings__member-card", hash: "#settings/access" },
  {
    name: "settings-visibility",
    ready: ".project-settings__policy-list",
    hash: "#settings/visibility",
    verify: async (page) => {
      await page.locator(".project-settings__policy-list").waitFor();
    }
  },
  { name: "settings-tokens", ready: ".project-settings__table--tokens", hash: "#settings/tokens" },
  {
    name: "settings-integrations",
    ready: ".project-settings__provider-row-main",
    hash: "#settings/integrations"
  },
  {
    name: "settings-retention",
    ready: ".project-settings__table--retention input",
    hash: "#settings/retention"
  },
  { name: "settings-fields", ready: ".project-settings__table--fields", hash: "#settings/fields" },
  {
    name: "dialog-role-matrix",
    hash: "#settings/access",
    prepare: async (page, language = "ru") => {
      await page
        .getByTitle(language === "en" ? "Show permissions matrix" : "Показать матрицу прав")
        .click();
    }
  },
  {
    name: "dialog-member-edit",
    hash: "#settings/access",
    prepare: async (page) => {
      await page
        .locator(".project-settings__member-card .project-settings__icon-button")
        .first()
        .click();
    }
  },
  {
    name: "dialog-integration-edit",
    hash: "#settings/integrations",
    prepare: async (page, language = "ru") => {
      await page
        .getByRole("button", {
          name: language === "en" ? "Edit integration Jira" : "Редактировать интеграцию Jira"
        })
        .click();
    }
  },
  {
    name: "dialog-integration-add",
    hash: "#settings/integrations",
    prepare: async (page, language = "ru") => {
      await page
        .locator(".project-settings__panel")
        .filter({ hasText: language === "en" ? "Link providers" : "Провайдеры ссылок" })
        .getByRole("button", { name: language === "en" ? "Add" : "Добавить" })
        .click();
    }
  },
  {
    name: "dialog-api-token",
    hash: "#settings/tokens",
    prepare: async (page, language = "ru") => {
      await page
        .locator(".project-settings__panel")
        .filter({ hasText: language === "en" ? "Project API tokens" : "API токены проекта" })
        .getByRole("button", { name: language === "en" ? "Create" : "Создать", exact: true })
        .click();
    }
  },
  {
    name: "quarantine-empty",
    ready: ".launches-reference-list-empty",
    hash: "#launch/L-1289/results?query=muted+%3D+true"
  },
  {
    name: "dialog-delete-launch",
    hash: "#launch/L-1289",
    prepare: async (page, language = "ru") => {
      await page
        .getByRole("button", { name: language === "en" ? "Delete" : "Удалить" })
        .first()
        .click();
    }
  }
];

function verifyRunList(count) {
  return async (page) => {
    const items = page.locator(".runs-list > li");
    await items.first().waitFor();
    if ((await items.count()) !== count)
      throw new Error("Expected " + count + " entries in " + page.url());
  };
}

async function verifyCaseOverview(page) {
  const expectedLabel = await page.locator(".case-detail-page").evaluate((root) => {
    const info = root.querySelector(".case-overview-info");
    const scenario = root.querySelector(".case-scenario");
    const history = root.querySelector(".tc-detail-reference-history-card");
    const background = getComputedStyle(root).backgroundColor;
    const cards = [info, scenario, history];
    if (
      cards.some(
        (card) =>
          !card || [background, "rgba(0, 0, 0, 0)"].includes(getComputedStyle(card).backgroundColor)
      )
    ) {
      throw new Error("Case overview cards must be distinct from the page background");
    }
    const first = info.getBoundingClientRect();
    const steps = scenario.getBoundingClientRect();
    const runs = history.getBoundingClientRect();
    if (
      steps.top <= first.bottom ||
      Math.abs(steps.left - first.left) > 1 ||
      Math.abs(steps.right - first.right) > 1
    ) {
      throw new Error("Case description and scenario must be separated and aligned");
    }
    const fields = root.querySelector(".tc-detail-reference-quick-fields");
    const summary = fields.querySelector("summary");
    const wasOpen = fields.open;
    const before = summary.getBoundingClientRect();
    fields.open = !wasOpen;
    const after = summary.getBoundingClientRect();
    fields.open = wasOpen;
    if (Math.abs(before.left - after.left) > 1 || Math.abs(before.top - after.top) > 1) {
      throw new Error("Opening case fields must keep the toggle in place");
    }
    return runs.bottom <= first.top ? "Скрыть свойства" : "Развернуть сценарий";
  });
  const toggle = page.locator('button[aria-controls="tc-detail-reference-side-rail"]');
  if ((await toggle.innerText()) !== expectedLabel)
    throw new Error("Wrong case properties toggle for this layout");
}

async function verifyVisibleCaseTab(page, label) {
  const tabs = page.getByRole("navigation", { name: "Вкладки тест-кейса" });
  const active = tabs.locator('button[aria-current="page"]');
  await active.waitFor();
  const actualLabel = (await active.textContent())?.trim() ?? "";
  const [tabsBox, activeBox] = await Promise.all([tabs.boundingBox(), active.boundingBox()]);
  if (
    !actualLabel.startsWith(label) ||
    tabsBox === null ||
    activeBox === null ||
    activeBox.x < tabsBox.x - 1 ||
    activeBox.x + activeBox.width > tabsBox.x + tabsBox.width + 1
  ) {
    throw new Error(`Case tab ${label} is not fully visible: ${actualLabel}`);
  }
}

/** Both CI layout checks and screenshot capture must reach the actual fixture.
 * A stalled data request must fail the check, even when the loading shell fits. */
export async function showScreenContent(page, screen, language = "ru") {
  await screen.interact?.(page, language);
  await screen.prepare?.(page, language);
  if (!screen.prepare && !screen.ready)
    throw new Error("Missing readiness check for " + screen.name);
  const marker = screen.prepare ? page.getByRole("dialog") : page.locator(screen.ready).first();
  await marker.waitFor({ state: "visible", timeout: 10000 });
  if (screen.name === "launch-result-attachment") await marker.evaluate((image) => image.decode());
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
