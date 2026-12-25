import type { FastifyInstance } from "fastify";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, expect, it } from "vitest";
import { createApiApp } from "./app.js";
import { createProject } from "./appTestHelpers.js";
import { createAppStore } from "./store.js";
import { createFileBackedAppStore } from "./storeFilePersistence.js";

type Session = { id: string; token: string };
type Method = "GET" | "POST" | "PATCH" | "DELETE";
let app: FastifyInstance;
let directory: string | undefined;

afterEach(async () => {
  await app.close();
  if (directory) {
    rmSync(directory, { recursive: true, force: true });
    directory = undefined;
  }
});

async function request(
  token: string,
  method: Method,
  path: string,
  payload?: object,
  expected = 200
) {
  const response = await app.inject({
    method,
    url: "/api/v1/auth" + path,
    headers: token
      ? { authorization: "Bearer " + token }
      : { "x-testhistory-actor-id": "admin", "x-testhistory-scopes": "settings:write" },
    ...(payload === undefined ? {} : { payload })
  });
  expect(response.statusCode, method + " " + path).toBe(expected);
  expect(response.headers["cache-control"]).toContain("no-store");
  expect(response.body).not.toMatch(/passwordHash|tokenHash|secretHash|scrypt:|sha256:/);
  if (token) expect(response.body).not.toContain(token);
  if (path !== "/login") expect(response.body).not.toContain("ts_session_");
  if (expected >= 400) expect(response.json()).toMatchObject({ redacted: true });
  return response;
}

async function login(email: "admin" | "user", password: string = email) {
  const result = await request("", "POST", "/login", { email, password });
  return result.json<{ session: Session }>().session;
}

async function issue(token: string, scopes: string[] = ["profile:read"], expiresAt?: string) {
  const created = await request(token, "POST", "/tokens", { name: "Test", scopes, expiresAt }, 201);
  return created.json<{ secret: string; token: { id: string } }>();
}

const reset = "/users/default-user/password";

it("preserves session ownership and the active set across generated account operations", async () => {
  const store = createAppStore();
  app = await createApiApp(store);
  const admin = await login("admin");
  const live = [await login("user")];
  const personal = await issue(live[0]!.token);
  const invalid: Session[] = [];
  let password = "user";
  let seed = 127;
  const next = () => (seed = (seed * 16807) % 2147483647);
  const operations = [
    "login",
    "expire",
    "revoke",
    "logout",
    "logout-all",
    "change",
    "reset",
    "foreign"
  ];
  const steps = operations
    .flatMap((op) => [op, op])
    .map((op) => ({ op, order: next() }))
    .sort((a, b) => a.order - b.order);

  for (const { op, order } of steps) {
    while (live.length < 2) live.push(await login("user", password));
    const index = next() % live.length;
    const target = live[index]!;
    const other = live[(index + 1) % live.length]!;
    if (op === "login") {
      live.push(await login("user", password));
    } else if (op === "foreign") {
      await request(target.token, "DELETE", "/sessions/" + admin.id, undefined, 404);
    } else if (op === "logout-all") {
      await request(target.token, "DELETE", "/sessions");
      invalid.push(...live.splice(0));
    } else if (op === "reset" || op === "change") {
      const newPassword = "next-password-" + order;
      if (op === "reset") {
        await request(admin.token, "POST", reset, { currentPassword: "admin", newPassword });
        invalid.push(...live.splice(0));
      } else {
        const response = await request(target.token, "POST", "/password", {
          currentPassword: password,
          newPassword
        });
        expect(response.body).not.toContain(newPassword);
        invalid.push(...live.splice(0).filter((entry) => entry !== target));
        live.push(target);
      }
      await request("", "POST", "/login", { email: "user", password }, 401);
      password = newPassword;
    } else {
      const path = "/sessions/" + target.id;
      if (op === "expire") {
        store.userSessions.get(target.id)!.expiresAt = new Date(0).toISOString();
        await request(other.token, "DELETE", path, undefined, 404);
      } else {
        await request(op === "logout" ? target.token : other.token, "DELETE", path);
      }
      invalid.push(...live.splice(index, 1));
    }

    for (const actor of [admin, ...live]) {
      const response = await request(actor.token, "GET", "/sessions");
      const { items } = response.json<{ items: { id: string; current: boolean }[] }>();
      const expected = actor === admin ? [admin] : live;
      expect(items.map((s) => s.id).sort(), op).toEqual(expected.map((s) => s.id).sort());
      expect(items.filter((s) => s.current).map((s) => s.id)).toEqual([actor.id]);
      for (const item of items) {
        expect(item).toMatchObject({
          createdAt: expect.any(String),
          expiresAt: expect.any(String)
        });
      }
    }
    for (const stale of invalid) await request(stale.token, "GET", "/me", undefined, 401);
    await request(personal.secret, "GET", "/me");
  }
  await login("user", password);
}, 15000);

