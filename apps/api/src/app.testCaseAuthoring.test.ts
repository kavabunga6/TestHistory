import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiApp } from "./app.js";
import { createProject, createProjectLaunch } from "./appTestHelpers.js";
import { removeLaunchRecords } from "./routes/launchDeletion.js";
import { createAppStore } from "./store.js";

const cases = "/api/v1/test-cases";
let app: FastifyInstance;
let projectId: string;
let store: ReturnType<typeof createAppStore>;

beforeEach(async () => {
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
});

afterEach(async () => {
  await app.close();
});

async function createCase(fields: Record<string, unknown> = {}) {
  const response = await app.inject({
    method: "POST",
    url: cases,
    payload: { projectId, name: "  Login flow  ", ...fields }
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

async function patchCase(id: string, fields: Record<string, unknown>, scope = projectId) {
  return app.inject({
    method: "PATCH",
    url: `${cases}/${id}?projectId=${scope}`,
    payload: fields
  });
}

async function read(path: string, scope = projectId) {
  const response = await app.inject({
    method: "GET",
    url: `${cases}${path}${path.includes("?") ? "&" : "?"}projectId=${scope}`
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

async function uploadCase(scope: string, uuid: string, testCaseId = "login") {
  const launch = await createProjectLaunch(app, scope, uuid);
  const upload = await app.inject({
    method: "POST",
    url: `/api/v1/launches/${launch.id}/results/json`,
    payload: {
      files: [
        {
          path: `${uuid}-result.json`,
          content: JSON.stringify({
            uuid,
            testCaseId,
            name: uuid,
            status: "failed",
            description: "From result",
            labels: [
              { name: "tag", value: uuid },
              { name: "owner", value: uuid }
            ]
          })
        }
      ]
    }
  });
  expect(upload.statusCode).toBe(200);
  return launch;
}

async function importCase(scope: string, uuid: string) {
  const launch = await uploadCase(scope, uuid);
  const close = await app.inject({ method: "POST", url: `/api/v1/launches/${launch.id}/close` });
  expect(close.statusCode).toBe(200);
  return launch;
}

describe("test case authoring", () => {
  it("keeps all nine case properties distinct from the automation link and project members", async () => {
    await importCase(projectId, "first");
    const caseProperties = {
      section: "Корзина",
      template: "checklist",
      type: "Regression",
      priority: "critical",
      assignee: "Алексей",
      estimate: "1h 30m",
      references: ["ABC-123", "https://example.test/feature"],
      automationType: "Playwright",
      automationStatus: "planned"
    };
    const draft = await createCase({ caseProperties, members: ["QA"] });
    expect(draft.caseProperties).toEqual(caseProperties);
    expect(draft).not.toHaveProperty("automationId");
    for (const q of ["корзина", "АЛЕКСЕЙ", "abc-123"]) {
      const { items } = await read(`?view=current&q=${encodeURIComponent(q)}`);
      expect(items).toMatchObject([{ id: draft.id, testCase: { caseProperties } }]);
    }
    const edit = await patchCase(draft.id, { automationId: "login", workflowStatus: "archived" });
    expect(edit.json().caseProperties).toEqual(caseProperties);
    expect((await read("?view=archived")).items[0].testCase.caseProperties).toEqual(caseProperties);
    expect((await read(`/${draft.id}`)).testCase.caseProperties).toEqual(caseProperties);
    expect((await read("/login")).testCase).not.toHaveProperty("caseProperties");
    const replace = await patchCase(draft.id, { caseProperties: { template: "text" } });
    expect(replace.json().caseProperties).toEqual({ template: "text" });
    const clear = await patchCase(draft.id, { caseProperties: {} });
    expect(clear.json()).not.toHaveProperty("caseProperties");
    const detail = await read(`/${draft.id}`);
    expect(detail.testCase).not.toHaveProperty("caseProperties");
    expect(detail.testCase).toMatchObject({ automationId: "login", members: ["QA"] });
  });

  it("retains properties across reimports and never copies them to a linked case", async () => {
    await importCase(projectId, "first");
    const caseProperties = { priority: "low", automationStatus: "in_progress", assignee: "QA" };
    expect((await patchCase("login", { caseProperties })).statusCode).toBe(200);
    const manual = await createCase({ automationId: "login" });
    await importCase(projectId, "second");
    expect((await read("/login")).testCase).toMatchObject({ caseProperties, members: ["second"] });
    expect((await read(`/${manual.id}`)).testCase).not.toHaveProperty("caseProperties");
  });

  it("rejects malformed property replacements atomically instead of coercing or stripping them", async () => {
    const draft = await createCase({ caseProperties: { type: "Smoke" } });
    const invalid = await app.inject({
      method: "POST",
      url: cases,
      payload: { projectId, name: "Invalid", caseProperties: { typo: true } }
    });
    expect(invalid.statusCode).toBe(400);
    for (const caseProperties of [
      null,
      [],
      "value",
      { typo: "x" },
      { section: "" },
      { type: " " },
      { section: "x".repeat(201) },
      { template: "free" },
      { type: "x".repeat(101) },
      { priority: "urgent" },
      { assignee: "x".repeat(201) },
      { estimate: "x".repeat(61) },
      { estimate: 5 },
      { references: [2] },
      { references: "ABC-123" },
      { references: Array(51).fill("a") },
      { references: ["x".repeat(1001)] },
      { references: [" "] },
      { automationType: "x".repeat(101) },
      { automationStatus: "done" },
      { section: "x\0y" }
    ]) {
      const edit = await patchCase(draft.id, { name: "Invalid", caseProperties });
      expect(edit.statusCode, JSON.stringify(caseProperties)).toBe(400);
    }
    expect((await read("")).items).toMatchObject([
      { name: draft.name, testCase: { caseProperties: { type: "Smoke" } } }
    ]);
  });

  it("creates, edits, archives and restores a draft in a project with no launches", async () => {
    const draft = await createCase({ tags: ["auth", "auth"], members: ["QA"], scenario: "Run" });
    expect(draft).toMatchObject({
      projectId,
      name: "Login flow",
      manual: true,
      tags: ["auth"],
      workflowStatus: "draft"
    });
    const detail = await read(`/${draft.id}`);
    expect(detail).toMatchObject({
      id: draft.id,
      name: draft.name,
      totalResults: 0,
      lastStatus: "unknown",
      history: [],
      testCase: draft
    });
    expect(await read(`/${draft.id}/history`)).toMatchObject({ totalPoints: 0, points: [] });
    expect((await read("?view=manual&q=qa")).items).toHaveLength(1);
    expect((await read("?view=automated")).items).toEqual([]);
    const update = await patchCase(draft.id, {
      name: "Updated",
      scenario: "Open",
      expectedResult: "Ready",
      workflowStatus: "active"
    });
    expect(update.statusCode).toBe(200);
    expect((await read("?view=current&q=updated")).items[0].name).toBe("Updated");
    expect(await read(`/${draft.id}`)).toMatchObject({
      name: "Updated",
      testCase: { scenario: "Open", expectedResult: "Ready" }
    });
    for (const workflowStatus of ["deprecated", "archived"]) {
      expect((await patchCase(draft.id, { workflowStatus })).statusCode).toBe(200);
      expect((await read("?view=current")).page.total).toBe(0);
      expect((await read("?view=manual")).page.total).toBe(0);
      expect((await read("?view=archived")).page.total).toBe(1);
      expect((await read("")).page.total).toBe(1);
    }
    await patchCase(draft.id, { workflowStatus: "active" });
    expect((await read("?view=current")).page.total).toBe(1);
  });

  it("links runs bidirectionally and unlinks without changing automation evidence", async () => {
    const launch = await importCase(projectId, "result-login");
    const draft = await createCase({ automationId: "login", scenario: "Manual steps" });
    const point = { launchId: launch.id, resultUuid: "result-login", status: "failed" };
    expect(await read(`/${draft.id}`)).toMatchObject({
      id: draft.id,
      name: draft.name,
      totalResults: 1,
      lastStatus: "failed",
      history: [point],
      automation: { id: "login", name: "result-login", workflowStatus: "active" },
      testCase: { manual: true, automationId: "login", scenario: "Manual steps" }
    });
    expect(await read(`/${draft.id}/history`)).toMatchObject({
      testCaseId: draft.id,
      points: [point]
    });
    expect((await read("?view=manual")).page.total).toBe(0);
    expect((await read("?view=automated&limit=1")).page.total).toBe(2);
    expect((await read("?view=automation-targets")).items).toMatchObject([{ id: "login" }]);
    expect((await read("/login")).linkedCases).toEqual([
      { id: draft.id, name: draft.name, workflowStatus: "draft" }
    ]);
    expect((await patchCase(draft.id, { automationId: "" })).statusCode).toBe(200);
    expect(await read(`/${draft.id}`)).toMatchObject({ history: [], totalResults: 0 });
    expect(await read(`/${draft.id}`)).not.toHaveProperty("automation");
    expect(await read("/login")).toMatchObject({ linkedCases: [], history: [point] });
    expect((await patchCase(draft.id, { automationId: "login" })).statusCode).toBe(200);
    expect((await read(`/${draft.id}/history`)).points).toMatchObject([point]);
  });

  it("preserves structured actions, step expectations and the pre-archive draft status", async () => {
    const manualSteps = [
      { action: "Enter account", expected: "Account found" },
      { action: "Sign in", expected: "Profile" }
    ];
    const draft = await createCase({
      precondition: "Account exists",
      manualSteps,
      description: "Login",
      expectedResult: "Profile"
    });
    expect(draft).toMatchObject({
      precondition: "Account exists",
      manualSteps,
      scenario: "Enter account\nSign in"
    });
    const archive = await patchCase(draft.id, { workflowStatus: "archived" });
    expect(archive.json()).toMatchObject({ previousWorkflowStatus: "draft" });
    const compact = (await read("?view=archived")).items[0].testCase;
    expect(compact.previousWorkflowStatus).toBe("draft");
    for (const field of [
      "historyVersions",
      "manualSteps",
      "description",
      "precondition",
      "scenario",
      "expectedResult"
    ]) {
      expect(compact).not.toHaveProperty(field);
    }
    expect((await read("")).items[0].testCase).toMatchObject({ manualSteps, historyVersions: [] });
    expect((await read(`/${draft.id}`)).testCase).toMatchObject({
      precondition: "Account exists",
      manualSteps,
      previousWorkflowStatus: "draft"
    });
    const restore = await patchCase(draft.id, {
      workflowStatus: archive.json().previousWorkflowStatus
    });
    expect(restore.json()).not.toHaveProperty("previousWorkflowStatus");
    const reordered = await patchCase(draft.id, {
      manualSteps: manualSteps.slice().reverse(),
      scenario: "stale"
    });
    expect(reordered.json().scenario).toBe("Sign in\nEnter account");
    const legacy = await patchCase(draft.id, { scenario: "Legacy text" });
    expect(legacy.json()).not.toHaveProperty("manualSteps");
    expect((await read(`/${draft.id}`)).testCase).toMatchObject({
      workflowStatus: "draft",
      scenario: "Legacy text"
    });
    const invalid = await patchCase(draft.id, { manualSteps: [{ action: "   ", expected: "" }] });
    expect(invalid.statusCode).toBe(400);
  });

  it("reports case write access independently of project settings access", async () => {
    const membership = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${projectId}/settings/access`,
      headers: {
        "x-testhistory-actor-id": "project-owner",
        "x-testhistory-project-scope": projectId,
        "x-testhistory-scopes": "settings:write"
      },
      payload: {
        memberships: ["owner", "editor", "viewer"].map((role) => ({
          id: "membership-" + role,
          subject: "project-" + role,
          displayName: role,
          role,
          status: "active",
          source: "manual",
          createdAt: "2026-06-03T00:00:00.000Z",
          updatedAt: "2026-06-03T00:00:00.000Z"
        }))
      }
    });
    expect(membership.statusCode).toBe(200);
    for (const [role, writeScope, canWrite] of [
      ["viewer", true, false],
      ["editor", false, false],
      ["editor", true, true]
    ] as const) {
      const headers = {
        "x-testhistory-actor-id": "project-" + role,
        "x-testhistory-project-scope": projectId,
        "x-testhistory-scopes": writeScope ? "test-cases:read,test-cases:write" : "test-cases:read"
      };
      const list = await app.inject({
        method: "GET",
        url: `${cases}?projectId=${projectId}`,
        headers
      });
      expect(list.statusCode).toBe(200);
      expect(list.json().canWrite).toBe(canWrite);
      const write = await app.inject({
        method: "POST",
        url: cases,
        headers,
        payload: { projectId, name: role }
      });
      expect(write.statusCode).toBe(canWrite ? 201 : 403);
    }
  });

  it("allows edits on an existing result before its first launch closes", async () => {
    const launch = await uploadCase(projectId, "pending");
    const unknown = await patchCase("unknown", { name: "Do not create" });
    expect(unknown.statusCode).toBe(404);
    const patch = await patchCase("login", { name: "My name", description: "My description" });
    expect(patch.statusCode).toBe(200);
    const close = await app.inject({ method: "POST", url: `/api/v1/launches/${launch.id}/close` });
    expect(close.statusCode).toBe(200);
    expect(await read("/login")).toMatchObject({
      name: "My name",
      totalResults: 1,
      testCase: {
        description: "My description",
        tags: ["pending"],
        historyVersions: [{ resultUuid: "pending" }]
      }
    });
  });

  it("isolates projects, rejects invalid links and preserves user edits across imports", async () => {
    const other = (await createProject(app)).id;
    await importCase(projectId, "initial");
    await patchCase("login", { name: "Kept", description: "Keep it", tags: [], scenario: "Step" });
    const draft = await createCase({ automationId: "login" });
    const second = await createCase({ projectId: other });
    expect((await patchCase(second.id, { automationId: "login" }, other)).statusCode).toBe(400);
    expect((await patchCase("login", { name: "Wrong" }, other)).statusCode).toBe(404);
    expect((await patchCase("login", { automationId: "login" })).statusCode).toBe(400);
    expect((await patchCase(draft.id, { automationId: draft.id })).statusCode).toBe(400);
    await importCase(other, "unrelated");
    await importCase(projectId, "next");
    const detail = await read("/login");
    expect(detail).toMatchObject({
      name: "Kept",
      totalResults: 2,
      testCase: { description: "Keep it", tags: [], members: ["next"], scenario: "Step" }
    });
    const otherDetail = await read("/login", other);
    expect(otherDetail).toMatchObject({
      name: "unrelated",
      totalResults: 1,
      linkedCases: [],
      canEdit: false
    });
    expect(otherDetail).not.toHaveProperty("testCase");
    expect((await read(`/${draft.id}/history`)).totalPoints).toBe(2);
    expect(
      (await app.inject({ method: "GET", url: `${cases}/${draft.id}?projectId=${other}` }))
        .statusCode
    ).toBe(404);
  });

  it("requires nonblank names, valid targets and project write access", async () => {
    for (const fields of [{ name: "  " }, { automationId: "missing" }]) {
      const response = await app.inject({
        method: "POST",
        url: cases,
        payload: { projectId, name: "Login", ...fields }
      });
      expect(response.statusCode).toBe(400);
    }
    const denied = await app.inject({
      method: "POST",
      url: cases,
      payload: { projectId, name: "Forbidden" },
      headers: {
        "x-testhistory-actor-id": "viewer",
        "x-testhistory-project-scope": projectId,
        "x-testhistory-scopes": "test-cases:read"
      }
    });
    expect(denied.statusCode).toBe(403);
    expect(store.testCases.size).toBe(0);
  });

  it("saves to PostgreSQL before publishing either a new case or a patch", async () => {
    store.driver = "postgres";
    const save = vi.spyOn(store.repositories.testCases, "save").mockResolvedValue(undefined);
    const draft = await createCase();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: draft.id, manual: true }));
    save.mockRejectedValueOnce(new Error("storage unavailable"));
    expect((await patchCase(draft.id, { name: "Unsaved" })).statusCode).toBe(500);
    expect(store.testCases.get(draft.id)?.name).toBe(draft.name);
  });

  it("compares the linked automation's attempts only in the authorized project", async () => {
    await importCase(projectId, "first");
    await importCase(projectId, "second");
    const draft = await createCase({ automationId: "login" });
    const other = (await createProject(app)).id;
    const compare = (scope: string, projectScope: string) =>
      app.inject({
        method: "GET",
        url: `${cases}/${draft.id}/history/compare?projectId=${scope}&baseResultUuid=first&targetResultUuid=second`,
        headers: {
          "x-testhistory-actor-id": "project-owner",
          "x-testhistory-project-scope": projectScope,
          "x-testhistory-scopes": "test-cases:read"
        }
      });
    const result = await compare(projectId, projectId);
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({
      testCaseId: draft.id,
      projectId,
      base: { resultUuid: "first" },
      target: { resultUuid: "second" }
    });
    expect((await compare(projectId, other)).statusCode).toBe(403);
    expect((await compare(other, other)).statusCode).toBe(404);
    await patchCase(draft.id, { automationId: "" });
    expect((await compare(projectId, projectId)).statusCode).toBe(404);
  });

  it("retains edited and archived cases after the final launch is removed", async () => {
    const launch = await importCase(projectId, "only");
    await patchCase("login", { precondition: "Account created" });
    const manual = await createCase({ automationId: "login" });
    await removeLaunchRecords(store, launch.id);
    expect((await read("?view=current&q=login")).page.total).toBe(2);
    expect((await read("/login")).testCase.precondition).toBe("Account created");
    expect(await read(`/${manual.id}`)).toMatchObject({
      history: [],
      totalResults: 0,
      automation: { id: "login" }
    });
    await patchCase("login", { workflowStatus: "archived" });
    expect((await read("?view=archived")).items).toMatchObject([{ id: "login", totalResults: 0 }]);
  });

  it("serializes concurrent edits while a PostgreSQL save is pending", async () => {
    const draft = await createCase();
    store.driver = "postgres";
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const save = vi
      .spyOn(store.repositories.testCases, "save")
      .mockResolvedValue(undefined)
      .mockImplementationOnce(() => blocked);
    const first = patchCase(draft.id, { name: "First" });
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const second = patchCase(draft.id, { description: "Second" });
    await new Promise((resolve) => setImmediate(resolve));
    release();
    expect((await first).statusCode).toBe(200);
    expect((await second).statusCode).toBe(200);
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "First", description: "Second" })
    );
    expect(store.testCases.get(draft.id)).toMatchObject({ name: "First", description: "Second" });
  });

  it("supports long Unicode automation identities on detail, history and edit routes", async () => {
    const automationId = "mobile." + "ДлинноеИмяНабора.".repeat(9) + "ВходПоПочте";
    const launch = await uploadCase(projectId, "unicode", automationId);
    const draft = await createCase({ automationId });
    const path = encodeURIComponent(automationId);
    expect(await read(`/${path}`)).toMatchObject({
      id: automationId,
      linkedCases: [{ id: draft.id }]
    });
    expect((await read(`/${path}/history`)).points).toMatchObject([{ launchId: launch.id }]);
    expect((await patchCase(path, { name: "Проверка входа" })).statusCode).toBe(200);
    expect((await read(`/${draft.id}`)).automation).toMatchObject({
      id: automationId,
      name: "Проверка входа"
    });
  });

  it.each(["/api/v1/launches", "/api/rs/launch"])(
    "keeps both a pending case edit and import metadata while closing through %s",
    async (base) => {
      await importCase(projectId, "older");
      const launch = await uploadCase(projectId, "newer");
      store.driver = "postgres";
      let release!: () => void;
      const blocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      const save = vi
        .spyOn(store.repositories.testCases, "save")
        .mockResolvedValue(undefined)
        .mockImplementationOnce(() => blocked);
      const patch = patchCase("login", { name: "Edited login" });
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      const close = app
        .inject({ method: "POST", url: base + "/" + launch.id + "/close" })
        .then((response) => response);
      await new Promise((resolve) => setImmediate(resolve));
      release();
      const saved = await patch;
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({ name: "Edited login", members: ["older"] });
      expect((await close).statusCode).toBe(200);
      const final = { name: "Edited login", members: ["newer"] };
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining(final));
      expect(store.testCases.get("login")).toMatchObject(final);
      expect(
        (await patchCase("login", { expectedUpdatedAt: saved.json().updatedAt, name: "Stale" }))
          .statusCode
      ).toBe(409);
    }
  );

  it("uses start time and UUID for the final attempt regardless of upload order", async () => {
    const launch = await createProjectLaunch(app, projectId, "Retries");
    const attempts = [
      { uuid: "last-z", start: 200, status: "passed" },
      { uuid: "last-a", start: 200, status: "broken" },
      { uuid: "first", start: 100, status: "failed" }
    ];
    const upload = await app.inject({
      method: "POST",
      url: `/api/v1/launches/${launch.id}/results/json`,
      payload: {
        files: attempts.map((result) => ({
          path: result.uuid + "-result.json",
          content: JSON.stringify({
            ...result,
            stop: result.start + 1,
            testCaseId: "login",
            name: "Login"
          })
        }))
      }
    });
    expect(upload.statusCode).toBe(200);
    const draft = await createCase({ automationId: "login" });
    expect((await read("?view=automated")).items).toMatchObject([
      { lastStatus: "passed", totalResults: 3 },
      { lastStatus: "passed", totalResults: 3 }
    ]);
    expect((await read(`/${draft.id}/history`)).points).toMatchObject([
      { resultUuid: "first", attemptNumber: 1 },
      { resultUuid: "last-a", attemptNumber: 2 },
      { resultUuid: "last-z", attemptNumber: 3, status: "passed" }
    ]);
  });

  it.each([true, false])(
    "respects the CI token's explicit case-write scope (%s)",
    async (write) => {
      const draft = await createCase();
      const token = await app.inject({
        method: "POST",
        url: `/api/v1/projects/${projectId}/settings/access/tokens`,
        headers: {
          "x-testhistory-actor-id": "project-owner",
          "x-testhistory-project-scope": projectId,
          "x-testhistory-scopes": "settings:write"
        },
        payload: {
          name: "Case test",
          ownerSubject: "ci",
          scopes: ["uploads:write", "test-cases:read", ...(write ? ["test-cases:write"] : [])]
        }
      });
      expect(token.statusCode).toBe(201);
      const headers = { authorization: `Bearer ${token.json().secret}` };
      const list = await app.inject({
        method: "GET",
        url: `${cases}?projectId=${projectId}`,
        headers
      });
      expect(list.json().canWrite).toBe(write);
      const create = await app.inject({
        method: "POST",
        url: cases,
        headers,
        payload: { projectId, name: "CI" }
      });
      expect(create.statusCode).toBe(write ? 201 : 403);
      const patch = await app.inject({
        method: "PATCH",
        url: `${cases}/${draft.id}?projectId=${projectId}`,
        headers,
        payload: { name: "CI edit" }
      });
      expect(patch.statusCode).toBe(write ? 200 : 403);
      expect(store.testCases.get(draft.id)?.name).toBe(write ? "CI edit" : draft.name);
    }
  );

  it.each(["/api/v1/launches", "/api/rs/launch"])(
    "only persists automated cases and versions touched by %s close",
    async (prefix) => {
      await importCase(projectId, "first");
      await createCase({ automationId: "login" });
      const unrelated = await uploadCase(projectId, "other", "other-case");
      await app.inject({ method: "POST", url: `/api/v1/launches/${unrelated.id}/close` });
      const pending = await uploadCase(projectId, "next");
      store.driver = "postgres";
      vi.spyOn(store.repositories.launches, "save").mockResolvedValue(undefined);
      const save = vi.spyOn(store.repositories.testCases, "save").mockResolvedValue(undefined);
      const versions = vi
        .spyOn(store.repositories.testCaseHistory, "saveMany")
        .mockResolvedValue(undefined);
      const response = await app.inject({
        method: "POST",
        url: `${prefix}/${pending.id}/close`
      });
      expect(response.statusCode).toBe(200);
      expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "login" }));
      expect(versions).toHaveBeenCalledExactlyOnceWith([
        expect.objectContaining({ launchId: pending.id, resultUuid: "next" })
      ]);
    }
  );
});
