import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { withLocalDesktop } from "./local-desktop-fixture.mjs";

const removable = "passing-attachment.log";
const protectedFile = "failing-attachment.log";
const body = "Confidential synthetic output";

async function seed({ post, project, secret, store }) {
  let launch;
  for (let i = 0; i < 4; i++) {
    launch = await post("projects/" + project.id + "/launches", { name: "Build " + i }, secret);
    const files = [];
    const result = (id, status, attachment) => {
      const data = {
        uuid: id + "-" + i,
        testCaseId: id,
        historyId: id,
        name: id,
        status,
        start: 1000,
        stop: i === 3 ? 3300 : 1200,
        attachments: attachment ? [{ source: attachment, name: "Log", type: "text/plain" }] : []
      };
      files.push({ path: id + "-result.json", content: JSON.stringify(data) });
      if (attachment) files.push({ path: attachment, content: body + " " + id });
    };
    result("Checkout", "passed", i === 3 ? removable : undefined);
    if (i === 3) result("KeepDiagnostics", "failed", protectedFile);
    const { job } = await post("launches/" + launch.id + "/results/json", { files }, secret);
    assert.equal(job.importedResults, i === 3 ? 2 : 1);
    assert.equal((await post("launches/" + launch.id + "/close", {}, secret)).status, "closed");
  }
  const clips = [...store.artifacts.values()].filter((item) => item.kind === "attachment");
  assert.equal(clips.length, 2);
  // Age just the generated attachments. Real time and project defaults stay unchanged.
  const old = "2001-01-01T00:00:00Z";
  for (const clip of clips) {
    clip.createdAt = old;
    clip.expiresAt = old;
    clip.retention = { ...clip.retention, cleanupEligibleAt: old, expiresAt: old };
  }
  store.flushPersistence();
  return { launch, clips };
}

async function checkJobs({ page, session, project, origin, secret }, launch) {
  await page.goto(origin + "/#operations");
  const jobs = page.locator(".operations-jobs tbody tr");
  await jobs.nth(3).waitFor();
  assert.equal(await jobs.count(), 4);
  await jobs.first().locator("td:last-child button").click();
  const dialog = page.locator(".operations-dialog");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.locator("footer button").first().click()
  ]);
  assert.equal(download.suggestedFilename(), "testhistory-job.json");
  const text = await readFile(await download.path(), "utf8");
  const report = JSON.parse(text);
  assert.equal(report.kind, "upload");
  assert.equal(report.state, "completed");
  for (const value of [
    session.token,
    secret,
    project.id,
    launch.id,
    removable,
    protectedFile,
    body
  ])
    assert.ok(!text.includes(value), "Unexpected private field in exported job");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.goto(origin + "/#analytics/stability");
  const signal = page.locator(".stability-table tr").filter({ hasText: "Checkout" });
  await signal.locator(".is-failed").waitFor();
  const href = await signal.locator("a.operations-result").getAttribute("href");
  assert.ok(
    href.includes(launch.id) && href.includes("Checkout-3"),
    "Missing link to the latest result"
  );
}

async function checkCleanup({ page, store, origin }, clips) {
  await page.goto(origin + "/#operations/server");
  const [request] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/operations/backups")),
    page.locator(".operations-backup .operations-primary").click()
  ]);
  assert.equal(request.status(), 202);
  await page.reload();
  await page.locator(".operations-backup h3").waitFor({ timeout: 20000 });
  await page.locator('.operations-tabs a[href="#operations/storage"]').click();
  const [preview] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/retention/preview")),
    page.locator(".operations-controls-storage button[type=submit]").click()
  ]);
  assert.equal(preview.status(), 200);
  const plan = await preview.json();
  assert.equal(plan.selected, 1);
  assert.equal(plan.items[0].excluded.diagnostic, 1);
  const review = page.locator(".operations-panel .operations-danger");
  await review.click();
  const modal = page.locator(".operations-dialog");
  await modal.locator("[data-dialog-initial-focus]").click();
  await modal.waitFor({ state: "detached" });
  for (const clip of clips) assert.ok(store.artifacts.has(clip.id));
  await review.click();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/retention/apply?background=true")),
    modal.locator("footer .operations-danger").click()
  ]);
  assert.equal(response.status(), 202);
  const id = (await response.json()).id;
  // The old page can still be polling. Its response body becomes unavailable on navigation.
  await page.reload({ waitUntil: "commit" });
  const result = await page.waitForResponse(
    async (r) =>
      r.url().endsWith("/retention/status") && r.ok() && (await r.json()).status === "finished",
    { timeout: 20000 }
  );
  await page.locator(".operations-notice[role=status]").waitFor({ timeout: 15000 });
  const current = await result.json();
  assert.equal(current.id, id);
  assert.equal(current.result.removed, 1);
  for (const clip of clips) {
    const kept = clip.path === protectedFile;
    assert.equal(store.artifacts.has(clip.id), kept);
    assert.equal(Boolean(await store.artifactObjects.headObject(clip.storageKey)), kept);
  }
}

async function verifyRestore({ scratch }, clips) {
  const { restoreEncryptedBackup } = await import("../apps/api/dist/operations/encryptedBackup.js");
  const { createFileBackedAppStore } = await import("../apps/api/dist/storeFilePersistence.js");
  const target = join(scratch, "restored");
  const root = process.env.TESTHISTORY_BACKUP_DIR;
  const backups = await readdir(root);
  assert.equal(backups.length, 1);
  await restoreEncryptedBackup(
    { path: join(root, backups[0]), keyFile: process.env.TESTHISTORY_BACKUP_KEY_FILE },
    target
  );
  const restored = createFileBackedAppStore(join(target, "store.json"));
  try {
    assert.equal(restored.launches.size, 4);
    for (const clip of clips) {
      assert.ok(restored.artifacts.has(clip.id));
      const object = await restored.artifactObjects.getObject(clip.storageKey);
      assert.equal(
        object.body.toString(),
        body + " " + (clip.path === protectedFile ? "KeepDiagnostics" : "Checkout")
      );
    }
  } finally {
    await restored.closePersistence();
  }
}

await withLocalDesktop(
  async (fixture) => {
    const { launch, clips } = await seed(fixture);
    await checkJobs(fixture, launch);
    await checkCleanup(fixture, clips);
    await verifyRestore(fixture, clips);
    console.log(
      "Verified the job export, stability link, background backup, cancel, confirmed cleanup and restored bytes."
    );
  },
  { backup: true }
);
