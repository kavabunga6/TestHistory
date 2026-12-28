import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { withBlockedSnapshot } from "../testSupport/snapshotWriteFailure.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecurityAuditEvent } from "@testhistory/domain";
import Fastify from "fastify";
import { expect, it, vi } from "vitest";
import { hydratePostgresAppStore } from "../postgresAppStore.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { toPersistentProject } from "../storeMappers.js";
import { appendStoreSecurityAuditEvents, getProjectAccessSettings } from "./projectSettings.js";
import { registerProjectRoutes } from "./projects.js";
import { registerSecurityAuditRoutes } from "./security-audit.js";
import { registerTestRunRoutes } from "./testRuns.js";

const project = {
  id: "00000000-0000-4000-8000-000000000022",
  key: "P",
  name: "Settings",
  createdAt: "2026-02-01T00:00:00.000Z"
};
const owner = getProjectAccessSettings(project, project.createdAt).memberships[0]!;
const headers = {
  "x-testhistory-actor-id": owner.subject,
  "x-testhistory-project-scope": project.id,
  "x-testhistory-scopes": "settings:write security:audit:read test-cases:write"
};
const base = `/api/v1/projects/${project.id}/settings/`;
const member = (id: string) => ({ ...owner, id, subject: id, displayName: id, role: "viewer" });

