import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createLaunch } from "../appTestHelpers.js";
import { createBackupKey } from "../operations/backupArchive.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";

export async function operationsFixture() {
  const root = await mkdtemp(join(tmpdir(), "th-ops-"));
  await createBackupKey(join(root, "key"));
  await mkdir(join(root, "volume"));
  vi.stubEnv("TESTHISTORY_BACKUP_INTERVAL_MINUTES", "0");
  vi.stubEnv("TESTHISTORY_BACKUP_DIR", join(root, "volume"));
  vi.stubEnv("TESTHISTORY_BACKUP_KEY_FILE", join(root, "key"));
  const file = join(root, "secret-store.json");
  const store = createFileBackedAppStore(file);
  const app = await createApiApp(store);
  onTestFinished(async () => {
    await app.close();
    await rm(root, { force: true, recursive: true });
  });
  const login = async (email: string) =>
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email, password: email }
      })
    ).json().session.token;
  const admin = await login("admin"),
    user = await login("user");
  const get = (token: string) =>
    app.inject({
      url: "/api/v1/operations/metrics",
      headers: { authorization: "Bearer " + token }
    });
  const post = (path: string, payload: object = {}, token: string = admin) =>
    app.inject({
      method: "POST",
      url: "/api/v1/operations/" + path,
      payload,
      headers: { authorization: "Bearer " + token }
    });
  const launch = await createLaunch(app);
  const report = {
    uuid: "example",
    name: "example",
    status: "passed",
    attachments: [{ source: "abc-attachment.log", name: "text", type: "text/plain" }]
  };
  const accepted = await app.inject({
    method: "POST",
    url: "/api/v1/launches/" + launch.id + "/results/json",
    payload: {
      files: [
        { path: "example-result.json", content: JSON.stringify(report) },
        { path: "abc-attachment.log", content: "private test data" }
      ]
    }
  });
  expect(accepted.statusCode).toBe(200);
  expect(
    (await app.inject({ method: "POST", url: "/api/v1/launches/" + launch.id + "/close" }))
      .statusCode
  ).toBe(200);
  const artifact = [...store.artifacts.values()].find((a) => a.kind === "attachment")!;
  const old = "2001-01-01T00:00:00Z";
  artifact.createdAt = old;
  artifact.expiresAt = old;
  artifact.retention = { ...artifact.retention, cleanupEligibleAt: old, expiresAt: old };
  return { app, admin, user, get, post, artifact, store, root, file };
}
