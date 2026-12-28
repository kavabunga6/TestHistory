import type { NormalizedTestResult } from "@testhistory/contracts";
import { createDefectMute, unmuteDefect } from "@testhistory/domain";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createLaunch, previewRetentionArtifact } from "../appTestHelpers.js";
import { cleanupLaunchArtifacts } from "../routes/launchDeletionCleanup.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createBackupKey } from "./backupArchive.js";
import { requestTimings } from "./metrics.js";
import { dataForRetention, planRetention } from "./retentionPlan.js";
import { defaultProjectArtifactRetentionSettings } from "../routes/projectSettings.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("keeps a bounded rolling percentile and cumulative totals over generated samples", () => {
  const metrics = requestTimings();
  for (let i = 1; i <= 2000; i++) {
    metrics.add(i, i % 3 ? 200 : 409);
    if (i === 1 || i % 61 === 0) {
      const size = Math.min(i, 256);
      expect(metrics.read()).toEqual({
        count: i,
        errors: Math.floor(i / 3),
        sampleSize: size,
        p95Ms: i - size + Math.ceil(size * 0.95)
      });
    }
  }
});

it("never selects busy, shared, failed, unlinked or unexpired files for any generated combination", () => {
  const store = createAppStore();
  const id = "launch",
    projectId = "p",
    path = "test.log";
  store.projects.set(projectId, {
    id: projectId,
    name: "P",
    key: "P",
    createdAt: "2026-01-01T00:00:00Z"
  });
  const file = previewRetentionArtifact({
    id: "one",
    launchId: id,
    projectId,
    observedAt: "2025-01-01T00:00:00Z",
    resultStatus: "passed",
    retentionClass: "passed-short",
    content: "test"
  });
  file.path = path;
  const secret = Buffer.alloc(32, 2);
  for (let mask = 0; mask < 4096; mask++) {
    const refs = [{ source: path, name: "trace" }];
    const record: NormalizedTestResult = {
      uuid: "r",
      testCaseId: "variant",
      name: "R",
      labels: {},
      parameters: [],
      raw: { uuid: "r", name: "R" },
      status: mask & 1 ? "failed" : "passed",
      steps: [
        { name: "s", status: mask & 2 ? "broken" : "passed", attachments: mask & 4 ? [] : refs }
      ],
      attachments: []
    };
    if (mask & 256) Object.assign(record.raw, { flaky: true });
    if (mask & 1024) record.raw.statusDetails = { muted: true };
    if (mask & 2048) record.steps[0]!.statusDetails = { muted: true };
    const attempts: NormalizedTestResult[] =
      mask & 16 ? [record, { ...record, uuid: "r2" }] : [record];
    if (mask & 512) attempts.unshift({ ...record, uuid: "r0", status: "broken", steps: [] });
    store.launches.set(id, {
      id,
      name: "Test",
      projectId,
      status: mask & 8 ? "open" : "closed",
      createdAt: file.createdAt,
      results: attempts
    });
    store.artifacts.clear();
    store.artifacts.set(file.id, file);
    if (mask & 32)
      store.artifacts.set("foreign", {
        ...file,
        id: "foreign",
        projectId: "unrelated",
        launchId: "different"
      });
    const input = {
      ...dataForRetention(store),
      jobs: mask & 64 ? [{ launchId: id, status: "queued" }] : []
    };
    const plan = planRetention(
      input,
      { projectId },
      mask & 128 ? "2026-05-08T23:59:59Z" : "2026-05-09T00:00:00Z",
      "admin",
      secret
    );
    expect(plan.selected.length).toBe(mask === 0 ? 1 : 0);
    const group = plan.preview.items[0]!;
    expect(group.eligible + Object.values(group.excluded).reduce((a, b) => a + b, 0)).toBe(
      group.files
    );
    expect(JSON.stringify(plan.preview)).not.toContain(path);
    if (mask === 0) {
      const project = store.projects.get(projectId)!;
      const policy = defaultProjectArtifactRetentionSettings(project.createdAt);
      for (const days of [14, 30, 365, 730, 3650]) {
        project.artifactRetention = { ...policy, attachmentRetentionDays: days };
        const now = "2026-05-09T00:00:00Z";
        const updated = planRetention(dataForRetention(store), { projectId }, now, "admin", secret);
        const oldEnough =
          Date.parse(now) - Date.parse(file.createdAt) >=
          (days + policy.cleanupGraceDays) * 86400000;
        expect(updated.selected.length).toBe(oldEnough ? 1 : 0);
      }
      const rule = policy.retentionPolicies!.find((item) => item.id === "logs-json")!;
      for (const days of [0, 7, 30, 3650]) {
        const longer = { ...rule, passedDays: days };
        for (const rules of [
          [rule, longer],
          [longer, rule]
        ]) {
          project.artifactRetention = { ...policy, cleanupGraceDays: 0, retentionPolicies: rules };
          const cutoff = Math.max(
            Date.parse(file.expiresAt),
            Date.parse(file.retention.cleanupEligibleAt),
            Date.parse(file.createdAt) + Math.max(rule.passedDays, days) * 86400000
          );
          for (const delta of [-1, 0, 1]) {
            const at = new Date(cutoff + delta).toISOString();
            expect(
              planRetention(dataForRetention(store), {}, at, "admin", secret).selected
            ).toHaveLength(delta < 0 ? 0 : 1);
          }
        }
      }
      delete project.artifactRetention;
    }
  }
});

