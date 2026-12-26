import assert from "node:assert/strict";
import { measureTabs } from "./measure-screen-tabs.mjs";
import { fixedBounds } from "./check-case-dialogs.mjs";
import { createUiFixtureSession } from "./ui-api-fixtures.mjs";

export async function checkCaseTabs(page, baseUrl) {
  const fixture = createUiFixtureSession();
  const routes = /\/api\/v1\/(?:test-cases|launches)(?:[/?]|$)/;
  const serveCase = (route) => {
    const request = route.request();
    if (request.method() !== "GET") return route.fallback();
    const url = new URL(request.url());
    const json = fixture(url.pathname, "GET", null, url.search, "selected-test-case-history");
    return json ? route.fulfill({ json }) : route.fallback();
  };
  const initialSize = page.viewportSize();
  await page.route(routes, serveCase);
  try {
    await page.setViewportSize({ width: 2530, height: 1100 });
    await page.goto(baseUrl + "/?check=case-tabs#case/PAY-1042/overview");
    const nav = page.getByRole("navigation", { name: "Вкладки тест-кейса" });
    const current = nav.locator('[aria-current="page"]');
    const history = nav.getByRole("button", { name: /История результатов/ });
    await current.filter({ hasText: "Обзор" }).waitFor();
    await history.locator("span").waitFor();
    const overviewLayout = await measureTabs(nav);
    await checkCaseHeader(page);
    await history.click();
    await page.waitForURL(/#case\/PAY-1042\/history$/);
    await current.filter({ hasText: "История результатов" }).waitFor();
    const historyLayout = await measureTabs(nav);
    assert.deepEqual(historyLayout, overviewLayout, "Changing tabs shifted the row");

    for (const width of [1120, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 850 });
      await measureTabs(nav);
    }
    await page.evaluate(() => {
      for (const role of ["body", "heading", "meta"]) {
        document.documentElement.style.setProperty("--th-font-" + role, "32px");
      }
    });
    await measureTabs(nav);
    await nav.evaluate((row) => {
      const scroller = row.closest(".tc-detail-reference-details");
      scroller.scrollTop = scroller.scrollHeight;
      if (Math.abs(row.getBoundingClientRect().top - scroller.getBoundingClientRect().top) > 1) {
        throw new Error("Case tabs should stay flush with the top of the scroll area");
      }
      scroller.scrollTop = 0;
    });
    await nav.getByRole("button", { name: "Обзор" }).click();
    await page.waitForURL(/#case\/PAY-1042\/overview$/);
    await checkCaseHeader(page);
    const step = page.locator(".tc-detail-reference-step-copy").first();
    assert.ok(
      await step.evaluate((label) => label.clientWidth >= label.parentElement.clientWidth * 0.8),
      "The step name needs space to wrap below its metadata at the largest font size"
    );
    await nav.getByRole("button", { name: /Дефекты/ }).click();
    await page.waitForURL(/#case\/PAY-1042\/defects$/);
    await measureTabs(nav);
  } finally {
    await page.unroute(routes, serveCase);
    await page.setViewportSize(initialSize);
  }
}

async function checkCaseHeader(page) {
  const fields = page.locator(".case-result-controls summary");
  await page.locator(".case-show-history").waitFor();
  await fields.scrollIntoViewIfNeeded();
  const checkFieldsPosition = await fixedBounds(fields);
  await fields.click();
  await checkFieldsPosition();
  await fields.click();
  await page.locator(".case-detail-page").evaluate((root) => {
    for (const [first, second] of [
      [".case-page-back", ".case-pager"],
      [".tc-detail-reference-open-latest", ".case-result-controls summary"],
      [".tc-detail-reference-history-card h3", ".case-show-history"]
    ]) {
      const a = root.querySelector(first);
      const b = root.querySelector(second);
      const left = a.getBoundingClientRect();
      const right = b.getBoundingClientRect();
      if (
        (left.right > right.left && left.bottom > right.top) ||
        a.scrollWidth > a.clientWidth + 1 ||
        b.scrollWidth > b.clientWidth + 1
      ) {
        throw new Error("Clipped or overlapping case controls at " + innerWidth + ": " + first);
      }
    }
  });
}
