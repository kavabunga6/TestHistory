// Desktop checks against a real temporary API. Only the built web assets
// are served by Playwright. No account or URL is read from the host.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { launchChromiumWithFallback } from "./playwright-browser.mjs";
for (const key of Object.keys(process.env)) {
  if (/^(TESTHISTORY_|UPLOAD_|ARTIFACT_|DATABASE_URL$|AWS_|S3_|PG[A-Z])/i.test(key))
    delete process.env[key];
}
process.env.NODE_ENV = "test";
const { createApiApp } = await import("../apps/api/dist/app.js");
const { createFileBackedAppStore } = await import("../apps/api/dist/storeFilePersistence.js");

async function setup(app) {
  const post = async (path, payload, token) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/" + path,
      payload,
      ...(token ? { headers: { authorization: "Bearer " + token } } : {})
    });
    assert.ok(
      response.statusCode >= 200 && response.statusCode < 207,
      path + " HTTP " + response.statusCode
    );
    return response.json();
  };
  const { session, user } = await post("auth/login", { email: "admin", password: "admin" });
  const project = await post("projects", { key: "SMOKE", name: "Desktop" }, session.token);
  const { secret } = await post(
    "projects/" + project.id + "/settings/access/tokens",
    {
      name: "Desktop smoke tests",
      ownerSubject: "ci",
      scopes: [
        "launches:write",
        "uploads:write",
        "uploads:read",
        "launches:read",
        "results:read",
        "artifacts:read"
      ]
    },
    session.token
  );
  return { post, project, secret, session, user };
}

export async function withLocalDesktop(task, { backup = false } = {}) {
  const scratch = await mkdtemp(join(tmpdir(), "th-desktop-"));
  let browser, app, store;
  try {
    if (backup) {
      const { createBackupKey } = await import("../apps/api/dist/operations/backupArchive.js");
      process.env.TESTHISTORY_BACKUP_DIR = join(scratch, "backups");
      process.env.TESTHISTORY_BACKUP_KEY_FILE = join(scratch, "backup.key");
      await mkdir(process.env.TESTHISTORY_BACKUP_DIR, { mode: 0o700 });
      await createBackupKey(process.env.TESTHISTORY_BACKUP_KEY_FILE);
    }
    store = createFileBackedAppStore(join(scratch, "store.json"));
    app = await createApiApp(store);
    app.log.level = "silent";
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    browser = await launchChromiumWithFallback();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(10000);
    const fixture = await setup(app);
    const { session, user } = fixture;
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message.slice(0, 100)));
    const dist = resolve("apps/web/dist");
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/")
        return route.fulfill({ path: join(dist, "index.html"), contentType: "text/html" });
      if (/^\/assets\/[A-Za-z0-9._-]+$/.test(url.pathname))
        return route.fulfill({ path: join(dist, url.pathname) });
      return route.abort();
    });
    await page.addInitScript(
      ({ token, email, role }) => {
        localStorage.setItem("testhistory.sessionToken", token);
        localStorage.setItem("testhistory.actorId", email);
        localStorage.setItem("testhistory.userRole", role);
      },
      { token: session.token, email: user.email, role: user.role }
    );
    await task({ ...fixture, page, app, store, scratch, origin });
    assert.deepEqual(errors, []);
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        if (app) await app.close();
        else await store?.closePersistence?.();
      } finally {
        if (backup) {
          delete process.env.TESTHISTORY_BACKUP_DIR;
          delete process.env.TESTHISTORY_BACKUP_KEY_FILE;
        }
        await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  }
}