async function operationsFixture() {
  const root = await mkdtemp(join(tmpdir(), "th-ops-"));
  await createBackupKey(join(root, "key"));
  await mkdir(join(root, "volume"));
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

it("previews cron for administrators without writing anything, then saves the same next run", async () => {
  const { app, root, admin, user, get, post } = await operationsFixture();
  const status = async () => (await get(admin)).json().backup;
  const before = await status();
  const timing = { kind: "cron", expression: "15 9 29 FEB *", timeZone: "Asia/Kathmandu" };
  const route = "backups/cron/preview";
  const set = (input: object) =>
    app.inject({
      method: "PUT",
      url: "/api/v1/operations/backups/schedule",
      headers: { authorization: "Bearer " + admin },
      payload: { ...before.schedule, retentionDays: 30, timing: input }
    });
  expect((await post(route, timing, user)).statusCode).toBe(403);
  expect((await post(route, { ...timing, expression: "*".repeat(4096) })).statusCode).toBe(413);
  const preview = await post(route, timing);
  expect(preview.statusCode).toBe(200);
  expect(preview.headers["cache-control"]).toContain("no-store");
  const { runs, calculatedAt } = preview.json();
  expect(Date.parse(calculatedAt)).toBeLessThan(Date.parse(runs[0]));
  expect(runs).toHaveLength(3);
  for (const date of runs) expect(date).toMatch(/-02-29T03:30:00\.000Z$/);
  for (const [expression, issue] of [
    ["0 1 31 FEB *", "date"],
    ["*/0 * * * *", "minute"],
    ["0 3 * * * run", "syntax"]
  ]) {
    const invalid = { ...timing, expression };
    expect((await post(route, invalid)).json()).toEqual({ issue });
    expect((await set(invalid)).statusCode).toBe(400);
  }
  expect((await post(route, { ...timing, command: "unexpected" })).json()).toEqual({
    issue: "syntax"
  });
  expect((await post(route, { ...timing, timeZone: "Nowhere/Here" })).json()).toEqual({
    issue: "timeZone"
  });
  expect(await status()).toEqual(before);
  expect(await readdir(join(root, "volume"))).toEqual([]);
  const saved = await set(timing);
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toMatchObject({ nextAt: runs[0], schedule: { timing, retentionDays: 30 } });
  expect(await status()).toMatchObject({ nextAt: runs[0], schedule: { timing } });
});

it("limits scheduling and isolated restore checks to admin sessions and reports damaged archives without touching live data", async () => {
  const { app, root, store, admin, user, get, post, artifact } = await operationsFixture();
  const url = "/api/v1/operations/backups/schedule";
  const set = (payload: object, token = admin) =>
    app.inject({ method: "PUT", url, payload, headers: { authorization: "Bearer " + token } });
  const status = async () => (await get(admin)).json().backup;
  const initial = (await status()).schedule;
  const timing = { kind: "interval", minutes: 60 };
  const policy = { ...initial, timing, retentionDays: 30 };
  expect((await set(policy, user)).statusCode).toBe(403);
  expect((await post("backups/verify", {}, user)).statusCode).toBe(403);
  for (const method of ["PUT", "POST"] as const) {
    const forged = await app.inject({
      method,
      url: method === "PUT" ? url : "/api/v1/operations/backups/verify",
      headers: { "x-testhistory-actor-id": "admin", "x-testhistory-project-scope": "*" },
      payload: method === "PUT" ? policy : {}
    });
    expect(forged.statusCode).toBe(403);
  }
  for (const invalid of [
    { ...policy, retentionDays: "30" },
    { ...policy, path: root },
    { ...policy, timing: { ...timing, minutes: 0 } }
  ]) {
    const rejected = await set(invalid);
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toEqual({ error: "invalid_schedule", redacted: true });
  }
  expect((await status()).schedule).toEqual(initial);
  expect((await post("backups/verify", { path: root })).statusCode).toBe(400);
  const missing = await post("backups/verify");
  expect(missing.statusCode).toBe(409);
  expect(missing.json().error).toBe("backup_missing");
  const saved = await set(policy);
  expect(saved.statusCode).toBe(200);
  expect(saved.headers["cache-control"]).toContain("no-store");
  expect(saved.json()).toMatchObject({
    schedule: { timing, retentionDays: 30 },
    nextAt: expect.any(String)
  });
  expect(saved.json().schedule.revision).not.toBe(initial.revision);
  const stale = await set(policy);
  expect(stale.statusCode).toBe(409);
  expect(stale.json().error).toBe("schedule_changed");
  expect((await post("backups")).statusCode).toBe(202);
  await vi.waitFor(async () => expect((await status()).status).toBe("idle"), { timeout: 8000 });
  const initialBackup = (await status()).last;
  const volume = join(root, "volume");
  const folder = (await readdir(volume)).find((name) => name.startsWith("th-"))!;
  const snapshot = join(volume, folder, "snapshot.thb");
  const bytes = await readFile(snapshot);
  const meta = await store.artifactObjects.headObject(artifact.storageKey);
  const liveLaunch = await createLaunch(app);
  for (const corrupt of [false, true, false]) {
    await writeFile(snapshot, corrupt ? bytes.subarray(0, bytes.length - 1) : bytes);
    const accepted = await post("backups/verify");
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toMatchObject({ operation: "drill", status: "verify" });
    await vi.waitFor(
      async () => expect((await status()).status).toBe(corrupt ? "failed" : "idle"),
      { timeout: 8000 }
    );
    const result = await status();
    expect(result.drill).toMatchObject({
      status: corrupt ? "failed" : "passed",
      checkedAt: expect.any(String),
      durationMs: expect.any(Number)
    });
    expect(result.error).toBe(corrupt ? "verification" : undefined);
    expect(result.nextAt).toBe(saved.json().nextAt);
    expect(result.last).toEqual(initialBackup);
    for (const secret of [root, folder, "private test data", artifact.storageKey])
      expect(JSON.stringify(result)).not.toContain(secret);
    expect(store.launches.has(liveLaunch.id)).toBe(true);
    expect(await store.artifactObjects.headObject(artifact.storageKey)).toEqual(meta);
  }
}, 30000);

it.each([true, false])(
  "returns a background receipt, checks elapsed time at acceptance and revalidates access (%s)",
  async (revoke) => {
    const { app, admin, user, get, post, artifact, store } = await operationsFixture();
    const status = (token: string) =>
      app.inject({
        url: "/api/v1/operations/retention/status",
        headers: { authorization: "Bearer " + token }
      });
    expect((await status(user)).statusCode).toBe(403);
    expect((await status(admin)).json()).toEqual({ status: "idle" });
    expect((await post("backups")).statusCode).toBe(202);
    await vi.waitFor(async () => expect((await get(admin)).json().backup.status).toBe("idle"), {
      timeout: 8000
    });
    const { asOf, confirmation } = (await post("retention/preview")).json();
    const apply = () =>
      post("retention/apply?background=true", { asOf, confirmation, confirmed: true });
    const now = Date.parse(asOf);
    const clock = vi.spyOn(Date, "now");
    for (const elapsed of [-1, 15 * 60 * 1000 + 1, 16 * 60 * 1000]) {
      clock.mockReturnValue(now + elapsed);
      expect((await apply()).statusCode).toBe(409);
      expect((await status(admin)).json()).toEqual({ status: "idle" });
      expect(store.artifacts.has(artifact.id)).toBe(true);
    }
    clock.mockReturnValue(now + (revoke ? 0 : 15 * 60 * 1000));
    const response = await apply();
    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({ status: "running", selected: 1 });
    clock.mockReturnValue(now + 16 * 60 * 1000);
    const session = [...store.userSessions.values()].find(
      (s) => store.users.get(s.userId)?.role === "admin"
    )!;
    if (revoke) session.expiresAt = "2000-01-01T00:00:00Z";
    if (revoke) {
      const second = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: { email: "admin", password: "admin" }
      });
      const token = second.json().session.token;
      await vi.waitFor(
        async () =>
          expect((await status(token)).json()).toMatchObject({
            status: "finished",
            result: { ok: false, error: "permission_denied" }
          }),
        { timeout: 8000 }
      );
    } else {
      await vi.waitFor(
        async () =>
          expect((await status(admin)).json()).toMatchObject({
            status: "finished",
            id: response.json().id,
            result: { ok: true, removed: 1 }
          }),
        { timeout: 8000 }
      );
    }
    expect(store.artifacts.has(artifact.id)).toBe(revoke);
  },
  30000
);

