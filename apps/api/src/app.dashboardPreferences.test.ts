import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { DashboardPreferencesUpdate, PersonalDashboardWidget } from "@testhistory/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApiApp } from "./app.js";
import { createProject } from "./appTestHelpers.js";
import { createAppStore, type AppStore } from "./store.js";
import { createFileBackedAppStore } from "./storeFilePersistence.js";
import { createMemoryDashboardPreferences } from "./inMemoryRepositories.js";

let app: FastifyInstance;
let projectId: string;
let store: AppStore;
type Headers = Record<string, string>;
let admin: Headers;

const widget: PersonalDashboardWidget = {
  id: "dashboard-widget-1",
  title: "Тесты корзины",
  kind: "metric",
  entity: "Результаты тестов",
  metric: "Количество",
  groupBy: "",
  thql: 'from results where tag = "cart" measure count()'
};
const draft = {
  title: "Кейсы",
  thql: "linked = true",
  columns: ["id", "priority"],
  options: { sort: "priority", order: "desc" }
};
const update: DashboardPreferencesUpdate = {
  revision: 0,
  settings: { "coverage-cases": draft },
  widgets: [widget]
};
const path = (id = projectId) => "/api/v1/projects/" + id + "/dashboard-preferences";
function read(headers = admin, url = path()) {
  return app.inject({ method: "GET", headers, url });
}
function save(payload: object, headers = admin, url = path()) {
  return app.inject({ method: "PUT", headers, url, payload });
}
async function login(account: "admin" | "user") {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email: account, password: account }
  });
  expect(response.statusCode).toBe(200);
  return { authorization: "Bearer " + response.json().session.token };
}
async function start(initial = createAppStore()) {
  store = initial;
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
  admin = await login("admin");
}

beforeEach(async () => {
  await start();
});
afterEach(async () => {
  await app.close();
});

it("keeps a viewer's settings private across users, sessions and projects", async () => {
  const other = (await createProject(app)).id;
  const viewer = await login("user");
  const setMemberships = async (includeViewer: boolean) => {
    const subjects = includeViewer ? ["admin", "user"] : ["admin"];
    const result = await app.inject({
      method: "PATCH",
      url: "/api/v1/projects/" + projectId + "/settings/access",
      headers: admin,
      payload: {
        memberships: subjects.map((subject) => ({
          id: "member-" + subject,
          subject,
          displayName: subject,
          role: subject === "user" ? "viewer" : "owner",
          status: "active",
          source: "manual",
          createdAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z"
        }))
      }
    });
    expect(result.statusCode).toBe(200);
  };
  await setMemberships(true);
  const initial = await read(viewer);
  expect(initial.statusCode).toBe(200);
  expect(initial.headers["cache-control"]).toContain("no-store");
  expect(initial.json()).toEqual({
    projectId,
    userId: "default-user",
    revision: 0,
    settings: {},
    widgets: null
  });
  const result = await save(update, { ...viewer, "x-testhistory-actor-id": "admin" });
  expect(result.statusCode).toBe(200);
  expect(result.json()).toEqual({ ...update, projectId, userId: "default-user", revision: 1 });
  expect((await read(await login("user"))).json()).toEqual(result.json());
  expect((await read()).json()).toEqual({
    projectId,
    userId: "default-admin",
    revision: 0,
    settings: {},
    widgets: null
  });
  const empty = await save({ revision: 0, settings: {}, widgets: [] });
  expect(empty.json()).toEqual({
    projectId,
    userId: "default-admin",
    revision: 1,
    settings: {},
    widgets: []
  });
  expect((await read(viewer)).json()).toEqual(result.json());
  expect((await read(admin, path(other))).json()).toMatchObject({
    revision: 0,
    settings: {},
    widgets: null
  });
  expect((await save({ ...update, revision: 1 }, admin, path(other))).statusCode).toBe(409);
  expect((await save(update, admin, path(other))).statusCode).toBe(200);
  expect((await read()).json()).toEqual(empty.json());
  expect((await read(viewer, path(other))).statusCode).toBe(403);
  await setMemberships(false);
  expect((await read(viewer)).statusCode).toBe(403);
  expect((await save({ ...update, revision: 1 }, viewer)).statusCode).toBe(403);
  expect((await read(admin, path("missing"))).statusCode).toBe(404);
});

