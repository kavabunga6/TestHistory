import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { withUiGuardPage, resetUiGuardSession } from "./ui-guard-session.mjs";
import { applyLayout, sizes } from "./ui-layout-matrix.mjs";
import { mockOperations } from "./ui-api-fixture-operations.mjs";
import { inspectStateLayout } from "./ui-state-layout.mjs";

const capture = process.env.TESTHISTORY_UI_STATE_OUTPUT;
if (capture) await mkdir(capture, { recursive: true });
const errors = [];
let checks = 0;
const filter = process.argv.slice(2);
const includes = (name) => !filter.length || filter.some((part) => name.startsWith(part));
const cases = [
  ["storage-running", "#operations/storage", ".operations-notice progress", ".operations-screen"],
  [
    "case-retries",
    "#case/PAY-1042/retries",
    ".tc-detail-reference-attempt-list article.is-final",
    ".tc-detail-reference-tab-panel"
  ],
  [
    "case-attachments",
    "#case/PAY-1042/attachments",
    ".tc-detail-reference-attachments article",
    ".tc-detail-reference-tab-panel"
  ],
  [
    "case-quarantine",
    "#case/PAY-1042/quarantine",
    ".tc-detail-reference-quarantine",
    ".tc-detail-reference-tab-panel"
  ],
  ["projects-long", "#projects", ".projects-reference__card", ".projects-reference"],
  ["projects-empty", "#projects", ".projects-reference__empty", ".projects-reference"],
  ["projects-error", "#projects", ".projects-reference__empty button", ".projects-reference"],
  [
    "analytics-empty",
    "#analytics",
    ".analytics-reference-empty-state",
    ".analytics-reference-screen"
  ],
  [
    "analytics-error",
    "#analytics",
    ".analytics-reference-availability.is-error",
    ".analytics-reference-screen"
  ],
  [
    "settings-oidc",
    "#settings/access",
    ".project-settings__enterprise-panel",
    ".project-settings__enterprise-panel"
  ],
  ["settings-migration", "#settings/integrations", ".rail-issues-toggle", ".rail-report"],
  [
    "settings-retention",
    "#settings/retention",
    ".project-settings__table--retention input",
    ".project-settings__retention"
  ],
  ["automation-owner", "#automation", "#automation-tab-integrations", ".automation-content"],
  ["auth-register", "#launch", "#auth-register-tab", ".auth-login"],
  ["auth-failure", "#launch", "#auth-email", ".auth-login"],
  ["expired", "#launch", "#auth-email", ".auth-login"],
  ["jobs-empty", "#operations", ".operations-panel .management-empty", ".operations-screen"],
  ["jobs-loading", "#operations", ".operations-panel [role=status]", ".operations-screen"],
  ["jobs-error", "#operations", ".operations-panel [role=alert]", ".operations-screen"],
  ["jobs", "#operations", ".operations-jobs tbody tr", ".operations-screen"],
  ["viewer", "#operations", ".operations-jobs tbody tr", ".operations-screen"],
  ["viewer-denied", "#operations/server", ".operations-screen [role=alert]", ".operations-screen"],
  ["server", "#operations/server", ".backup-entry", ".operations-screen"],
  ["server-cron", "#operations/server", ".operations-schedule code", ".operations-screen"],
  ["server-disabled", "#operations/server", ".operations-backup", ".operations-screen"],
  ["storage", "#operations/storage", ".operations-controls-storage", ".operations-screen"],
  ["stability", "#analytics/stability", ".stability-table tbody tr", ".stability-screen"]
];
async function prepare(page, name) {
  if (name === "server-cron") await page.locator(".backup-entry").first().waitFor();
  if (name === "settings-oidc") {
    await page
      .locator(
        ".project-settings__enterprise-panel > header button, .project-settings__enterprise-panel button"
      )
      .first()
      .click();
    await page.locator(".project-settings__enterprise-form").waitFor();
  }
  if (name === "settings-migration") {
    await page.locator(".rail-issues-toggle").first().click();
    await page.locator(".rail-stage-issues:visible").first().waitFor();
  }
  if (name === "automation-owner") {
    await page.locator("#automation-tab-integrations").click();
    await page.locator(".automation-toolbar-actions button:first-child").click();
    await page.locator('[value="test-stability.regression"]').check();
    const owner = page.locator("[name=stabilityOwner]");
    assert.equal(await owner.evaluate((input) => input.checkValidity()), false);
    await owner.fill("Payments QA");
    assert.equal(await owner.evaluate((input) => input.checkValidity()), true);
  }
  if (name === "auth-register") {
    await page.locator("#auth-register-tab").click();
    await page.locator("#auth-name").waitFor();
  }
  if (name === "auth-failure") {
    await page.locator("#auth-email").fill("user@example.test");
    await page.locator("#auth-password").fill("synthetic-value");
    await page.locator(".auth-login__submit").click();
    await page.locator(".auth-login__feedback[role=alert]").waitFor();
  }
  if (name === "storage") {
    await page.locator(".operations-controls-storage button:enabled").waitFor();
    await page.locator(".operations-controls-storage button").click();
    const toggle = page.locator(".operations-protected").first();
    const row = toggle.locator("xpath=ancestor::tr");
    const height = await row.evaluate((node) => node.clientHeight);
    await toggle.click();
    const reasons = page.locator(".operations-exclusions:visible");
    await reasons.waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.equal(await reasons.getAttribute("id"), await toggle.getAttribute("aria-controls"));
    assert.equal(await row.evaluate((node) => node.clientHeight), height);
    assert.equal(await reasons.locator("li").count(), 5);
  }
  if (name === "stability") {
    await page.locator(".stability-explanation summary").click();
    assert.match(
      await page.locator(".operations-result").first().getAttribute("href"),
      /^#launch\/L-1289\/result\/PAY-1042$/
    );
  }
}

