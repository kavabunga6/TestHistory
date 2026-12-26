import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Project, ProjectAccessSection, ProjectAccessSettings } from "@testhistory/domain";
import { createAppStore, type AppStore } from "../store.js";
import { toPersistentProject } from "../storeMappers.js";
import { createProjectRepository } from "../persistence/postgresProjectLaunchRepositories.js";
import {
  resolvePostgresPersistenceConfig,
  type PostgresQueryable
} from "../persistence/postgres.js";
import { registerProjectRoutes } from "./projects.js";
import { getProjectAccessSettings } from "./projectSettings.js";
import { registerCiIntegrationRoutes } from "./ciIntegrations.js";
import { registerEnterpriseAccessRoutes } from "./enterpriseAccess.js";

const projectId = "00000000-0000-4000-8000-000000000001";
const path = `/api/v1/projects/${projectId}`;
const accessUrl = path + "/settings/access";
const artifactsUrl = path + "/settings/artifacts";
const headers = {
  "x-testhistory-actor-id": "project-owner",
  "x-testhistory-project-scope": projectId,
  "x-testhistory-scopes": "settings:read settings:write projects:read"
};
const provider = {
  id: "issues",
  name: "Issues",
  enabled: true,
  preset: "custom",
  source: { kind: "issue", matchMode: "first" },
  baseUrl: "https://example.test/",
  suffixTemplate: "{value}",
  encodeSuffix: true
};
const tokenRequest = { name: "service", ownerSubject: "ci", scopes: ["settings:read"] };
let app: FastifyInstance;
let store: AppStore;

function freshProject(): Project {
  const project: Project = {
    id: projectId,
    name: "F",
    key: "F",
    createdAt: "2026-01-02T00:00:00Z"
  };
  const settings = getProjectAccessSettings(project, project.createdAt);
  settings.memberships.push({
    ...settings.memberships[0]!,
    id: "second",
    subject: "second",
    displayName: "Second",
    role: "maintainer",
    lastActiveAt: "2026-01-05T00:00:00Z"
  });
  return { ...project, accessSettings: settings };
}

beforeEach(async () => {
  app = Fastify();
  store = createAppStore();
  store.projects.set(projectId, freshProject());
  await registerProjectRoutes(app, store);
  await registerCiIntegrationRoutes(app, store);
  await registerEnterpriseAccessRoutes(app, store);
});
afterEach(async () => {
  await app.close();
});

type Access = ProjectAccessSettings & {
  sectionVersions: Record<ProjectAccessSection, number>;
  project: { visibility: string };
};

async function readAccess() {
  const response = await app.inject({ url: accessUrl, headers });
  expect(response.statusCode).toBe(200);
  return response.json<Access>();
}

function patch(payload: object, url = accessUrl) {
  return app.inject({ method: "PATCH", url, headers, payload });
}

it("merges independent stale edits and rejects competing role changes under the project lock", async () => {
  const first = await readAccess();
  const second = await readAccess();
  const changeRole = (role: string) => ({
    expectedVersion: first.sectionVersions.memberships,
    memberships: [first.memberships[0], { ...first.memberships[1], role, lastActiveAt: undefined }]
  });
  const [a, b, independent, retention] = await Promise.all([
    patch(changeRole("viewer")),
    patch(changeRole("editor")),
    patch({
      expectedVersion: second.sectionVersions.integrationProviders,
      integrationProviders: [provider]
    }),
    patch({ expectedVersion: 0, cleanupGraceDays: 0, retentionPolicies: [] }, artifactsUrl)
  ]);
  expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
  expect(independent.statusCode).toBe(200);
  expect(retention.statusCode).toBe(200);
  const updated = await readAccess();
  expect(updated.memberships[1]).toMatchObject({
    role: a.statusCode === 200 ? "viewer" : "editor",
    lastActiveAt: "2026-01-05T00:00:00Z"
  });
  expect(updated.integrationProviders).toEqual([provider]);
  expect(updated.sectionVersions).toEqual({
    memberships: 1,
    integrationProviders: 1,
    visibility: 0,
    customFieldMappings: 0
  });
  expect(
    store.securityAuditEvents.filter((event) => event.type === "auth.role.changed")
  ).toHaveLength(1);
  expect(
    (await patch({ expectedVersion: 0, cleanupGraceDays: 365 }, artifactsUrl)).statusCode
  ).toBe(409);
  expect((await app.inject({ url: artifactsUrl, headers })).json().retention).toMatchObject({
    cleanupGraceDays: 0,
    version: 1,
    retentionPolicies: []
  });
});

