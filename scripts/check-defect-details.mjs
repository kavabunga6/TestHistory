import assert from "node:assert/strict";
import { defect } from "./ui-api-fixture-data.mjs";

export async function checkDefectDetails(page, baseUrl) {
  const frames = Array.from(
    { length: 12 },
    (_, i) => `at payment.${"Checkout.".repeat(15)}step${i}(Checkout.kt:12)`
  );
  const reason = [defect.title, "TimeoutException", ...frames].join("\n");
  const item = { ...defect, status: "closed", signature: { ...defect.signature, reason } };
  await page.route("**/api/v1/defects?*", (route) =>
    route.fulfill({
      json: {
        items: [item],
        kind: "defect-list",
        page: { offset: 0, limit: 25, returned: 1, total: 1, hasMore: false }
      }
    })
  );
  await page.goto(`${baseUrl}/#defects/${defect.id}`);
  const detail = page.locator(".defects-reference-detail-panel");
  await detail.getByRole("heading", { name: defect.title, exact: true }).waitFor();
  const toggle = detail.getByRole("button", { name: "Показать весь стек (12)" });
  await toggle.waitFor();
  assert.equal(await detail.getByText(defect.title, { exact: true }).count(), 1);
  assert.equal(await detail.locator(".defect-trace code").count(), 4);
  await toggle.focus();
  await page.keyboard.press("Enter");
  await detail.getByRole("button", { name: "Свернуть стек" }).waitFor();
  assert.equal(await detail.locator(".defect-trace code").count(), frames.length);
  assert.deepEqual(await detail.locator(".defect-trace code").allTextContents(), frames);
  assert.equal(
    await detail.locator(".defect-frame-source").first().textContent(),
    "(Checkout.kt:12)"
  );
  assert.ok(
    await detail
      .locator(".defect-trace pre")
      .evaluate((block) => block.scrollWidth <= block.clientWidth + 1)
  );
  await page.keyboard.press("Enter");
  await toggle.waitFor();
  assert.equal(await detail.locator(".defect-trace code").count(), 4);

  const splitter = page.getByRole("separator", { name: "Изменить ширину списка дефектов" });
  await page.setViewportSize({ width: 1024, height: 900 });
  await splitter.focus();
  for (let i = 0; i < 14; i++) await page.keyboard.press("ArrowRight");
  const max = Number(await splitter.getAttribute("aria-valuemax"));
  const list = page.locator(".defects-reference-list-panel");
  assert.equal((await list.boundingBox()).width, max);
  await page.keyboard.press("ArrowLeft");
  assert.equal((await list.boundingBox()).width, max - 24);

  for (const width of [1920, 1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    if (width > 980) {
      const { inset, iconOffset } = await list.evaluate((panel) => {
        const left = (selector) => panel.querySelector(selector).getBoundingClientRect().left;
        return {
          inset: left(".defects-reference-row.selected") - panel.getBoundingClientRect().left,
          iconOffset:
            left(".defects-reference-row.selected .defects-reference-list-status") -
            left(".thql-search")
        };
      });
      assert.ok(
        inset >= 8 && Math.abs(iconOffset) <= 1,
        `Defect row alignment at ${width}: ${inset}, ${iconOffset}`
      );
    }
    const layout = await detail.evaluate(async (panel) => {
      await document.fonts.ready;
      const rect = (selector) => panel.querySelector(selector).getBoundingClientRect();
      const results = rect(".defect-evidence");
      const links = rect(".defect-links");
      const open = rect(".defects-reference-detail-actions a");
      const remove = rect(".defects-reference-detail-actions button");
      return {
        aligned:
          Math.abs(open.height - remove.height) <= 1 &&
          (Math.abs(open.top - remove.top) <= 1 ||
            (Math.abs(open.left - remove.left) <= 1 && Math.abs(open.right - remove.right) <= 1)),
        overflow: Math.max(
          panel.scrollWidth - panel.clientWidth,
          document.documentElement.scrollWidth - innerWidth
        ),
        rail: links.left >= results.right && Math.abs(links.top - results.top) <= 1
      };
    });
    assert.ok(
      layout.aligned && layout.overflow <= 1,
      `Defect layout at ${width}: ${JSON.stringify(layout)}`
    );
    if (width === 1920 || width === 390) assert.equal(layout.rail, width === 1920);
  }
  await detail.getByRole("button", { name: "К списку дефектов" }).click();
  await page.locator(".defects-reference-list-panel").waitFor();
}