it("requires a real session and admin confirmation to reset only another active user", async () => {
  const store = createAppStore();
  app = await createApiApp(store);
  const admin = await login("admin");
  const user = await login("user");
  const personal = await issue(admin.token, ["profile:read", "tokens:read", "tokens:write"]);
  const project = await createProject(app);
  const access = "/api/v1/projects/" + project.id + "/settings/access";
  const created = await app.inject({
    method: "POST",
    url: access + "/tokens",
    headers: { authorization: "Bearer " + admin.token },
    payload: { name: "CI", ownerSubject: "ci", scopes: ["settings:read"] }
  });
  expect(created.statusCode).toBe(201);
  const projectToken = created.json<{ secret: string }>().secret;
  const headers = { authorization: "Bearer " + personal.secret };
  const listing = await app.inject({ url: "/api/v1/projects", headers });
  expect(listing.statusCode).toBe(200);
  expect(listing.json()).toEqual([]);
  for (const url of [access, "/api/v1/projects/" + project.id + "/settings/artifacts"]) {
    const read = await app.inject({ method: "GET", url, headers });
    expect(read.statusCode).toBe(403);
    expect(read.json().requiredScopes).toEqual(["settings:read"]);
  }
  const denied = await app.inject({
    method: "POST",
    url: access + "/tokens",
    headers,
    payload: { name: "Escalation", ownerSubject: "ci", scopes: ["settings:write"] }
  });
  expect(denied.statusCode).toBe(403);
  expect(denied.json().requiredScopes).toEqual(["settings:write"]);
  const body = { currentPassword: "admin", newPassword: "replacement-password" };
  const endpoints: [Method, string, object?][] = [
    ["PATCH", "/me", { name: "Admin" }],
    ["POST", "/password", body],
    ["GET", "/sessions"],
    ["DELETE", "/sessions/" + admin.id],
    ["DELETE", "/sessions"],
    ["GET", "/users"],
    ["POST", reset, body]
  ];
  for (const [method, path, payload] of endpoints) {
    await request("", method, path, payload, 401);
    await request(projectToken, method, path, payload, 401);
    await request(personal.secret, method, path, payload, 403);
  }
  await request(user.token, "GET", "/users", undefined, 403);
  await request(user.token, "POST", "/users/default-admin/password", body, 403);
  await request(admin.token, "POST", "/users/default-admin/password", body, 403);
  await request(admin.token, "POST", "/users/missing/password", body, 404);
  await request(admin.token, "POST", reset, { ...body, currentPassword: "user" }, 422);
  const account = store.users.get("default-user")!;
  account.status = "disabled";
  expect((await request(admin.token, "GET", "/users")).json().items).toEqual([]);
  await request(admin.token, "POST", reset, body, 404);
  await request(user.token, "GET", "/sessions", undefined, 401);
  account.status = "active";
  const users = await request(admin.token, "GET", "/users");
  expect(users.json().items).toMatchObject([{ id: account.id, email: account.email }]);
  await request(user.token, "GET", "/me");
  await request(admin.token, "POST", reset, body);
  await request(user.token, "GET", "/me", undefined, 401);
  await login("user", body.newPassword);
  const settings = await app.inject({
    url: access,
    headers: { authorization: "Bearer " + projectToken }
  });
  expect(settings.statusCode).toBe(200);
});