async function matrix(page, name, language, selector) {
  const profiles = [
    "jobs",
    "stability",
    "storage",
    "storage-confirm",
    "server",
    "server-cron",
    "backup-history",
    "backup-delete",
    "backup-weekly",
    "backup-errors",
    "backup-interval",
    "backup-cron",
    "backup-cron-invalid",
    "settings-retention"
  ].includes(name)
    ? [...sizes, [1024, 960, 32, 32, 32]]
    : sizes;
  for (const size of profiles) {
    const fonts = await applyLayout(page, size);
    const issues = await page.evaluate(inspectStateLayout, { selector, body: fonts.body });
    checks++;
    if (issues.length) errors.push([name, language, size[0], fonts.body, ...issues]);
    if (
      capture &&
      ((language === "ru" && (size === sizes[1] || size === sizes[3])) || issues.length)
    ) {
      if (name === "backup-history" || name === "server")
        await page
          .locator(".operations-backup")
          .evaluate((node) => node.scrollIntoView({ block: "start" }));
      await page.screenshot({
        path: join(
          capture,
          name + "-" + size[0] + "-" + fonts.body + (language === "en" ? "-en" : "") + ".png"
        ),
        animations: "disabled",
        timeout: 6000
      });
    }
  }
  await applyLayout(page, sizes[1]);
}

async function checkCleanupStatusChanges(page, state) {
  const count = state.applied.length;
  const dialog = page.locator(".operations-dialog");
  const button = dialog.locator(".operations-danger");
  // Exercise every pair of states while the user is deciding whether to confirm.
  const cases = ["storage-running", "storage-status-error", "storage"];
  for (const from of cases) {
    for (const to of cases) {
      for (const scenario of [from, to]) {
        state.scenario = scenario;
        const response = page.waitForResponse((r) =>
          r.url().endsWith("/operations/retention/status")
        );
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await response;
        const ready = scenario === "storage";
        await dialog
          .locator(
            ready
              ? ".operations-danger:enabled"
              : scenario === "storage-running"
                ? "[role=status]"
                : "[role=alert]"
          )
          .waitFor();
        assert.equal(await button.isEnabled(), ready);
        assert.equal(
          await dialog.locator("[role=alert]").count(),
          scenario === "storage-status-error" ? 1 : 0
        );
        assert.equal(state.applied.length, count);
      }
    }
  }
}