it("distinguishes explicit clearing from omissions and versions legacy multi-section writes", async () => {
  expect(
    (await patch({ integrationProviders: [provider], visibility: "internal" })).statusCode
  ).toBe(200);
  const previous = await readAccess();
  expect((await patch({ expectedVersion: 0, visibilityPolicies: [] })).statusCode).toBe(409);
  expect(
    (await patch({ expectedVersion: 1, integrationProviders: [], visibility: "private" }))
      .statusCode
  ).toBe(400);
  expect((await patch({ expectedVersion: 1 })).statusCode).toBe(400);
  expect((await patch({ expectedVersion: -1, customFieldMappings: [] })).statusCode).toBe(400);
  expect((await patch({ memberships: [{}] })).statusCode).toBe(400);
  expect((await patch({ integrationProviders: [{ ...provider, source: null }] })).statusCode).toBe(
    400
  );
  expect(await readAccess()).toEqual(previous);
  expect((await patch({ expectedVersion: 1, integrationProviders: [] })).statusCode).toBe(200);
  const current = await readAccess();
  expect(current.integrationProviders).toEqual([]);
  expect(current.memberships).toEqual(previous.memberships);
  expect(current.visibilityPolicies).toEqual(previous.visibilityPolicies);
  expect(current.project.visibility).toBe("internal");
  expect(current.customFieldMappings).toEqual(previous.customFieldMappings);
  expect(store.projects.get(projectId)?.accessSettings).not.toHaveProperty("expectedVersion");
});

it("checks generated stale, failed and successful patches against a section model after each operation", async () => {
  let seed = 0x156ae28d;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const initial = await readAccess();
  const versions = { ...initial.sectionVersions };
  const state = {
    memberships: initial.memberships[1]!.role as string,
    visibility: initial.project.visibility,
    customFieldMappings: initial.customFieldMappings.map((item) => item.id),
    integrationProviders: [] as string[]
  };
  const sections = Object.keys(versions) as ProjectAccessSection[];
  for (let step = 0; step < 100; step++) {
    const section = sections[(next() >>> 16) % sections.length]!;
    const role = ["viewer", "editor", "maintainer"][(next() >>> 16) % 3]!;
    const visibility = ["private", "internal", "public-demo"][(next() >>> 16) % 3]!;
    const list = (next() >>> 16) % 2 ? [{ ...provider, id: "issue-" + step }] : [];
    const fields =
      (next() >>> 16) % 2 ? [{ ...initial.customFieldMappings[0], id: "field-" + step }] : [];
    const patches = {
      memberships: { memberships: [initial.memberships[0], { ...initial.memberships[1], role }] },
      visibility: { visibility },
      integrationProviders: { integrationProviders: list },
      customFieldMappings: { customFieldMappings: fields }
    };
    const mode = (next() >>> 16) % 5;
    const version = versions[section];
    const expectedVersion =
      mode === 0
        ? undefined
        : mode === 1
          ? Math.max(0, version - 1)
          : mode === 2
            ? version + 1
            : version;
    const accepted = expectedVersion === undefined || expectedVersion === version;
    const response = await patch({ ...patches[section], expectedVersion });
    expect(response.statusCode, "step " + step).toBe(accepted ? 200 : 409);
    if (accepted) {
      versions[section]++;
      if (section === "memberships") state.memberships = role;
      if (section === "visibility") state.visibility = visibility;
      if (section === "integrationProviders")
        state.integrationProviders = list.map((item) => item.id);
      if (section === "customFieldMappings")
        state.customFieldMappings = fields.map((item) => item.id);
    }
    const saved = await readAccess();
    expect(saved.sectionVersions).toEqual(versions);
    expect({
      memberships: saved.memberships[1]?.role,
      visibility: saved.project.visibility,
      customFieldMappings: saved.customFieldMappings.map((item) => item.id),
      integrationProviders: saved.integrationProviders.map((item) => item.id)
    }).toEqual(state);
  }
});