it("requires a real admin session and revalidates the backup, reviewed list and protected fields before durable cleanup", async () => {
  const { app, admin, user, get, post, artifact, store, root } = await operationsFixture();
  const url = "/api/v1/operations/metrics";
  expect(
    (
      await app.inject({
        url,
        headers: { "x-testhistory-actor-id": "admin", "x-testhistory-project-scope": "*" }
      })
    ).statusCode
  ).toBe(403);
  expect((await get(user)).statusCode).toBe(403);
  expect((await post("backups", {}, user)).statusCode).toBe(403);
  expect((await post("retention/preview", {}, user)).statusCode).toBe(403);
  const metrics = await get(admin);
  expect(metrics.statusCode).toBe(200);
  expect(metrics.json().persistence.multipartCleanup).toEqual({ retried: 0, unconfirmed: 0 });
  expect(metrics.json().timings.receive.count).toBe(1);
  for (const secret of [root, admin, user, artifact.path, "private test data", "secret-store.json"])
    expect(metrics.body).not.toContain(secret);
  const selection = { projectId: artifact.projectId, kind: "text" };
  for (const minimumDays of [-1, 0, 1, 3649, 3650, 3651, 0.5]) {
    const preview = await post("retention/preview", { ...selection, minimumDays });
    const valid = Number.isInteger(minimumDays) && minimumDays >= 0 && minimumDays <= 3650;
    expect(preview.statusCode).toBe(valid ? 200 : 400);
    expect(store.artifacts.has(artifact.id)).toBe(true);
  }
  const preview = await post("retention/preview", selection);
  expect(preview.json()).toMatchObject({ selected: 1, selectedBytes: artifact.storedBytes });
  expect(preview.body).not.toContain(artifact.path);
  const confirmation = {
    ...selection,
    asOf: preview.json().asOf,
    confirmation: preview.json().confirmation,
    confirmed: true
  };
  const apply = (data: object = confirmation) => post("retention/apply", data);
  expect((await apply({ ...confirmation, confirmed: false })).statusCode).toBe(400);
  expect((await apply()).json().error).toBe("backup_required");
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/api/v1/artifacts/retention/execute",
        headers: { authorization: "Bearer " + admin },
        payload: { dryRun: false }
      })
    ).statusCode
  ).toBe(409);
  expect((await post("backups")).statusCode).toBe(202);
  await vi.waitFor(async () => expect((await get(admin)).json().backup.status).toBe("idle"), {
    timeout: 8000
  });
  expect((await apply({ ...confirmation, kind: "image" })).statusCode).toBe(409);
  const launch = store.launches.get(artifact.launchId)!;
  const test = launch.results[0]!;
  const mute = createDefectMute({
    id: "test-mute",
    projectId: launch.projectId,
    reason: "intermittent failure",
    scope: { testCaseIds: [test.testCaseId ?? test.fullName ?? test.historyId ?? test.name] },
    origin: { type: "actor", actorId: "test" },
    occurredAt: "2026-02-01T10:00:00Z"
  });
  store.defectMuteAuditEvents.push(...mute.auditEvents);
  expect((await post("retention/preview", selection)).json()).toMatchObject({
    selected: 0,
    items: [{ excluded: { diagnostic: 1 } }]
  });
  expect((await apply()).json().error).toBe("plan_changed");
  expect(store.artifacts.has(artifact.id)).toBe(true);
  store.defectMuteAuditEvents.push(
    ...unmuteDefect({
      record: mute,
      reason: "verified",
      origin: { type: "actor", actorId: "test" },
      occurredAt: "2026-02-02T10:00:00Z"
    }).auditEvents.slice(mute.auditEvents.length)
  );
  expect((await post("retention/preview", selection)).json().selected).toBe(1);
  launch.results[0]!.status = "failed";
  expect((await apply()).json().error).toBe("plan_changed");
  launch.results[0]!.status = "passed";
  vi.spyOn(store, "flushPersistence").mockImplementationOnce(() => {
    throw new Error("storage");
  });
  expect((await apply()).statusCode).toBe(503);
  expect(store.artifacts.has(artifact.id)).toBe(true);
  expect(await store.artifactObjects.headObject(artifact.storageKey)).toBeDefined();
  const deletion = vi
    .spyOn(store.artifactObjects, "deleteObjects")
    .mockRejectedValueOnce(new Error("storage"));
  const response = await apply();
  expect(response.json()).toMatchObject({ removed: 1, pending: true });
  expect(store.artifacts.has(artifact.id)).toBe(false);
  expect(store.pendingLaunchArtifactCleanup.size).toBe(1);
  expect((await apply()).statusCode).toBe(409);
  expect(await cleanupLaunchArtifacts(store, response.json().id)).toBe(true);
  expect(deletion).toHaveBeenCalledTimes(2);
  expect(await store.artifactObjects.headObject(artifact.storageKey)).toBeUndefined();
  expect(store.pendingLaunchArtifactCleanup.size).toBe(0);
  expect(store.launches.get(artifact.launchId)?.results).toHaveLength(1);
}, 30000);
