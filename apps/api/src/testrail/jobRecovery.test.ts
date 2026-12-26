import type { TestRailConnection } from "@testhistory/contracts";
import type { RailJobRecord } from "@testhistory/domain";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createAppStore } from "../store.js";
import { decryptIntegrationSecret } from "../integrationSecrets.js";
import { BackgroundJobs } from "./backgroundJobs.js";
import { canRecover } from "./jobAuthorization.js";
import { connectionFor, saveConnection, openConnection } from "./jobConnection.js";

const keyName = "TESTHISTORY_INTEGRATION_MASTER_KEY";
const master = "synthetic-job-recovery-master-12345";
const connection: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://restore.testrail.io",
  email: "operator@example.test",
  apiKey: "synthetic-private-key-recovery-1"
};
const now = () => new Date().toISOString();
const logger = { error: vi.fn(), warn: vi.fn() };
const servers: BackgroundJobs[] = [];
function testStore() {
  const store = createAppStore();
  for (let n = 0; n < 32; n++) {
    const id = "demo-" + n;
    store.projects.set(id, { id, key: id, name: id, createdAt: now() });
  }
  store.users.set("alex", {
    ...store.users.get("default-admin")!,
    id: "alex",
    status: "active",
    role: "admin"
  });
  return store;
}
function server(store: ReturnType<typeof createAppStore>) {
  const jobs = new BackgroundJobs(store, new Set(), logger);
  servers.push(jobs);
  return jobs;
}
function interrupted(n: number, leaseUntil = now()): RailJobRecord {
  const projectId = "demo-" + n;
  const { sourceId } = connectionFor(projectId, connection, 3);
  const record: RailJobRecord = {
    sourceId,
    actorId: "alex",
    grant: { kind: "session" },
    version: 1,
    leaseUntil,
    position: { stage: "cases", offset: 0 },
    job: {
      id: "job-" + n,
      projectId,
      sourceProjectId: 3,
      deployment: "cloud",
      mode: "preview",
      stage: "cases",
      stages: ["cases"],
      status: "running",
      batches: 0,
      log: [],
      omitted: 0,
      reports: {},
      createdAt: now(),
      updatedAt: now()
    }
  };
  saveConnection(record, connection, true);
  return record;
}
const source = vi.fn(async (url: string, init: RequestInit) => {
  expect(init.method).toBe("GET");
  expect((init.headers as Record<string, string>).authorization).toBe(
    "Basic " + Buffer.from(connection.email + ":" + connection.apiKey).toString("base64")
  );
  const path = url.split("?/api/v2/")[1];
  if (path === "get_project/3") return Response.json({ id: 3, suite_mode: 1, name: "Source" });
  if (path === "get_cases/3" || path === "get_sections/3") return Response.json([]);
  throw Error("Unexpected request");
});
beforeEach(() => {
  vi.stubEnv(keyName, master);
  vi.stubGlobal("fetch", source);
});
afterEach(async () => {
  for (const instance of servers.splice(0)) await instance.close();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("rechecks current project membership and trusted headers for every recovery", async () => {
  const store = testStore();
  const record = interrupted(3);
  const project = store.projects.get(record.job.projectId)!;
  const user = store.users.get(record.actorId)!;
  user.role = "user";
  user.email = "alex@example.test";
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TESTHISTORY_TRUSTED_HEADER_AUTH", "true");
  const trusted = { ...record, grant: { kind: "trusted" as const } };
  expect(await canRecover(store, { ...trusted, actorId: "project-owner" })).toBe(true);
  project.accessSettings = {
    schemaVersion: 1,
    visibility: "private",
    memberships: [],
    apiTokens: [],
    visibilityPolicies: [],
    integrationProviders: [],
    customFieldMappings: [],
    updatedAt: project.createdAt
  };
  expect(await canRecover(store, { ...trusted, actorId: "project-owner" })).toBe(false);
  for (const role of ["owner", "maintainer", "editor", "viewer", "ci"] as const) {
    for (const status of ["active", "disabled", "invited"] as const) {
      for (const subject of [user.id, user.email.toUpperCase(), "other"]) {
        project.accessSettings.memberships = [
          {
            id: "member",
            displayName: "Alex",
            source: "manual",
            subject,
            status,
            role,
            createdAt: project.createdAt,
            updatedAt: project.createdAt
          }
        ];
        const allowed = status === "active" && (role === "owner" || role === "maintainer");
        expect(await canRecover(store, record)).toBe(allowed && subject !== "other");
        vi.stubEnv("TESTHISTORY_TRUSTED_HEADER_AUTH", "true");
        expect(await canRecover(store, trusted)).toBe(allowed && subject === user.id);
        vi.stubEnv("TESTHISTORY_TRUSTED_HEADER_AUTH", "false");
        expect(await canRecover(store, trusted)).toBe(false);
      }
    }
  }
});

it("binds encrypted credentials to each generated job and keeps the normal webhook envelope separate", () => {
  const envelopes = new Set<string>();
  for (let n = 0; n < 64; n++) {
    const record = interrupted(n);
    const input = { ...connection, apiKey: connection.apiKey + "ы".repeat(n === 63 ? 2000 : n) };
    saveConnection(record, input, true);
    const value = record.encryptedConnection!;
    expect(envelopes.has(value)).toBe(false);
    envelopes.add(value);
    expect(openConnection(record)).toEqual(input);
    expect(decryptIntegrationSecret(value)).toBeUndefined();
    for (const text of [input.apiKey, input.email, input.baseUrl, master])
      expect(JSON.stringify(record)).not.toContain(text);
    const modified = structuredClone(record);
    switch (n % 8) {
      case 0:
        modified.job.projectId += "other";
        break;
      case 1:
        modified.sourceId += "other";
        break;
      case 2:
        modified.actorId += "other";
        break;
      case 3:
        modified.job.id += "other";
        break;
      case 4:
        modified.job.deployment = "server";
        break;
      case 5:
        modified.job.sourceProjectId++;
        break;
      case 6:
        modified.job.mode = "apply";
        break;
      case 7:
        modified.job.stages.push("extras");
        break;
    }
    expect(openConnection(modified)).toBeUndefined();
    expect(openConnection({ ...record, encryptedConnection: value.slice(0, -1) })).toBeUndefined();
    saveConnection(record, input, true);
    expect(record.encryptedConnection).not.toBe(value);
  }
});

it("uses the last confirmed cursor only once when two live replicas resume the same expired lease", async () => {
  const store = testStore();
  const repo = store.repositories.railMigration;
  const record = interrupted(1);
  await repo.saveJob(record, null);
  await Promise.all([server(store).startRecovery(), server(store).startRecovery()]);
  await vi.waitFor(async () =>
    expect((await repo.findJob("demo-1", "job-1"))?.job.status).toBe("completed")
  );
  const done = (await repo.findJob("demo-1", "job-1"))!;
  expect(done.version).toBe(3);
  expect(done.encryptedConnection).toBeUndefined();
  expect(done.job.log).toEqual([{ stage: "cases", batch: 1, reason: "recovered", kind: "event" }]);
  expect(source.mock.calls.filter(([url]) => url.endsWith("get_project/3"))).toHaveLength(1);
  expect(logger.error).not.toHaveBeenCalled();
});

it("reclaims a crashed worker only after expiry, skips requested pauses and drains a backlog without UI polling", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  const store = testStore();
  const repo = store.repositories.railMigration;
  const expiry = new Date(Date.now() + 20000).toISOString();
  for (let n = 0; n < 10; n++) {
    const record = interrupted(n, expiry);
    if (n === 0) record.job.pauseRequested = true;
    await repo.saveJob(record, null);
  }
  const instance = server(store);
  await instance.startRecovery();
  await vi.advanceTimersByTimeAsync(19999);
  expect(source).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  const count = () =>
    [...store.railJobs.values()].filter((r) => r.job.status === "completed").length;
  for (const expected of [4, 8, 9]) {
    await vi.waitFor(() => expect(count()).toBe(expected));
    if (expected < 9) await vi.advanceTimersByTimeAsync(10000);
  }
  const paused = (await repo.findJob("demo-0", "job-0"))!;
  expect(paused.job).toMatchObject({ status: "paused", reason: "paused" });
  expect(instance.view(paused, "alex").needsConnection).toBe(false);
  expect(instance.view(paused, "other").needsConnection).toBe(true);
  await expect(instance.resume("demo-0", "job-0", "other")).rejects.toMatchObject({
    reason: "connection_required"
  });
  expect(source.mock.calls.filter(([url]) => url.endsWith("get_project/3"))).toHaveLength(9);
  await instance.close();
  await repo.saveJob(interrupted(20), null);
  await vi.advanceTimersByTimeAsync(30000);
  expect((await repo.findJob("demo-20", "job-20"))?.version).toBe(1);
});

it.each(["rotated", "missing", "swapped", "modified", "legacy"] as const)(
  "pauses safely with a %s credential and never sends unverified data",
  async (how) => {
    const store = testStore();
    const repo = store.repositories.railMigration;
    const record = interrupted(10);
    if (how === "legacy") delete record.encryptedConnection;
    if (how === "swapped") record.encryptedConnection = interrupted(11).encryptedConnection!;
    if (how === "modified") {
      const raw = record.encryptedConnection!;
      const start = raw.lastIndexOf(".") + 1;
      record.encryptedConnection =
        raw.slice(0, start) + (raw[start] === "A" ? "B" : "A") + raw.slice(start + 1);
    }
    await repo.saveJob(record, null);
    if (how === "rotated") vi.stubEnv(keyName, master + "-rotated");
    if (how === "missing") vi.stubEnv(keyName, undefined);
    const instance = server(store);
    await instance.startRecovery();
    const saved = (await repo.findJob("demo-10", "job-10"))!;
    const view = instance.view(saved, "alex");
    expect(view).toMatchObject({
      status: "paused",
      needsConnection: true,
      batches: 0,
      reason: how === "legacy" ? "interrupted" : "connection_unavailable"
    });
    expect(JSON.stringify(view)).not.toContain("encryptedConnection");
    expect(view.log).toHaveLength(1);
    expect(view.log[0]?.kind).toBe("event");
    expect(source).not.toHaveBeenCalled();
    await expect(instance.resume("demo-10", "job-10", "alex")).rejects.toMatchObject({
      reason: "connection_required"
    });
    vi.stubEnv(keyName, master);
    await instance.resume("demo-10", "job-10", "alex", connection);
    await vi.waitFor(async () =>
      expect((await repo.findJob("demo-10", "job-10"))?.job.status).toBe("completed")
    );
  }
);

it("does not recover TestRail Server jobs after the host is removed from the allowlist", async () => {
  const store = testStore();
  const repo = store.repositories.railMigration;
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "rail.example.test");
  const input = {
    ...connection,
    deployment: "server" as const,
    baseUrl: "https://rail.example.test/qa"
  };
  const item = interrupted(24);
  item.job.deployment = "server";
  item.sourceId = connectionFor(item.job.projectId, input, 3).sourceId;
  saveConnection(item, input, true);
  await repo.saveJob(item, null);
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "");
  await server(store).startRecovery();
  expect((await repo.findJob("demo-24", "job-24"))?.job.status).toBe("paused");
  expect(source).not.toHaveBeenCalled();
});

