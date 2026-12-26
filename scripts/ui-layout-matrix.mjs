import assert from "node:assert/strict";
import { resetUiGuardSession } from "./ui-guard-session.mjs";
import { screens } from "./ui-screenshot-screens.mjs";

// Width, height and actual sizes of headings, body text and counters. Resize the same
// mounted row to exercise both directions of the overflow transition.
export const sizes = [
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

export async function openFixture(page, baseUrl, name, language) {
  const fixture = screens.find((screen) => screen.name === name);
  assert.ok(fixture, "Missing UI fixture for " + name);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await resetUiGuardSession(page, fixture.auth !== false);
  await page.evaluate((lang) => localStorage.setItem("testhistory.language.v1", lang), language);
  await page.goto(baseUrl + "/?screen=" + name + fixture.hash, { waitUntil: "domcontentloaded" });
}

export async function applyLayout(page, [width, height, heading, body, meta]) {
  const fonts = { heading, body, meta, title: Math.min(32, body + 10) };
  await page.setViewportSize({ width, height });
  await page.evaluate((profile) => {
    for (const [role, size] of Object.entries(profile)) {
      document.documentElement.style.setProperty("--th-font-" + role, size + "px");
    }
  }, fonts);
  return fonts;
}