async function checkBackupHistory(page, language, state) {
  const rows = page.locator(".backup-entry");
  assert.equal(await rows.count(), 5);
  assert.equal(await rows.locator(".backup-check:enabled").count(), 5);
  assert.equal(await rows.locator(".backup-download:enabled").count(), 5);
  assert.equal(await rows.locator(".backup-latest").count(), 1);
  const old = rows.nth(1);
  assert.equal(await old.locator(".operations-state.is-failed").count(), 1);
  const toggle = old.locator(".backup-toggle");
  await toggle.click();
  const details = page.locator(".backup-expanded");
  assert.equal(await toggle.getAttribute("aria-controls"), await details.getAttribute("id"));
  await matrix(page, "backup-history", language, ".operations-screen");
  await toggle.click();
  await details.waitFor({ state: "detached" });
  await old.locator(".backup-remove").click();
  const dialog = page.locator(".confirm-delete-dialog");
  await dialog.waitFor();
  assert.ok(
    (await dialog.innerText()).includes(await old.locator(".backup-toggle time").innerText())
  );
  await matrix(page, "backup-delete", language, ".confirm-delete-dialog");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await rows.count(), 5);
  const nav = page.locator(".backup-history .pagination__actions button");
  await nav.last().click();
  await page.locator(".backup-history .pagination__actions button:last-child:disabled").waitFor();
  await rows.nth(4).waitFor({ state: "detached" });
  assert.equal(await rows.count(), 2);
  assert.equal(await nav.last().isDisabled(), true);
  await nav.first().click();
  await rows.nth(4).waitFor();
  state.incompleteBackups = true;
  await nav.last().click();
  await page.locator(".backup-history .operations-alert").waitFor();
  assert.equal(await rows.count(), 1);
  await rows.first().locator(".backup-remove").click();
  await dialog.waitFor();
  assert.match(
    await dialog.innerText(),
    language === "ru" ? /другая проверенная копия/ : /another verified backup/
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  state.incompleteBackups = false;
  await nav.first().click();
  await rows.nth(4).waitFor();
}

async function checkScheduleDialog(page, language, state) {
  const button = page.locator(".operations-schedule button");
  await button.click();
  const dialog = page.locator(".backup-dialog");
  const frequency = dialog.locator("[name=frequency]");
  const days = dialog.locator("[name=retentionDays]");
  const save = dialog.locator("[type=submit]");
  await frequency.waitFor();
  assert.equal(await frequency.inputValue(), "weekly");
  assert.equal(await save.isDisabled(), true);
  await dialog.locator(".backup-week input:checked").press("ArrowRight");
  assert.equal(await dialog.locator(".backup-week input:checked").inputValue(), "7");
  assert.equal(await save.isEnabled(), true);
  await matrix(page, "backup-weekly", language, ".operations-screen");
  await days.fill("0");
  assert.equal(await save.isDisabled(), true);
  assert.equal(await dialog.locator("small[role=alert]").count(), 1);
  await matrix(page, "backup-errors", language, ".operations-screen");
  await frequency.selectOption("daily");
  assert.equal(await dialog.locator(".backup-week").count(), 0);
  await days.fill("");
  assert.equal(await save.isEnabled(), true);
  await frequency.selectOption("interval");
  await dialog.locator("[name=unit]").selectOption("1440");
  await dialog.locator("[name=interval]").fill("32");
  assert.equal(await save.isDisabled(), true);
  await matrix(page, "backup-interval", language, ".operations-screen");
  await frequency.selectOption("cron");
  const field = dialog.locator("[name=expression]");
  await field.fill("*/0 * * * MON-FRI");
  await dialog.locator("#backup-cron-error").waitFor();
  assert.equal(await save.isDisabled(), true);
  await matrix(page, "backup-cron-invalid", language, ".operations-screen");
  const fieldTop = async () => field.evaluate((node) => node.getBoundingClientRect().top);
  const top = await fieldTop();
  state.cronUnavailable = true;
  await field.fill("0 3 * * 1-5");
  const retry = dialog.locator(".backup-cron-failure button");
  await retry.waitFor();
  assert.equal(await save.isDisabled(), true);
  assert.ok(Math.abs((await fieldTop()) - top) <= 1, "Cron input moved after a network error");
  state.cronUnavailable = false;
  await retry.click();
  const runs = dialog.locator(".backup-cron-preview time");
  await runs.nth(2).waitFor();
  assert.equal(await runs.count(), 3);
  assert.ok(Math.abs((await fieldTop()) - top) <= 1, "Cron input moved after preview");
  assert.equal(await save.isEnabled(), true);
  await days.fill("30");
  await matrix(page, "backup-cron", language, ".operations-screen");
  await field.fill("");
  assert.equal(await save.isDisabled(), true);
  assert.equal(await runs.count(), 0);
  await frequency.selectOption("manual");
  assert.equal(await days.isDisabled(), true);
  assert.equal(await save.isEnabled(), true);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await button.evaluate((node) => node === document.activeElement), true);
}