it("keeps SCIM changes, project tokens and CI secrets isolated from settings patches and project listings", async () => {
  const before = await readAccess();
  const scim = await app.inject({
    method: "POST",
    url: path + "/enterprise-access/scim/token",
    headers,
    payload: {}
  });
  expect(scim.statusCode).toBe(201);
  const [integration, user, created, fields] = await Promise.all([
    app.inject({
      method: "POST",
      url: path + "/integrations/ci",
      headers,
      payload: { name: "CI", provider: "generic" }
    }),
    app.inject({
      method: "POST",
      url: `/api/scim/v2/projects/${projectId}/Users`,
      headers: { authorization: "Bearer " + scim.json().secret },
      payload: { userName: "new-user@example.test" }
    }),
    app.inject({ method: "POST", url: accessUrl + "/tokens", headers, payload: tokenRequest }),
    patch({ expectedVersion: 0, customFieldMappings: [] })
  ]);
  expect([integration, user, created, fields].map((item) => item.statusCode)).toEqual([
    201, 201, 201, 200
  ]);
  expect(
    (
      await patch({
        expectedVersion: before.sectionVersions.memberships,
        memberships: before.memberships
      })
    ).statusCode
  ).toBe(409);
  const loaded = await readAccess();
  expect(loaded.memberships.at(-1)?.subject).toBe("new-user@example.test");
  expect(loaded.customFieldMappings).toEqual([]);
  expect(loaded.apiTokens).toHaveLength(1);
  expect(loaded.apiTokens[0]).not.toHaveProperty("secretHash");
  expect(store.projects.get(projectId)?.accessSettings?.ciIntegrations).toHaveLength(1);
  for (const auth of [headers, {}, { ...headers, "x-testhistory-scopes": "projects:read" }]) {
    const projects = await app.inject({ url: "/api/v1/projects", headers: auth });
    expect(projects.json()).toEqual([
      { id: projectId, key: "F", name: "F", createdAt: freshProject().createdAt }
    ]);
    expect(projects.body).not.toMatch(
      /accessSettings|secretHash|tokenHash|secretCiphertext|new-user/
    );
    for (const result of [integration, created, scim])
      expect(projects.body).not.toContain(result.json().secret);
  }
  const tokenHeaders = { authorization: "Bearer " + created.json().secret };
  expect(
    (
      await app.inject({
        method: "PATCH",
        url: accessUrl,
        headers: tokenHeaders,
        payload: { visibility: "private" }
      })
    ).statusCode
  ).toBe(403);
  expect((await app.inject({ url: accessUrl, headers: tokenHeaders })).statusCode).toBe(200);
  const revoke = () =>
    app.inject({
      method: "DELETE",
      url: accessUrl + "/tokens/" + created.json().token.id,
      headers
    });
  const revoked = await Promise.all([revoke(), revoke()]);
  expect(revoked.map((response) => response.statusCode)).toEqual([200, 200]);
  expect(
    store.securityAuditEvents.filter((event) => event.type === "auth.token.revoked")
  ).toHaveLength(1);
  expect((await app.inject({ url: accessUrl, headers: tokenHeaders })).statusCode).toBe(403);
  expect((await patch({ expectedVersion: 0, integrationProviders: [provider] })).statusCode).toBe(
    200
  );
  expect((await app.inject({ url: accessUrl, headers: tokenHeaders })).statusCode).toBe(403);
});

