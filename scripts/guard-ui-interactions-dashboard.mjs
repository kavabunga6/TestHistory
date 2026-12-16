import assert from "node:assert/strict";
import { createUiFixtureSession } from "./ui-api-fixtures.mjs";
import { seedDashboardWidget } from "./ui-dashboard-screen-state.mjs";

export async function checkDashboardPreferences(page, baseUrl) {
  const fixture = createUiFixtureSession();
  const path = "/api/v1/projects/project-1/dashboard-preferences";
  const writes = [];
  const routeDashboard = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === path) {
      if (!request.headers().authorization?.startsWith("Bearer ")) {
        return route.fulfill({ status: 401, json: { message: "Session required" } });
      }
      if (request.method() === "PUT") writes.push(request.postDataJSON());
    }
    const json = fixture(url.pathname, request.method(), request.postData(), url.search);
    if (json === undefined) return route.fallback();
    return route.fulfill({ status: json.statusCode ?? 200, json });
  };
  await page.route("**/api/**", routeDashboard);
  const waitForSave = () =>
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === path && response.request().method() === "PUT"
    );
  try {
    await seedDashboardWidget(page);
    const settings = {
      "coverage-cases": {
        title: "Critical cases",
        thql: 'priority = "critical"',
        options: { sort: "automationCount", order: "desc" },
        columns: ["id", "section", "assignee"]
      }
    };
    await page.evaluate((settings) => {
      const key =
        "testhistory.dashboard.settings.v1:" + JSON.stringify(["project-1", "admin:project-1"]);
      localStorage.setItem(key, JSON.stringify(settings));
    }, settings);
    const [migration] = await Promise.all([
      waitForSave(),
      page.goto(baseUrl + "/?screen=dashboard-preferences#dashboard/widgets", {
        waitUntil: "domcontentloaded"
      })
    ]);
    assert.equal(migration.status(), 200);
    assert.equal(writes[0].revision, 0);
    assert.deepEqual(writes[0].settings, settings);
    assert.deepEqual(
      writes[0].widgets.map(({ id }) => id),
      ["guard-dashboard-widget"]
    );
    const remove = page.getByRole("button", { name: "Удалить виджет Успешность без карантина" });
    await remove.waitFor();

    // Reload with authentication only. The saved widget must come back from the server.
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "domcontentloaded" });
    await remove.click();
    const [deletion] = await Promise.all([
      waitForSave(),
      page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click()
    ]);
    assert.equal(deletion.status(), 200);
    assert.equal(writes[1].revision, 1);
    assert.deepEqual(writes[1].settings, settings);
    assert.deepEqual(writes[1].widgets, []);
    assert.equal(fixture(path).revision, 2);

    // Stale storage must not repopulate an explicitly empty layout.
    await seedDashboardWidget(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Виджетов пока нет" }).waitFor();
    assert.equal(writes.length, 2);
  } finally {
    await page.unroute("**/api/**", routeDashboard);
  }
}
