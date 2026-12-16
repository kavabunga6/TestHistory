import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";

let app: FastifyInstance;
let projectId: string;
let store: ReturnType<typeof createAppStore>;
const manualSteps = [{ action: "Sign in", expected: "Welcome" }];
const entry = { kind: "step", name: "Login", content: { manualSteps } };
const base = (id = projectId) => "/api/v1/projects/" + id;
const cases = "/api/v1/test-cases";
const revisions = (id: string) => base() + "/test-cases/" + id + "/revisions";
beforeEach(async () => {
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
});
afterEach(async () => app.close());

async function send(
  method: "GET" | "PATCH" | "POST",
  url: string,
  payload?: Record<string, unknown>,
  status = method === "POST" ? 201 : 200,
  headers: Record<string, string> = {}
) {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}), headers });
  expect(res.statusCode, res.body).toBe(status);
  return res.json();
}

describe("case library and history", () => {
  it("keeps admin sessions authorized without granting TMS access to personal profile tokens", async () => {
    const login = await send(
      "POST",
      "/api/v1/auth/login",
      { email: "admin", password: "admin" },
      200
    );
    const session = { authorization: "Bearer " + login.session.token };
    const personal = await send(
      "POST",
      "/api/v1/auth/tokens",
      { name: "Profile", scopes: ["profile:read"] },
      201,
      session
    );
    const token = { authorization: "Bearer " + personal.secret };
    const body = { projectId, name: "Order" };
    const created = await send("POST", cases, body, 201, session);
    expect(
      (await send("GET", cases + "?projectId=" + projectId, undefined, 200, session)).canWrite
    ).toBe(true);
    for (const path of [
      cases + "?projectId=" + projectId,
      revisions(created.id),
      base() + "/test-plans",
      base() + "/test-runs",
      base() + "/case-library"
    ]) {
      const denied = await send("GET", path, undefined, 403, token);
      expect(denied.requiredScopes).toEqual(["test-cases:read"]);
    }
    expect((await send("POST", cases, body, 403, token)).requiredScopes).toEqual([
      "test-cases:write"
    ]);
    await send("POST", base() + "/case-library", entry, 403, token);
    expect(store.testCases.size).toBe(1);
    expect(store.caseLibrary.size).toBe(0);
  });

  it("preserves independent edits to the same reusable step while a save is pending", async () => {
    const path = base() + "/case-library";
    const { id } = await send("POST", path, entry);
    const repo = store.repositories.caseAuthoring;
    const save = repo.saveLibrary;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = vi.spyOn(repo, "saveLibrary").mockImplementationOnce(async (item) => {
      await pending;
      await save(item);
    });
    const first = send("PATCH", path + "/" + id, { name: "Renamed" });
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
    const second = send("PATCH", path + "/" + id, { archived: true });
    await new Promise((resolve) => setImmediate(resolve));
    release();
    await Promise.all([first, second]);
    expect((await send("GET", path)).items).toMatchObject([{ name: "Renamed", archived: true }]);
  });

  it("rolls back library changes if the file snapshot fails", async () => {
    const path = base() + "/case-library";
    const item = await send("POST", path, entry);
    store.flushPersistence = () => {
      throw new Error("Cannot flush");
    };
    await send("PATCH", path + "/" + item.id, { archived: true }, 500);
    await send("POST", path, { ...entry, name: "Temporary" }, 500);
    expect((await send("GET", path)).items).toEqual([item]);
  });

  it("rejects malformed replacement content before any fields are stripped or coerced", async () => {
    const library = base() + "/case-library";
    const content = { manualSteps, caseProperties: { section: "Pay" } };
    const item = await send("POST", library, { kind: "template", name: "Checkout", content });
    const record = await send("POST", cases, { projectId, name: "Checkout", ...content });
    const path = cases + "/" + record.id + "?projectId=" + projectId;
    for (const invalid of [
      { manualSteps: manualSteps[0] },
      { manualSteps: [{ action: "Pay", expected: null }] },
      { manualSteps: [{ action: "Pay", expected: "ok", typo: true }] },
      { description: "bad\u0000text" },
      { caseProperties: { sectoin: "Typo" } },
      { customFields: { region: false } },
      { tags: "smoke" }
    ]) {
      await send("PATCH", path, invalid, 400);
      await send("PATCH", library + "/" + item.id, { content: { ...content, ...invalid } }, 400);
    }
    await send("PATCH", library + "/" + item.id, { content: { ...content, unknown: "lost" } }, 400);
    expect((await send("GET", library)).items).toEqual([item]);
    expect((await send("GET", path)).testCase).toMatchObject(content);
    expect((await send("GET", revisions(record.id))).items).toHaveLength(1);
  });

  it("copies structured content, separates projects, validates and archives library items", async () => {
    const path = base() + "/case-library";
    const other = base((await createProject(app)).id) + "/case-library";
    const item = await send("POST", path, entry);
    expect(item).toMatchObject({ ...entry, projectId, archived: false });
    await send("POST", path, { ...entry, content: { manualSteps: [] } }, 400);
    await send(
      "POST",
      path,
      { ...entry, content: { manualSteps: [...manualSteps, ...manualSteps] } },
      400
    );
    const template = {
      kind: "template",
      name: "Smoke",
      content: {
        manualSteps,
        description: "Check",
        tags: ["new"],
        caseProperties: { type: "Smoke" }
      }
    };
    expect(await send("POST", path, template)).toMatchObject(template);
    expect((await send("GET", other)).items).toEqual([]);
    await send("PATCH", other + "/" + item.id, { archived: true }, 404);
    expect(
      await send("PATCH", path + "/" + item.id, { archived: true, name: "Login 2" })
    ).toMatchObject({ name: "Login 2", archived: true });
    await send("PATCH", path + "/" + item.id, { archived: false });
    expect((await send("GET", path)).items).toHaveLength(2);
    const headers = {
      "x-testhistory-actor-id": "project-owner",
      "x-testhistory-project-scope": projectId,
      "x-testhistory-scopes": "test-cases:read"
    };
    expect((await send("GET", path, undefined, 200, headers)).canWrite).toBe(false);
    await send("POST", path, entry, 403, headers);
    await send("GET", revisions("case"), undefined, 403, {
      ...headers,
      "x-testhistory-scopes": "projects:read"
    });
  });
  it("saves immutable revisions, rejects stale edits, and excludes file bytes and runtime results", async () => {
    const created = await send("POST", cases, {
      projectId,
      name: "A",
      manualSteps,
      caseFiles: [{ name: "a.txt", mediaType: "text/plain", base64: "YWJj", stepIndex: 0 }]
    });
    const path = cases + "/" + created.id + "?projectId=" + projectId;
    const update = { expectedUpdatedAt: created.updatedAt, name: "B" };
    await send("PATCH", path, update);
    await send("PATCH", path, update, 409);
    await send("PATCH", path, { name: "B" });
    await send("PATCH", path, { workflowStatus: "archived" });
    await send("PATCH", path, { workflowStatus: "active" });
    const list = revisions(created.id);
    const { items } = await send("GET", list);
    expect(items.map((item: { action: string }) => item.action)).toEqual([
      "restored",
      "archived",
      "edited",
      "created"
    ]);
    expect(items[2].fields).toEqual(["name"]);
    expect(items[3]).not.toHaveProperty("snapshot");
    const { snapshot } = await send("GET", list + "/" + items[3].id);
    expect(snapshot).toMatchObject({ name: "A", caseFiles: [{ stepIndex: 0, name: "a.txt" }] });
    expect(JSON.stringify(snapshot)).not.toContain("YWJj");
    expect(snapshot).not.toHaveProperty("historyVersions");
    await send("GET", revisions("other") + "/" + items[3].id, undefined, 404);
  });
  it("keeps a baseline on the first edit of a legacy record", async () => {
    store.testCases.set("old", newTestCaseRecord(projectId, "old", { name: "Imported" }));
    await send("PATCH", cases + "/old?projectId=" + projectId, { name: "Updated" });
    const { items } = await send("GET", revisions("old"));
    expect(items).toMatchObject([{ action: "edited" }, { action: "initial" }]);
    expect((await send("GET", revisions("old") + "/" + items[1].id)).snapshot.name).toBe(
      "Imported"
    );
  });
});