async function interactions(page, name, state, language) {
  if (name === "jobs") {
    const rows = page.locator(".operations-jobs tbody tr");
    const modal = page.locator(".operations-dialog");
    await rows.nth(1).locator("button").click();
    await modal.waitFor();
    await matrix(page, "job-log", language, ".operations-screen");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      modal.locator("footer button").first().click()
    ]);
    const json = JSON.parse(await readFile(await download.path(), "utf8"));
    assert.deepEqual(
      json.log.map((x) => x.reason),
      ["connection", "notice"]
    );
    assert.equal("id" in json || "pipelineUrl" in json || "launchId" in json, false);
    const resumes = state.resumes;
    await modal.locator(".operations-primary").click();
    await modal.locator("[role=alert]").waitFor();
    assert.equal(state.resumes, resumes + 1);
    await modal.locator(".operations-links a").click();
    await page.locator(".rail-issues-toggle").first().waitFor();
    await page.goBack();
    await rows.nth(3).locator("button").click();
    const attempts = state.retries.length;
    await modal.locator(".operations-primary").click();
    await modal.locator("[role=status]").first().waitFor();
    assert.equal(state.retries.length, attempts);
    await modal.locator(".operations-primary").click();
    await page.locator(".operations-notice").waitFor();
    assert.equal(state.retries.length, attempts + 1);
    assert.deepEqual(state.retries.at(-1), { revision: 4 });
    await page.locator(".operations-controls select").first().selectOption("delivery");
    await rows.nth(1).waitFor({ state: "detached" });
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);
  }
  if (name === "storage") {
    const toggles = page.locator(".operations-protected");
    const reasons = page.locator(".operations-exclusions:visible");
    await toggles.nth(1).press("Enter");
    assert.equal(await reasons.count(), 2);
    await toggles.first().press("Space");
    assert.equal(await toggles.first().getAttribute("aria-expanded"), "false");
    assert.equal(await reasons.count(), 1);
    assert.equal(
      await reasons.getAttribute("id"),
      await toggles.nth(1).getAttribute("aria-controls")
    );
    const count = state.applied.length;
    await page.locator(".operations-danger").click();
    await page.locator(".operations-dialog").waitFor();
    await matrix(page, "storage-confirm", language, ".operations-screen");
    await checkCleanupStatusChanges(page, state);
    await page.keyboard.press("Escape");
    await page.locator(".operations-dialog").waitFor({ state: "hidden" });
    assert.equal(state.applied.length, count);
    await page.locator(".operations-danger").click();
    await page.locator(".operations-dialog .operations-danger").click();
    await page.locator(".operations-dialog [role=alert] a").waitFor();
    assert.equal(state.applied.length, count + 1);
    assert.equal(state.applied.at(-1).confirmed, true);
    assert.equal(state.applied.at(-1).confirmation, "a".repeat(64));
    await page.keyboard.press("Escape");
    await page.locator(".operations-controls input").fill("120");
    assert.equal(await page.locator(".operations-storage").count(), 0);
  }
  if (name === "stability") {
    const rows = page.locator(".stability-table tbody tr");
    const longTitle = rows.nth(1).locator(".operations-result");
    assert.ok(await longTitle.evaluate((node) => node.scrollWidth > node.clientWidth));
    await rows.first().locator(".operations-result").focus();
    await page.keyboard.press("Tab");
    assert.ok(await longTitle.evaluate((node) => node.matches(":focus-visible")));
    assert.ok(
      await rows
        .nth(1)
        .locator(".operations-result, .stability-context span")
        .evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth + 1))
    );
    const filter = page.locator(".operations-controls select");
    const search = page.locator(".operations-controls input[type=search]");
    await filter.selectOption("recovered");
    await rows.nth(1).waitFor({ state: "detached" });
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);
    await search.fill("RecalculateOrder");
    await page.locator(".management-empty button").click();
    await rows.nth(1).waitFor();
    assert.equal(await filter.inputValue(), "");
    assert.equal(await search.inputValue(), "");
  }
  if (name === "server") {
    assert.equal(await page.locator(".operations-server").count(), 5);
    await checkBackupHistory(page, language, state);
    await checkScheduleDialog(page, language, state);
    const backups = state.backups;
    const updated = page.waitForResponse((r) => r.url().endsWith("/operations/metrics"));
    await page.locator(".operations-backup .operations-primary").click();
    await updated;
    assert.equal(state.backups, backups + 1);
  }
  if (name === "server-disabled") {
    assert.equal(await page.locator(".operations-backup button").count(), 2);
    assert.equal(await page.locator(".operations-backup button:enabled").count(), 0);
  }
  if (name === "storage-running")
    assert.equal(await page.locator(".operations-controls-storage button").isDisabled(), true);
  if (name === "viewer") assert.equal(await page.locator(".operations-tabs").count(), 0);
}

