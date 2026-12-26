import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import Fastify from "fastify";
import { expect, it, onTestFinished } from "vitest";
import { projectStoreId } from "../projectAccess.js";
import { createAppStore, type AppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { toPersistentProject } from "../storeMappers.js";
import { registerProjectLaunchRoutes } from "./projectLaunchRoutes.js";
import { getProjectAccessSettings } from "./projectSettings.js";
import { registerProjectRoutes } from "./projects.js";
import { registerUploadAllureCtlRoutes } from "./uploadAllureCtlRoutes.js";

const id = "abcdefab-cdef-4abc-8def-fedcba012345";
const project = { id, key: "P", name: "Settings", createdAt: "2026-02-01T00:00:00.000Z" };
const owner = getProjectAccessSettings(project, project.createdAt).memberships[0]!;
const headers = {
  "x-testhistory-actor-id": owner.subject,
  "x-testhistory-project-scope": id,
  "x-testhistory-scopes": "settings:read settings:write"
};
const access = (key: string) => `/api/v1/projects/${key}/settings/access`;
const launches = `/api/v1/projects/${id}/launches`;
const aliases = Array.from({ length: 16 }, (_, mask) =>
  id.replace(/[a-f]/g, (digit, offset: number) =>
    mask & (1 << (offset % 4)) ? digit.toUpperCase() : digit
  )
);

async function routes(store: AppStore) {
  const app = Fastify();
  onTestFinished(() => app.close());
  await registerProjectRoutes(app, store);
  registerProjectLaunchRoutes(app, store);
  await registerUploadAllureCtlRoutes(app, store);
  return app;
}

async function postgresFixture() {
  const store = createAppStore();
  store.driver = "postgres";
  store.projects.set(id, project);
  // Like PostgreSQL, accept mixed case, but return a separate canonical row.
  let row = toPersistentProject(project);
  store.repositories.projects.findById = async (key) =>
    key.toLowerCase() === id ? structuredClone(row) : undefined;
  store.repositories.projects.save = async (next, options) => {
    if (!options?.insertOnly) row = structuredClone(next);
  };
  let active = 0;
  let peak = 0;
  store.transaction = async (work) => {
    peak = Math.max(peak, ++active);
    try {
      const result = await work(store.repositories);
      // Another transaction can start before this commit is acknowledged.
      await setImmediate();
      return result;
    } finally {
      active--;
    }
  };
  const app = await routes(store);
  return { app, store, peak: () => peak };
}

it("applies every mixed-case PostgreSQL role edit to the cached launch permissions", async () => {
  const { app, store } = await postgresFixture();
  for (const [step, key] of aliases.entries()) {
    const role = step % 2 ? "viewer" : "maintainer";
    const member = { ...owner, id: "qa", subject: "qa", role };
    const payload = { expectedVersion: step, memberships: [owner, member] };
    const change = await app.inject({ method: "PATCH", url: access(key), headers, payload });
    expect(change.statusCode, key).toBe(200);
    expect(change.json().project.id).toBe(id);
    expect([...store.projects.keys()]).toEqual([id]);
    expect(store.projects.get(id)).toEqual(await store.repositories.projects.findById(id));
    const launch = await app.inject({
      method: "POST",
      url: launches,
      headers: {
        ...headers,
        "x-testhistory-actor-id": "qa",
        "x-testhistory-scopes": "launches:write"
      },
      payload: { name: "Run" }
    });
    expect(launch.statusCode, key).toBe(role === "viewer" ? 403 : 201);
  }
});

it("reconciles an unacknowledged project edit without accepting a stale snapshot", async () => {
  for (const committed of [false, true]) {
    for (const recovery of ["immediate", "list", "access", "write"]) {
      const { app, store } = await postgresFixture();
      const change = (version: number, role: string) =>
        app.inject({
          method: "PATCH",
          url: access(id.toUpperCase()),
          headers,
          payload: {
            expectedVersion: version,
            memberships: [owner, { ...owner, id: "editor", subject: "qa", role }]
          }
        });
      expect((await change(0, "maintainer")).statusCode).toBe(200);
      const original = store.transaction;
      const projects = store.repositories.projects;
      const find = projects.findById;
      const before = await find(id);
      let online = recovery === "immediate";
      store.transaction = async (work) => {
        await original(work);
        if (!committed) await projects.save(before!);
        projects.findById = async (...args) => {
          if (!online) throw new Error("storage offline");
          return find(...args);
        };
        throw new Error("acknowledgment lost");
      };
      expect((await change(1, "viewer")).statusCode).toBe(500);
      store.transaction = original;
      if (!online) {
        expect(store.unconfirmedProjectIds.has(id)).toBe(true);
        expect(store.projects.has(id)).toBe(false);
        const blocked = await app.inject({
          method: "POST",
          url: "/api/rs/launch",
          payload: { projectId: id }
        });
        expect(blocked.statusCode).toBe(404);
        expect(store.launches.size).toBe(0);
        expect(store.projects.has(id)).toBe(false);
      }
      online = true;
      if (recovery === "list")
        expect((await app.inject({ url: "/api/v1/projects" })).statusCode).toBe(200);
      if (recovery === "access")
        expect((await app.inject({ url: access(id), headers })).statusCode).toBe(200);
      if (recovery === "write") expect((await change(0, "owner")).statusCode).toBe(409);
      expect(store.unconfirmedProjectIds.size).toBe(0);
      expect(Array.from(store.projects.keys())).toEqual([id]);
      expect(store.projects.get(id)).toEqual(await find(id));
      expect(store.projects.get(id)?.accessSettings?.memberships[1]?.role).toBe(
        committed ? "viewer" : "maintainer"
      );
    }
  }
});

it("recovers token metadata without issuing another secret if COMMIT lost its reply", async () => {
  const { app, store } = await postgresFixture();
  const original = store.transaction;
  let submissions = 0;
  store.transaction = async (work) => {
    ++submissions;
    await original(work);
    throw new Error("acknowledgment lost");
  };
  const create = await app.inject({
    method: "POST",
    url: access(id) + "/tokens",
    headers,
    payload: { name: "CI", ownerSubject: "ci", scopes: ["launches:read"] }
  });
  expect(create.statusCode).toBe(500);
  expect(create.body).not.toContain("secret");
  expect(submissions).toBe(1);
  const tokens = store.projects.get(id)?.accessSettings?.apiTokens;
  expect(tokens).toHaveLength(1);
  const revoked = await app.inject({
    method: "DELETE",
    url: access(id.toUpperCase()) + "/tokens/" + tokens![0]!.id,
    headers
  });
  expect(revoked.statusCode).toBe(500);
  expect(submissions).toBe(2);
  expect(store.projects.get(id)?.accessSettings?.apiTokens[0]?.status).toBe("revoked");
  const list = await app.inject({ url: access(id), headers });
  expect(list.json().apiTokens).toHaveLength(1);
  expect(list.json().apiTokens[0].status).toBe("revoked");
  expect(list.body).not.toContain(tokens![0]!.secretHash);
});

it("serializes repeated revocations across UUID aliases and denies subsequent reads and uploads", async () => {
  const { app, store, peak } = await postgresFixture();
  const created = await app.inject({
    method: "POST",
    url: access(id.toUpperCase()) + "/tokens",
    headers,
    payload: {
      name: "CI",
      ownerSubject: "ci",
      scopes: ["settings:read", "launches:read", "launches:write", "uploads:write"]
    }
  });
  expect(created.statusCode).toBe(201);
  const { token, secret } = created.json();
  const bearer = { authorization: "Bearer " + secret };
  const read = async (url: string) => (await app.inject({ url, headers: bearer })).statusCode;
  const open = (key: string) =>
    app.inject({
      method: "POST",
      url: "/api/rs/launch",
      headers: bearer,
      payload: { projectId: key }
    });
  expect(await read(launches)).toBe(200);
  const compact = id.toUpperCase().replaceAll("-", "");
  const launch = await open("{" + compact + "}");
  expect(launch.statusCode).toBe(201);
  expect(launch.json().projectId).toBe(id);
  expect(store.launches.get(launch.json().id)?.projectId).toBe(id);

  const revoke = (key: string) =>
    app.inject({ method: "DELETE", url: access(key) + "/tokens/" + token.id, headers });
  const replies = await Promise.all(aliases.slice(1).map(revoke));
  expect(peak()).toBe(1);
  for (const reply of replies) {
    expect(reply.statusCode).toBe(200);
    expect(reply.json().token).toMatchObject({
      status: "revoked",
      revokedAt: replies[0]!.json().token.revokedAt
    });
  }
  expect(
    store.securityAuditEvents.filter((event) => event.type === "auth.token.revoked")
  ).toHaveLength(1);
  expect(await read(access(id))).toBe(403);
  expect(await read(launches)).toBe(403);
  for (const key of [
    id,
    id.toUpperCase(),
    compact,
    "{" + id + "}",
    compact.match(/.{4}/g)!.join("-")
  ]) {
    expect((await open(key)).statusCode, key).toBe(403);
  }
  expect([...store.projects.keys()]).toEqual([id]);
  expect(store.launches.size).toBe(1);
});

it("maps every PostgreSQL UUID separator combination while keeping invalid IDs distinct", () => {
  const store = createAppStore();
  store.driver = "postgres";
  const groups = id.toUpperCase().replaceAll("-", "").match(/.{4}/g)!;
  for (let mask = 0; mask < 128; mask++) {
    const value = groups.map((group, i) => group + (mask & (1 << i) ? "-" : "")).join("");
    for (const key of [value, "{" + value + "}"]) expect(projectStoreId(store, key)).toBe(id);
  }
  for (const key of [
    "{" + id,
    id + "}",
    id + "-",
    id.slice(1),
    id.replace("-", "--"),
    "Local-ID"
  ]) {
    expect(projectStoreId(store, key)).toBe(key);
  }
});

it.each(["file", "memory"] as const)("preserves case-sensitive %s project IDs", async (driver) => {
  const dir = mkdtempSync(join(tmpdir(), "project-identity-"));
  const store =
    driver === "file" ? createFileBackedAppStore(join(dir, "snapshot.json")) : createAppStore();
  onTestFinished(async () => {
    await store.closePersistence?.();
    rmSync(dir, { recursive: true, force: true });
  });
  const app = await routes(store);
  for (const key of [id, "team-ci"]) {
    const upper = key.toUpperCase();
    for (const value of [key, upper]) store.projects.set(value, { ...project, id: value });
    const changed = await app.inject({
      method: "PATCH",
      url: access(upper),
      headers: { ...headers, "x-testhistory-project-scope": upper },
      payload: { visibility: "internal", expectedVersion: 0 }
    });
    expect(changed.statusCode).toBe(200);
    expect(store.projects.get(upper)?.accessSettings?.visibility).toBe("internal");
    expect(store.projects.get(key)?.accessSettings).toBeUndefined();
    expect(projectStoreId(store, upper)).toBe(upper);
  }
});