it("validates boundaries without allowing role, email or password changes on errors", async () => {
  const store = createAppStore();
  app = await createApiApp(store);
  const { token } = await login("user");
  for (const size of [2, 100]) {
    const name = "Я".repeat(size);
    const saved = await request(token, "PATCH", "/me", { name: " " + name + " " });
    expect(saved.json().user).toMatchObject({ name, email: "user", role: "user" });
  }
  const original = { ...store.users.get("default-user")! };
  for (const name of ["", " a ", "   ", "a".repeat(101), null, 123, ["AB"]]) {
    await request(token, "PATCH", "/me", { name }, 400);
  }
  for (const fields of [
    { email: "other@example.test" },
    { role: "admin" },
    { userId: "default-admin" }
  ]) {
    await request(token, "PATCH", "/me", { name: "New", ...fields }, 400);
  }
  const currentPassword = "user";
  for (const newPassword of [
    "",
    " ".repeat(8),
    "x".repeat(7),
    "x".repeat(257),
    null,
    {},
    12345678
  ]) {
    await request(token, "POST", "/password", { currentPassword, newPassword }, 400);
  }
  const malformed = await app.inject({
    method: "POST",
    url: "/api/v1/auth/password",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    payload: '{"newPassword":sensitive-text}'
  });
  expect(malformed.statusCode).toBe(400);
  expect(malformed.body).not.toContain("sensitive-text");
  const valid = { currentPassword, newPassword: "x".repeat(8) };
  await request(token, "POST", "/password", { ...valid, userId: "default-admin" }, 400);
  const wrong = await request(
    token,
    "POST",
    "/password",
    { ...valid, currentPassword: "invalid-current" },
    422
  );
  expect(wrong.body).not.toContain("invalid-current");
  expect(wrong.body).not.toContain(valid.newPassword);
  expect(store.users.get(original.id)).toEqual(original);

  const attempts = await Promise.all(
    [0, 1].map(() =>
      app.inject({
        method: "POST",
        url: "/api/v1/auth/password",
        headers: { authorization: "Bearer " + token },
        payload: valid
      })
    )
  );
  expect(attempts.map((r) => r.statusCode).sort()).toEqual([200, 422]);
  const next = { ...valid, currentPassword: valid.newPassword };
  await request(token, "POST", "/password", next, 409);
  const longest = "y".repeat(256);
  await request(token, "POST", "/password", { ...next, newPassword: longest });
  await login("user", longest);
});

it("rejects a pending update when its session is revoked before the body arrives", async () => {
  app = await createApiApp();
  const pending = await login("user");
  const other = await login("user");
  async function* delayedBody() {
    await request(other.token, "DELETE", "/sessions/" + pending.id);
    yield Buffer.from(JSON.stringify({ name: "Stale edit" }));
  }
  const update = await app.inject({
    method: "PATCH",
    url: "/api/v1/auth/me",
    headers: {
      authorization: "Bearer " + pending.token,
      "content-type": "application/json",
      "transfer-encoding": "chunked"
    },
    payload: Readable.from(delayedBody())
  });
  expect(update.statusCode).toBe(401);
  expect((await request(other.token, "GET", "/me")).json().user.name).toBe("User");
});