it("requires a real active session even with trusted headers or a valid API token", async () => {
  const personal = await app.inject({
    method: "POST",
    url: "/api/v1/auth/tokens",
    headers: admin,
    payload: { name: "Personal" }
  });
  const apiToken = await app.inject({
    method: "POST",
    url: "/api/v1/projects/" + projectId + "/settings/access/tokens",
    headers: admin,
    payload: {
      name: "Shared token",
      ownerSubject: "ci",
      scopes: ["dashboards:read", "dashboards:write"]
    }
  });
  expect(personal.statusCode).toBe(201);
  expect(apiToken.statusCode).toBe(201);
  const lookup = vi.spyOn(store.repositories.dashboardPreferences, "find");
  const write = vi.spyOn(store.repositories.dashboardPreferences, "compareAndSet");
  const forged = {
    "x-testhistory-actor-id": "admin",
    "x-testhistory-project-scope": "*",
    "x-testhistory-scopes": "dashboards:read,dashboards:write"
  };
  const denied: Headers[] = [
    {},
    forged,
    { ...forged, authorization: "Bearer invalid" },
    { authorization: "Bearer " + personal.json().secret },
    { authorization: "Bearer " + apiToken.json().secret }
  ];
  for (const headers of denied) {
    for (const response of [await read(headers), await save(update, headers)]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ redacted: true });
    }
  }
  for (const session of store.userSessions.values()) session.expiresAt = "2020-01-01T00:00:00Z";
  expect((await save(update)).statusCode).toBe(401);
  expect(lookup).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it("allows only one write per expected revision and distinguishes [] from null", async () => {
  for (const revision of [0, 1]) {
    const results = await Promise.all([
      save({ ...update, revision }),
      save({ revision, settings: {}, widgets: [] })
    ]);
    expect(results.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const winner = results.find((result) => result.statusCode === 200)!.json();
    expect(winner.revision).toBe(revision + 1);
    expect((await read()).json()).toEqual(winner);
    expect(results.find((result) => result.statusCode === 409)!.json()).toEqual({
      message: expect.any(String),
      redacted: true
    });
  }
  const cleared = await save({ revision: 2, settings: {}, widgets: [] });
  expect(cleared.json()).toMatchObject({ revision: 3, widgets: [] });
  const reset = await save({ revision: 3, settings: {}, widgets: null });
  expect(reset.json()).toMatchObject({ revision: 4, widgets: null });
  expect((await read()).json()).toEqual(reset.json());
});

it("rejects foreign identity fields, coercions, duplicate IDs and invalid nested preferences atomically", async () => {
  const saved = await save(update);
  expect(saved.statusCode).toBe(200);
  const input = { ...update, revision: 1 };
  const invalid = [
    { userId: "default-user" },
    { projectId },
    { revision: "1" },
    { revision: -1 },
    { revision: 1.5 },
    { revision: 2147483647 },
    { settings: [] },
    { settings: null },
    { widgets: {} },
    { settings: { ["__proto__"]: draft } },
    { settings: { prototype: draft } },
    { settings: { " ": draft } },
    {
      settings: Object.fromEntries(
        Array.from({ length: 101 }, (_, index) => ["draft-" + index, draft])
      )
    },
    { widgets: [widget, widget] },
    { widgets: [null] },
    { widgets: [{ ...widget, kind: "other" }] },
    { widgets: [{ ...widget, title: "  " }] },
    { widgets: [{ ...widget, id: "constructor" }] },
    { widgets: [{ ...widget, thql: "x".repeat(2001) }] },
    { widgets: [{ ...widget, entity: 123 }] },
    { widgets: [{ ...widget, groupBy: "x".repeat(121) }] },
    { widgets: [{ ...widget, extra: true }] },
    { widgets: Array.from({ length: 101 }, (_, i) => ({ ...widget, id: "w" + i })) },
    ...[
      { title: "" },
      { title: "x".repeat(121) },
      { thql: "x".repeat(4001) },
      { thql: "\u0000" },
      { thql: "\ud800" },
      { thql: 1 },
      { extra: "x" },
      { options: { a: 42 } },
      { options: { constructor: "unsafe" } },
      { options: { a: "x".repeat(257) } },
      { columns: "id" },
      { columns: [1] },
      { columns: ["tag", "tag"] },
      { columns: ["invalid key"] }
    ].map((patch) => ({ settings: { coverage: { ...draft, ...patch } } }))
  ];
  for (const patch of invalid) {
    const response = await save({ ...input, ...patch });
    expect(response.statusCode, JSON.stringify(patch).slice(0, 200)).toBe(400);
    expect(response.json()).toMatchObject({ redacted: true });
  }
  expect((await save({ revision: 1, widgets: null })).statusCode).toBe(400);
  const forged = path() + "?userId=default-user";
  expect((await read(admin, forged)).statusCode).toBe(400);
  expect((await save(input, admin, forged)).statusCode).toBe(400);
  const invalidJson = await app.inject({
    method: "PUT",
    url: path(),
    headers: { ...admin, "content-type": "application/json" },
    payload: "{invalid}"
  });
  expect(invalidJson.statusCode).toBe(400);
  expect(
    (await save({ ...input, settings: { huge: { ...draft, thql: "x".repeat(1048576) } } }))
      .statusCode
  ).toBe(413);
  expect((await read()).json()).toEqual(saved.json());
});

it("accepts full built-in THQL and multiple batches of personal widgets", async () => {
  const payload = {
    revision: 0,
    settings: {
      "coverage-cases": {
        ...draft,
        thql: "x".repeat(4000),
        options: { sort: "automationCount", order: "desc" }
      }
    },
    widgets: Array.from({ length: 100 }, (_, i) => ({ ...widget, id: "w" + i }))
  };
  const result = await save(payload);
  expect(result.statusCode).toBe(200);
  expect((await read()).json()).toEqual({
    ...payload,
    projectId,
    userId: "default-admin",
    revision: 1
  });
});

it("persists the winning revision synchronously and restores it on a file store restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "testhistory-preferences-"));
  const file = join(directory, "store.json");
  try {
    await app.close();
    await start(createFileBackedAppStore(file, { autosaveMs: 60_000 }));
    const saved = await save(update);
    expect(saved.statusCode).toBe(200);
    expect(readFileSync(file, "utf8")).toContain(widget.id);
    await app.close();
    store = createFileBackedAppStore(file);
    app = await createApiApp(store);
    admin = await login("admin");
    expect((await read()).json()).toEqual(saved.json());
    expect((await save(update)).statusCode).toBe(409);
  } finally {
    await app.close();
    rmSync(directory, { force: true, recursive: true });
  }
});

it("rolls a failed file flush back and redacts storage details", async () => {
  const saved = await save(update);
  store.repositories.dashboardPreferences = createMemoryDashboardPreferences(
    store.dashboardPreferences,
    () => {
      throw new Error("private-path");
    }
  );
  const failed = await save({ revision: 1, settings: {}, widgets: [] });
  expect(failed.statusCode).toBe(500);
  expect(failed.body).not.toContain("private-path");
  expect((await read()).json()).toEqual(saved.json());
});