it("keeps acknowledged sections and audit entries together on disk after each generated edit", async () => {
  const directory = mkdtempSync(join(tmpdir(), "settings-durability-"));
  const file = join(directory, "settings.json");
  const probe = join(directory, "restart.json");
  const store = createFileBackedAppStore(file, { autosaveMs: 60_000 });
  const app = Fastify();
  try {
    store.projects.set(project.id, project);
    store.flushPersistence!();
    await registerProjectRoutes(app, store);
    const versions = { access: 0, artifacts: 0 };
    const audit: string[] = [];
    let members: string[] = [];
    let days: number | undefined;
    let seed = 0x14e3fe;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    for (let step = 0; step < 24; step++) {
      const section = ((next() >>> 16) & 1) === 0 ? "access" : "artifacts";
      const mode = ["save", "fail", "stale", "save"][step % 4];
      const version = versions[section];
      const expectedVersion = mode === "stale" ? Math.abs(version - 1) : version;
      const subjects = [`qa-${step}`, `dev-${step}`];
      const cleanupGraceDays = [0, 365, next() % 366][(next() >>> 16) % 3]!;
      const patch =
        section === "access"
          ? { memberships: [owner, ...subjects.map(member)] }
          : { cleanupGraceDays };
      const previous = store.projects.get(project.id);
      // Force a real snapshot write error without changing the last good file.
      const send = () =>
        app.inject({
          method: "PATCH",
          url: base + section,
          headers,
          payload: { expectedVersion, ...patch }
        });
      const response = mode === "fail" ? await withBlockedSnapshot(file, send) : await send();
      expect(response.statusCode, "step " + step).toBe(
        mode === "save" ? 200 : mode === "stale" ? 409 : 500
      );
      if (mode === "save") {
        versions[section]++;
        if (section === "access") {
          members = subjects;
          audit.push(...subjects);
        } else days = cleanupGraceDays;
      } else {
        expect(response.json().message).not.toContain(directory);
        expect(store.projects.get(project.id)).toBe(previous);
      }

      // Copy before close or autosave can mask a missing synchronous flush.
      copyFileSync(file, probe);
      const restarted = createFileBackedAppStore(probe);
      try {
        for (const current of [store, restarted]) {
          const saved = current.projects.get(project.id)!;
          const access = getProjectAccessSettings(saved, saved.createdAt);
          expect(access.sectionVersions?.memberships ?? 0).toBe(versions.access);
          expect(access.memberships.slice(1).map((item) => item.subject)).toEqual(members);
          expect(saved.artifactRetention?.version ?? 0).toBe(versions.artifacts);
          expect(saved.artifactRetention?.cleanupGraceDays).toBe(days);
          const { items } = await current.repositories.securityAudit.listByProject(project.id);
          expect(items.map((event) => event.resource?.id)).toEqual(audit);
        }
      } finally {
        await restarted.closePersistence?.();
      }
    }
  } finally {
    await app.close();
    await store.closePersistence?.();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("reads committed audit entries by authorized project before and after a PostgreSQL restart", async () => {
  const source = createAppStore();
  const other = { ...project, id: "00000000-0000-4000-8000-000000000023", key: "Q" };
  for (const p of [project, other]) await source.repositories.projects.save(toPersistentProject(p));
  const list = vi.spyOn(source.repositories.securityAudit, "listByProject");
  for (const phase of ["write", "restart"]) {
    const store = await hydratePostgresAppStore({
      repositories: source.repositories,
      transaction: source.transaction,
      health: source.health,
      readStartup: async (sink) => {
        for (const p of (await source.repositories.projects.list()).items) sink.project(p);
      }
    });
    const app = Fastify();
    try {
      await registerProjectRoutes(app, store);
      await registerSecurityAuditRoutes(app, store);
      registerTestRunRoutes(app, store);
      if (phase === "write") {
        const change = await app.inject({
          method: "PATCH",
          url: base + "access",
          headers,
          payload: { expectedVersion: 0, memberships: [owner, member("reviewer")] }
        });
        expect(change.statusCode).toBe(200);
        for (const [resource, payload] of [
          ["milestones", { name: "Release" }],
          ["configuration-groups", { name: "Browser", values: ["Chrome"] }]
        ] as const) {
          const created = await app.inject({
            method: "POST",
            url: `/api/v1/projects/${project.id}/${resource}`,
            headers,
            payload
          });
          expect(created.statusCode).toBe(201);
        }
        await appendStoreSecurityAuditEvents(
          store,
          Array.from({ length: 10 }, (_, i) =>
            createSecurityAuditEvent({
              projectId: i % 2 ? project.id : other.id,
              occurredAt: project.createdAt,
              type: "auth.role.changed",
              outcome: "allowed",
              actor: { type: "actor", actorId: "user-" + i },
              resource: { type: "member", id: i % 2 ? "local-" + i : "foreign-" + i }
            })
          )
        );
      }
      expect(store.securityAuditEvents).toEqual([]);
      const url = "/api/v1/security/audit?type=auth.role.changed&projectId=";
      expect((await app.inject({ url: url + other.id, headers })).statusCode).toBe(403);
      expect(list).not.toHaveBeenCalled();
      const seen = new Set<string>();
      for (let offset = 0; offset < 6; offset += 2) {
        const read = await app.inject({
          url: url + project.id + "&limit=2&cursor=" + offset,
          headers
        });
        expect(read.statusCode).toBe(200);
        expect(list).toHaveBeenLastCalledWith(project.id);
        expect(read.body).not.toContain("foreign-");
        expect(read.json().page.total).toBe(6);
        expect(read.json().summary.byType).toMatchObject({
          "milestone.created": 1,
          "test-inventory.created": 1
        });
        for (const event of read.json().items) {
          expect(event.projectId).toBe(project.id);
          seen.add(event.resource.id);
        }
      }
      expect(seen).toEqual(
        new Set(["reviewer", "local-1", "local-3", "local-5", "local-7", "local-9"])
      );
      list.mockRejectedValueOnce(new Error("private database diagnostic"));
      const failed = await app.inject({ url: url + project.id, headers });
      expect(failed.statusCode).toBe(500);
      expect(failed.body).not.toContain("private database diagnostic");
      list.mockClear();
    } finally {
      await app.close();
    }
  }
});

it("appends once to an audit log larger than the JavaScript argument limit", async () => {
  const store = createAppStore();
  const event = createSecurityAuditEvent({
    projectId: project.id,
    occurredAt: project.createdAt,
    type: "auth.role.changed",
    outcome: "allowed",
    actor: { type: "actor", actorId: "owner" }
  });
  const count = 131_072;
  for (let i = 0; i < count; i++) store.securityAuditEvents.push({ ...event, id: "history-" + i });
  await appendStoreSecurityAuditEvents(store, [event, event]);
  expect(store.securityAuditEvents.length).toBe(count + 1);
  expect(store.securityAuditEvents.at(-1)?.id).toBe(event.id);
  await expect(
    appendStoreSecurityAuditEvents(store, [{ ...event, fingerprint: "conflict" }])
  ).rejects.toThrow("append-only");
  expect(store.securityAuditEvents.length).toBe(count + 1);
});