it("limits personal token management by owner, granted scopes and expiration", async () => {
  app = await createApiApp();
  const { token } = await login("user");
  const other = await login("admin");
  const readOnly = await issue(token, ["profile:read", "tokens:read"]);
  const profile = await issue(token);
  const path = "/tokens/" + profile.token.id;
  const list = await request(readOnly.secret, "GET", "/tokens");
  expect(list.body).not.toContain(profile.secret);
  expect(list.json().items).toHaveLength(2);
  expect((await request(other.token, "GET", "/tokens")).json().items).toEqual([]);
  await request(other.token, "DELETE", path, undefined, 404);
  await request(profile.secret, "GET", "/tokens", undefined, 403);
  await request(readOnly.secret, "DELETE", path, undefined, 403);
  await request(readOnly.secret, "POST", "/tokens", { name: "Denied" }, 403);

  for (const fields of [
    { scopes: ["settings:write"] },
    { scopes: [] },
    { scopes: ["profile:read", "profile:read"] },
    { scopes: "tokens:write" },
    { name: null },
    { expiresAt: "yesterday" },
    { expiresAt: new Date(0).toISOString() }
  ]) {
    await request(token, "POST", "/tokens", { name: "Invalid", ...fields }, 400);
  }
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
  const expiresAt = day(2);
  const writeOnly = await issue(token, ["profile:read", "tokens:write"], expiresAt);
  await request(writeOnly.secret, "GET", "/tokens", undefined, 403);
  const child = { name: "Child", scopes: ["profile:read"], expiresAt: day(1) };
  await request(
    writeOnly.secret,
    "POST",
    "/tokens",
    { ...child, scopes: ["profile:read", "tokens:read"] },
    403
  );
  await request(writeOnly.secret, "POST", "/tokens", { ...child, expiresAt: day(3) }, 403);
  const inherited = await request(writeOnly.secret, "POST", "/tokens", { name: "Inherited" }, 201);
  expect(inherited.json().token.expiresAt).toBe(expiresAt);
  const issued = await request(writeOnly.secret, "POST", "/tokens", child, 201);
  await request(issued.json().secret, "GET", "/me");
  await request(writeOnly.secret, "DELETE", path);
  await request(profile.secret, "GET", "/me", undefined, 401);
  expect((await request(token, "GET", "/tokens")).json().items).toHaveLength(5);
});

it("rolls back changes when the persistence layer fails", async () => {
  const store = createAppStore();
  app = await createApiApp(store);
  const admin = await login("admin");
  const user = await login("user");
  const second = await login("user");
  const token = await issue(user.token);
  const original = { ...store.users.get("default-user")! };
  store.flushPersistence = () => {
    throw new Error("snapshot write failed");
  };
  const change = { currentPassword: "user", newPassword: "updated-password" };
  await request(user.token, "POST", "/password", change, 503);
  await request(admin.token, "POST", reset, { ...change, currentPassword: "admin" }, 503);
  await request(user.token, "PATCH", "/me", { name: "Replacement" }, 503);
  await request(user.token, "POST", "/tokens", { name: "New" }, 503);
  await request(user.token, "DELETE", "/tokens/" + token.token.id, undefined, 503);
  await request(user.token, "DELETE", "/sessions/" + second.id, undefined, 503);
  await request(user.token, "DELETE", "/sessions", undefined, 503);
  delete store.flushPersistence;
  expect(store.users.get(original.id)).toEqual(original);
  expect(store.personalApiTokens.size).toBe(1);
  for (const credential of [admin.token, user.token, second.token, token.secret]) {
    await request(credential, "GET", "/me");
  }
});

it("persists changes and invalidations before replying and across reopening a file store", async () => {
  directory = mkdtempSync(join(tmpdir(), "testhistory-account-"));
  const file = join(directory, "store.json");
  const open = () => createApiApp(createFileBackedAppStore(file, { autosaveMs: 60000 }));
  app = await open();
  const user = await login("user");
  const other = await login("user");
  const token = await issue(user.token);
  const password = "persisted-test-password";
  await request(user.token, "POST", "/password", {
    currentPassword: "user",
    newPassword: password
  });
  const snapshot = readFileSync(file, "utf8");
  expect(snapshot).toContain(user.id);
  for (const text of [other.id, user.token, password, token.secret])
    expect(snapshot).not.toContain(text);
  await request(user.token, "PATCH", "/me", { name: "Updated" });
  await request(user.token, "DELETE", "/tokens/" + token.token.id);
  await request(user.token, "DELETE", "/sessions/current");
  expect(readFileSync(file, "utf8")).not.toContain(user.id);

  await app.close();
  app = await open();
  for (const old of [user.token, other.token, token.secret])
    await request(old, "GET", "/me", undefined, 401);
  await request("", "POST", "/login", { email: "user", password: "user" }, 401);
  const current = await login("user", password);
  expect((await request(current.token, "GET", "/me")).json().user.name).toBe("Updated");
});