await withUiGuardPage("5298", async (page, base) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const state = await mockOperations(page);
  page.on("pageerror", (error) => errors.push([state.scenario, error.message.slice(0, 200)]));
  for (const [name, hash, ready, selector] of cases) {
    if (!includes(name)) continue;
    for (const language of ["ru", "en"]) {
      state.scenario = name;
      const before = state.adminReads;
      const hold = Promise.withResolvers();
      state.hold = hold.promise;
      try {
        await resetUiGuardSession(page, !name.startsWith("auth-"));
        await page.evaluate(
          ({ language, viewer }) => {
            localStorage.setItem("testhistory.language.v1", language);
            if (viewer) localStorage.setItem("testhistory.userRole", "user");
          },
          { language, viewer: name.startsWith("viewer") }
        );
        const fixture = name.startsWith("case-") ? "selected-test-case-history" : name;
        // A hash-only navigation can reuse the previous React tree and its filters.
        await page.goto(base + "/?screen=" + fixture + "&profile=" + language + hash, {
          waitUntil: "domcontentloaded"
        });
        await page.locator(ready).first().waitFor();
        await prepare(page, name);
        await matrix(page, name, language, selector);
        await interactions(page, name, state, language);
        if (name.startsWith("viewer")) assert.equal(state.adminReads, before);
      } catch (error) {
        errors.push([name, language, error.stack?.slice(0, 600) ?? error.message]);
      } finally {
        hold.resolve();
      }
    }
  }
});
if (errors.length) console.error(JSON.stringify(errors, null, 2));
assert.ok(checks > 0);
assert.equal(errors.length, 0);
console.log("Passed " + checks + " desktop state profiles in RU and EN.");
