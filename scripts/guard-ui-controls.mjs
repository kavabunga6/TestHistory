import assert from "node:assert/strict";
import path from "node:path";
import { checkCopy } from "./check-copy.mjs";
import { withUiGuardPage } from "./ui-guard-session.mjs";
import { applyLayout, openFixture, sizes } from "./ui-layout-matrix.mjs";
import { measureControls } from "./measure-ui-controls.mjs";

const button = (name) => (page) => page.getByRole("button", { name, exact: true }).first().click();
const click = (selector) => (page) => page.locator(selector).first().click();
const createCase = button(/^(Создать тест-кейс|Create test case)$/);
const dialog = ".modal-dialog:visible";
const controls = [
  ["test-cases", "pager", ".reference-list-pagination"],
  ["defects-list", "pager", ".reference-list-pagination"],
  ["launches", "pager", ".reference-list-pagination"],
  ["launch-results", "pager", ".launches-results-pagination"],
  ["selected-test-case-history", "pager", ".pagination--compact"],
  ["selected-test-case-history", "copy", ".reference-result-id-copy .copy-button"],
  ["launch-result-history", "copy", ".launches-reference-result-identifiers .copy-button"],
  ["launch-detail", "copy", ".launches-reference-heading-meta .copy-button"],
  ["defects", "copy", ".defects-reference-section .copy-button"],
  [
    "automation-integrations",
    "copy",
    ".automation-integration-actions .copy-button",
    click('.automation-tabs [data-tab-id="integrations"]')
  ],
  [
    "dialog-role-matrix",
    "dialog",
    dialog,
    (page) => page.getByTitle(/^(Показать матрицу прав|Show permissions matrix)$/).click()
  ],
  [
    "dialog-member-edit",
    "dialog",
    dialog,
    click(".project-settings__member-card .project-settings__icon-button")
  ],
  [
    "dialog-integration-edit",
    "dialog",
    dialog,
    button(/^(Редактировать интеграцию|Edit integration) Jira$/)
  ],
  [
    "dialog-api-token",
    "dialog",
    dialog,
    (page) =>
      page
        .locator(".project-settings__panel")
        .filter({ hasText: /API токены проекта|Project API tokens/ })
        .getByRole("button", { name: /^(Создать|Create)$/ })
        .click()
  ],
  [
    "dialog-dashboard-widget-settings",
    "dialog",
    dialog,
    click(".coverage-cases .board-widget-settings")
  ],
  ["dialog-delete-launch", "dialog", dialog, button(/^(Удалить|Delete)$/)],
  ["settings-access", "dialog", ".account-dialog", button(/^(Мой профиль|My profile)$/)],
  ["settings-tokens", "dialog", ".typography-dialog", button(/^(Шрифт|Font)$/)],
  ["launches", "dialog", ".thql-dialog", click(".thql-search__manage")],
  ["test-cases", "dialog", ".runs-dialog", button(/^(Создать прогон|Create test run)$/)],
  ["test-cases", "dialog", ".case-editor", createCase],
  ["test-cases", "dialog", ".case-library", createCase, click(".case-library-open")],
  ["test-cases", "dialog", ".case-paste", createCase, click(".case-paste-button")]
];

const failures = [];
const screenshots = process.env.WEB_CONTROLS_SCREENSHOT_DIR;
await withUiGuardPage(process.env.WEB_CONTROLS_PORT ?? "5192", async (page, baseUrl) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const lang of ["ru", "en"]) {
    for (const [fixture, kind, selector, ...actions] of controls) {
      const key = [lang, fixture, kind, selector].join(" ");
      try {
        await openFixture(page, baseUrl, fixture, lang);
        for (const action of actions) await action(page);
        const control = page.locator(selector).first();
        await control.waitFor();
        if (kind === "dialog") {
          assert.ok(
            await control.evaluate(
              (el) =>
                el.matches(".modal-dialog") &&
                (el.getAttribute("aria-label") ||
                  document.getElementById(el.getAttribute("aria-labelledby"))?.textContent)
            ),
            "Dialog missing a label or shared shell"
          );
        }
        if (kind === "copy") await checkCopy(control);
        if (fixture === "launch-results") await checkPages(control);
        for (const size of sizes) {
          await applyLayout(page, size);
          const issues = await measureControls(control, kind);
          const id = key + " " + size.join("/");
          if (issues.length) failures.push(id + " " + issues.join(", "));
          if (screenshots && lang === "ru" && (issues.length || [1440, 1024].includes(size[0]))) {
            const file =
              [fixture, kind, selector.replace(/[^\w-]/g, ""), size[0], size[3]].join("-") + ".png";
            await page.screenshot({ path: path.join(screenshots, file), animations: "disabled" });
          }
        }
        if (kind === "dialog") {
          await page.keyboard.press("Escape");
          await control.waitFor({ state: "hidden" });
          if (selector === ".case-paste" || selector === ".case-library") {
            const editor = page.locator("form.case-editor");
            assert.ok(await editor.isVisible(), "Escape also closed parent editor");
            await page.keyboard.press("Escape");
            await editor.waitFor({ state: "hidden" });
          }
        }
      } catch (error) {
        failures.push(key + " " + error.message);
      }
    }
  }
});
if (failures.length) throw new Error(failures.join("\n"));
console.log(
  `Shared UI controls passed on ${controls.length} scenarios × ${sizes.length} sizes × 2 languages.`
);

async function checkPages(nav) {
  const buttons = nav.locator(".pagination__actions button");
  const select = nav.locator(".pagination__size select");
  const range = nav.locator(".pagination__range");
  await range.filter({ hasText: /1–25\D+100/ }).waitFor();
  assert.ok(await buttons.first().isDisabled());
  await buttons.last().click();
  await range.filter({ hasText: /26–50\D+100/ }).waitFor();
  await buttons.first().click();
  await range.filter({ hasText: /1–25\D+100/ }).waitFor();
  await select.selectOption("100");
  await range.filter({ hasText: /1–100\D+100/ }).waitFor();
  assert.ok((await buttons.first().isDisabled()) && (await buttons.last().isDisabled()));
}