it("parks corrupted snapshots without leaving a project stuck in the running state", async () => {
  const store = testStore();
  const repo = store.repositories.railMigration;
  for (let n = 0; n < 3; n++) await repo.saveJob(interrupted(n), null);
  for (const record of store.railJobs.values()) {
    if (record.job.projectId === "demo-2") {
      record.job.stage = "runs";
      record.position.stage = "runs";
    } else {
      record.encryptedConnection = "v1.damaged";
      if (record.job.projectId === "demo-0") record.job.pauseRequested = true;
    }
  }
  await server(store).startRecovery();
  expect(await repo.listExpiredJobs(now(), 4)).toEqual([]);
  expect(source).not.toHaveBeenCalled();
  for (const record of store.railJobs.values()) {
    expect(record.job.status).toBe("paused");
    if (record.job.projectId !== "demo-2") expect(record.encryptedConnection).toBeUndefined();
  }
});

it.each(["disabled", "removed", "revoked", "missing-project", "personal"] as const)(
  "rechecks the initiating grant on startup (%s)",
  async (change) => {
    const store = testStore();
    const repo = store.repositories.railMigration;
    const item = interrupted(5);
    switch (change) {
      case "disabled":
        store.users.get("alex")!.status = "disabled";
        break;
      case "removed":
        store.users.get("alex")!.role = "user";
        break;
      case "revoked":
        item.grant = { kind: "project-token", tokenId: "old-token" };
        break;
      case "personal":
        item.grant = { kind: "personal-token", tokenId: "deleted-personal" };
        break;
      case "missing-project":
        store.projects.delete(item.job.projectId);
        break;
    }
    saveConnection(item, connection, true);
    await repo.saveJob(item, null);
    await server(store).startRecovery();
    const stored = (await repo.findJob("demo-5", "job-5"))!;
    expect(stored.job).toMatchObject({ status: "paused", reason: "access_revoked" });
    expect(stored.encryptedConnection).toBeUndefined();
    expect(source).not.toHaveBeenCalled();
  }
);
