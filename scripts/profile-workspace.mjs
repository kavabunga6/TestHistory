// Follow one mounted workspace through repeated navigation. Browser measurements
// are diagnostic: compare samples on the same Chrome version and fixture.
import assert from "node:assert/strict";
import { resetUiGuardSession, withUiGuardPage } from "./ui-guard-session.mjs";
import { mockOperations } from "./ui-api-fixture-operations.mjs";

const argument = process.argv[2] ?? "--cycles=30";
const cycles = Number(argument.slice("--cycles=".length));
assert.ok(
  process.argv.length <= 3 && /^--cycles=[1-9]\d{0,2}$/.test(argument) && cycles <= 200,
  "Expected --cycles=1 through --cycles=200"
);
const steps = [
  ["#dashboard", ".dashboard-reference-screen"],
  ["#case", ".tc-detail-reference-row"],
  ["#case/PAY-1042/overview", ".case-detail-tabs"],
  ["#case/PAY-1042/attachments", ".tc-detail-reference-attachments article"],
  ["#runs", ".runs-list > li"],
  ["#launch", ".launches-reference-list-row"],
  ["#launch/L-1289/results", ".launches-reference-result-table > button"],
  ["#defects/PAY-337", ".defects-reference-screen"],
  ["#automation", ".automation-screen"],
  ["#analytics", ".analytics-reference-screen"],
  ["#analytics/stability", ".stability-table tbody tr"],
  ["#settings/access", ".project-settings__member-card"],
  ["#operations", ".operations-jobs tbody tr"],
  ["#operations/server", ".operations-backup"],
  ["#operations/storage", ".operations-controls-storage button:enabled"],
  ["#projects", ".projects-reference"]
];
const mib = (bytes) => Math.round((bytes * 100) / 1024 ** 2) / 100;

async function sample(page, client, cycle, origin) {
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => performance.timeOrigin), origin, "Workspace reloaded");
  await client.send("HeapProfiler.collectGarbage");
  await page.waitForTimeout(80);
  await client.send("HeapProfiler.collectGarbage");
  const dom = await client.send("Memory.getDOMCounters");
  const heap = await client.send("Runtime.getHeapUsage");
  console.log(
    JSON.stringify({
      cycle,
      transitions: cycle * steps.length,
      ...dom,
      elements: await page.locator("*").count(),
      heapMiB: mib(heap.usedSize),
      backingStorageMiB: mib(heap.backingStorageSize)
    })
  );
}

await withUiGuardPage("5297", async (page, url) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await resetUiGuardSession(page, true);
  await mockOperations(page);
  const errors = [];
  let operationReads = 0;
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 100)));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.includes("/operations/")) operationReads++;
  });
  const client = await page.context().newCDPSession(page);
  try {
    await page.goto(url + "/?screen=test-cases#projects", { waitUntil: "domcontentloaded" });
    await page.locator(".projects-reference").first().waitFor();
    const origin = await page.evaluate(() => performance.timeOrigin);
    await sample(page, client, 0, origin);
    for (let i = 1; i <= cycles; i++) {
      for (const [hash, selector] of steps) {
        await page.evaluate((h) => (location.hash = h), hash);
        await page.locator(selector).first().waitFor();
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        );
      }
      if (i === 1 || i % 5 === 0 || i === cycles) await sample(page, client, i, origin);
    }
    const completed = operationReads;
    assert.ok(completed >= 3 * cycles);
    // Wait out a complete jobs poll interval after leaving operations.
    await page.waitForTimeout(10500);
    assert.equal(operationReads, completed, "Background reads after leaving operations");
    assert.deepEqual(errors, []);
  } finally {
    await client.detach();
  }
});
