import assert from "node:assert/strict";
import path from "node:path";
import { measureTabs } from "./measure-screen-tabs.mjs";
import { resetUiGuardSession, withUiGuardPage } from "./ui-guard-session.mjs";
import { screens } from "./ui-screenshot-screens.mjs";

const rows = [
  ["selected-test-case-history", ".tc-detail-reference-tabs"],
  ["settings-integrations", ".project-settings__tabs"],
  ["automation", ".automation-tabs"],
  ["dashboard", ".boards-nav"],
  ["test-runs", ".runs-tabs"],
  ["launch-detail", ".launches-reference-tabs--top"],
  ["launch-result-history", ".launches-reference-result-tabs"],
  ["settings-access", ".account-nav", [["Мой профиль", "My profile"]]],
  [
    "test-cases",
    ".case-library__tabs",
    [
      ["Создать тест-кейс", "Create test case"],
      ["Библиотека проекта", "Project library"]
    ]
  ],
  ["auth-login", ".auth-login__switch"]
];

// Width, height and actual sizes of headings, body text and counters. Resize the same
// mounted row to exercise both directions of the overflow transition.
const sizes = [
  [2530, 1292, 18, 16, 14],
  [1440, 1000, 16, 14, 12],
  [1120, 900, 20, 18, 16],
  [820, 900, 16, 14, 12],
  [390, 844, 16, 14, 12],
  [320, 700, 20, 18, 16],
  [390, 844, 24, 22, 22],
  [320, 700, 32, 32, 32],
  [1440, 1000, 8, 8, 8]
];

const screenshots = process.env.WEB_TAB_SCREENSHOT_DIR;
const failures = [];
await withUiGuardPage(process.env.WEB_TAB_LAYOUT_PORT ?? "5191", async (page, baseUrl) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const language of ["ru", "en"]) {
    for (const [name, selector, actions = []] of rows) {
      const fixture = screens.find((screen) => screen.name === name);
      assert.ok(fixture, "Missing UI fixture for " + name);
      const key = language + " " + selector;
      try {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await resetUiGuardSession(page, fixture.auth !== false);
        await page.evaluate(
          (lang) => localStorage.setItem("testhistory.language.v1", lang),
          language
        );
        await page.goto(baseUrl + "/?screen=" + name + fixture.hash, {
          waitUntil: "domcontentloaded"
        });
        for (const [ru, en] of actions) {
          await page
            .getByRole("button", { name: language === "ru" ? ru : en, exact: true })
            .click();
        }
        const nav = page.locator(selector + ".screen-tabs");
        await nav.locator(".active").waitFor();
        const bar = nav.locator("..");
        for (const [width, height, heading, body, meta] of sizes) {
          const fonts = { heading, body, meta, title: Math.min(32, body + 10) };
          const label =
            key +
            " " +
            width +
            "x" +
            height +
            " heading/body/meta " +
            [heading, body, meta].join("/");
          await page.setViewportSize({ width, height });
          await page.evaluate((profile) => {
            for (const [role, size] of Object.entries(profile)) {
              document.documentElement.style.setProperty("--th-font-" + role, size + "px");
            }
          }, fonts);
          try {
            await measureTabs(nav, fonts);
            if (screenshots && language === "ru") {
              await bar.screenshot({
                path: path.join(
                  screenshots,
                  selector.slice(1) + "-" + width + "-" + heading + ".png"
                ),
                animations: "disabled"
              });
            }
            if (width === 320) {
              await checkPages(nav, bar);
              if (name === "automation") await checkKeyboard(nav);
            }
          } catch (error) {
            failures.push(label + " " + error.message);
          }
        }
      } catch (error) {
        failures.push(key + " " + error.message);
      }
    }
  }
});
if (failures.length) throw new Error(failures.join("\n"));
console.log(`Tab layout passed on ${rows.length} screens × ${sizes.length} sizes × 2 languages.`);

async function checkPages(nav, bar) {
  const arrows = bar.locator(".screen-tabs__scroll");
  if (!(await arrows.count())) return;
  const items = nav.locator(".screen-tabs__item");
  const count = await items.count();
  const seen = new Set();
  for (const arrow of [arrows.first(), arrows.last()]) {
    for (let i = 0; i < count; i++) {
      const shown = await items.evaluateAll(async (buttons) => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const bounds = buttons[0].parentElement.getBoundingClientRect();
        return buttons
          .filter((button) => {
            const box = button.getBoundingClientRect();
            return (
              getComputedStyle(button).opacity === "1" &&
              box.left >= bounds.left - 1 &&
              box.right <= bounds.right + 1
            );
          })
          .map((button) => button.dataset.tabId);
      });
      assert.ok(shown.length, "Empty tab page");
      for (const id of shown) seen.add(id);
      if (await arrow.isDisabled()) break;
      await arrow.click();
    }
    assert.ok(await arrow.isDisabled(), "Navigation should stop at the edge");
  }
  assert.equal(seen.size, count, "Some tabs cannot be reached with the arrow controls");
}

async function checkKeyboard(nav) {
  const tabs = nav.getByRole("tab");
  await tabs.first().focus();
  for (const [key, index] of [
    ["End", 2],
    ["ArrowLeft", 1],
    ["ArrowRight", 2],
    ["Home", 0]
  ]) {
    await nav.page().keyboard.press(key);
    const selected = tabs.nth(index);
    await selected.and(nav.locator('[aria-selected="true"]')).waitFor();
    assert.ok(await selected.evaluate((element) => element === document.activeElement));
    await measureTabs(nav);
  }
}