it("reads the locked persistent row instead of a stale cache and publishes nothing on rollback", async () => {
  store.driver = "postgres";
  const previous = freshProject();
  const persisted = toPersistentProject(previous);
  persisted.version = 8;
  persisted.accessSettings!.sectionVersions = { memberships: 3 };
  persisted.accessSettings!.memberships[1]!.role = "viewer";
  const findById = vi.fn(async () => structuredClone(persisted));
  const save = vi.fn(async (_value: typeof persisted) => undefined);
  const append = vi.fn(async () => undefined);
  store.transaction = (work) =>
    work({
      ...store.repositories,
      projects: { ...store.repositories.projects, findById, save },
      securityAudit: { ...store.repositories.securityAudit, append }
    });
  const original = structuredClone(store.projects.get(projectId));
  const members = original!.accessSettings!.memberships;
  const rejected = await patch({ expectedVersion: 0, memberships: members });
  expect(rejected.statusCode).toBe(409);
  expect(findById).toHaveBeenCalledWith(projectId, true);
  expect(save).not.toHaveBeenCalled();
  expect(append).not.toHaveBeenCalled();

  save.mockRejectedValueOnce(new Error("storage unavailable"));
  expect((await patch({ expectedVersion: 3, memberships: members })).statusCode).toBe(500);
  append.mockRejectedValueOnce(new Error("audit unavailable"));
  expect((await patch({ expectedVersion: 3, memberships: members })).statusCode).toBe(500);
  expect(store.projects.get(projectId)).toEqual(original);
  expect(store.securityAuditEvents).toEqual([]);

  const updated = await patch({ expectedVersion: 0, integrationProviders: [provider] });
  expect(updated.statusCode).toBe(200);
  expect(updated.json().memberships[1].role).toBe("viewer");
  expect(save.mock.calls.at(-1)?.[0]).toMatchObject({
    version: 9,
    accessSettings: { sectionVersions: { memberships: 3, integrationProviders: 1 } }
  });
  expect(store.projects.get(projectId)?.accessSettings?.memberships[1]?.role).toBe("viewer");
  persisted.accessSettings!.memberships[0]!.role = "viewer";
  expect((await patch({ expectedVersion: 0, visibility: "internal" })).statusCode).toBe(403);
  expect(save).toHaveBeenCalledTimes(3);
});

it("uses a parameterized row lock and insert-only project creation for concurrent uploads", async () => {
  const config = resolvePostgresPersistenceConfig({
    TESTHISTORY_DATABASE_URL: "postgresql://fixture/isolated"
  })!;
  const query = vi.fn(async (_sql: string, _params: unknown[]) => ({ rows: [] }));
  const projects = createProjectRepository({ query } as unknown as PostgresQueryable, config);
  await projects.findById("not-a-uuid", true);
  expect(query).not.toHaveBeenCalled();
  await projects.findById(projectId);
  await projects.findById(projectId, true);
  await projects.save(toPersistentProject(freshProject()), { insertOnly: true });
  await projects.save(toPersistentProject(freshProject()));
  expect(query.mock.calls[0]?.[0]).not.toMatch(/FOR UPDATE/);
  expect(query.mock.calls[1]?.[0]).toMatch(/WHERE id = \$1 AND deleted_at IS NULL\s+FOR UPDATE/);
  expect(query.mock.calls[1]?.[1]).toEqual([projectId]);
  expect(query.mock.calls[2]?.[0]).toContain("ON CONFLICT (id) DO NOTHING");
  expect(query.mock.calls[3]?.[0]).toContain("ON CONFLICT (id) DO UPDATE SET");

  const project = toPersistentProject(freshProject());
  await store.repositories.projects.save(
    { ...project, name: "should not replace" },
    { insertOnly: true }
  );
  expect(store.projects.get(projectId)?.name).toBe(project.name);
});
