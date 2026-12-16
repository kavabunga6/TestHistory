import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { tmsMcpRoutes } from "@testhistory/contracts";
import { createApiApp } from "../../api/src/app.ts";
import { createProject, createProjectLaunch } from "../../api/src/appTestHelpers.ts";
import { handle } from "./server.ts";

let app;
let projectId;
let origin;
let requestId = 0;

async function issueToken(scopes) {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/projects/" + projectId + "/settings/access/tokens",
    headers: {
      "x-testhistory-actor-id": "project-owner",
      "x-testhistory-project-scope": projectId,
      "x-testhistory-scopes": "settings:read settings:write"
    },
    payload: { name: "MCP fixture", ownerSubject: "svc-ci", scopes }
  });
  expect(response.statusCode).toBe(201);
  return response.json().secret;
}

async function call(name, args = {}) {
  const id = ++requestId;
  const response = await handle({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "testhistory." + name, arguments: { projectId, ...args } }
  });
  expect(response.id).toBe(id);
  expect(response.error, name).toBeUndefined();
  return JSON.parse(response.result.content[0].text);
}

beforeAll(async () => {
  app = await createApiApp();
  origin = await app.listen({ host: "127.0.0.1", port: 0 });
  projectId = (await createProject(app)).id;
  vi.stubEnv("TESTHISTORY_API_URL", origin);
  vi.stubEnv(
    "TESTHISTORY_MCP_API_TOKEN",
    await issueToken(["test-cases:read", "test-cases:write", "settings:read", "settings:write"])
  );
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
});

describe("TMS tools over the real REST routes", () => {
  it("advertises the same TMS tools and scopes in the manifest, tools/list and discovery", async () => {
    const manifest = (await app.inject({ method: "GET", url: "/api/v1/mcp/manifest" })).json();
    const discovery = await call("discovery");
    const list = await handle({ method: "tools/list", id: 2 });
    for (const [name, [method, path, ...requiredScopes]] of Object.entries(tmsMcpRoutes)) {
      const capability = expect.objectContaining({
        name,
        requiredScopes,
        projectScoped: true,
        restParity: { method, path }
      });
      expect(manifest.tools).toContain(name);
      expect(manifest.auth.capabilities).toContainEqual(capability);
      expect(discovery.auth.capabilities).toContainEqual(capability);
      expect(list.result.tools).toContainEqual(
        expect.objectContaining({
          name,
          inputSchema: expect.objectContaining({ additionalProperties: false })
        })
      );
    }
  });

  it("passes explicitly supplied attachments and preserves IDs across step moves without echoing bytes", async () => {
    const manualSteps = [
      { action: "Open", expected: "Ready" },
      { action: "Close", expected: "Done" }
    ];
    const file = { name: "sample.txt", mediaType: "text/plain", base64: "YWJj", stepIndex: 0 };
    const record = await call("test-case.create", {
      name: "Step files",
      manualSteps,
      caseFiles: [file],
      confirm: true
    });
    expect(record.caseFiles).toMatchObject([{ name: file.name, size: 3, stepIndex: 0 }]);
    expect(JSON.stringify(record)).not.toContain(file.base64);
    const id = record.caseFiles[0].id,
      testCaseId = record.id;
    await call("test-case.update", {
      testCaseId,
      caseFiles: [{ id, stepIndex: 1 }],
      manualSteps: [...manualSteps].reverse(),
      confirm: true
    });
    expect((await call("test-case.get", { testCaseId })).caseFiles).toMatchObject([
      { id, stepIndex: 1 }
    ]);
    expect(
      (await call("test-case.update", { testCaseId, caseFiles: [], confirm: true })).caseFiles
    ).toEqual([]);
  });

  it("creates, edits, queries, archives and restores a case without losing steps", async () => {
    const manualSteps = [{ action: "Ввести адрес", expected: "Появится город" }];
    const record = await call("test-case.create", {
      name: "Checkout",
      manualSteps,
      caseProperties: { priority: "high" },
      customFields: { region: "US" }
    });
    expect(record).toMatchObject({
      name: "Checkout",
      workflowStatus: "draft",
      manualSteps,
      manual: true
    });
    const testCaseId = record.id;
    expect(
      await call("test-case.update", { testCaseId, name: "Order", workflowStatus: "active" })
    ).toMatchObject({ manualSteps, name: "Order" });
    expect(await call("test-case.get", { testCaseId })).toMatchObject({
      id: testCaseId,
      testCase: { manualSteps, customFields: { region: "US" } }
    });
    expect(await call("test-cases.find", { q: "order", thql: 'priority = "high"' })).toMatchObject({
      items: [{ id: testCaseId }]
    });
    expect(await call("test-cases.find", { q: "order", thql: 'priority = "low"' })).toMatchObject({
      items: []
    });
    expect(
      await call("test-case.update", { testCaseId, workflowStatus: "archived" })
    ).toMatchObject({ workflowStatus: "archived" });
    expect(await call("test-cases.find", { view: "archived" })).toMatchObject({
      items: [{ id: testCaseId }]
    });
    expect(await call("test-case.update", { testCaseId, workflowStatus: "active" })).toMatchObject({
      workflowStatus: "active"
    });
  });

  it("creates and archives reusable steps and templates after confirmation", async () => {
    const content = { manualSteps: [{ action: "Pay", expected: "Receipt" }] };
    const step = await call("case-library.create", {
      kind: "step",
      name: "Pay",
      content,
      confirm: true
    });
    expect(step).toMatchObject({ kind: "step", content, archived: false });
    const template = await call("case-library.create", {
      kind: "template",
      name: "Checkout",
      content: { ...content, description: "Card" },
      confirm: true
    });
    expect(template).toMatchObject({ kind: "template", content: { description: "Card" } });
    const list = await call("case-library.find", { limit: 1 });
    expect(list).toMatchObject({ canWrite: true, page: { total: 2, nextCursor: "1" } });
    expect((await call("case-library.find", { cursor: "1" })).items[0].id).not.toBe(
      list.items[0].id
    );
    expect(
      await call("case-library.update", { itemId: step.id, archived: true, confirm: true })
    ).toMatchObject({
      archived: true,
      content
    });
  });

  it("lists project folders and case revisions and guards against stale changes", async () => {
    const entry = await call("test-case.create", {
      name: "Settings",
      caseProperties: { section: "Account/Profile" }
    });
    const testCaseId = entry.id;
    expect(
      await call("test-cases.find", { folder: "Account", includeFolders: true })
    ).toMatchObject({
      items: [{ id: testCaseId }],
      folders: expect.arrayContaining([
        { path: "Account", count: 1 },
        { path: "Account/Profile", count: 1 }
      ])
    });
    const change = { testCaseId, expectedUpdatedAt: entry.updatedAt, name: "User settings" };
    expect(await call("test-case.update", change)).toMatchObject({ name: "User settings" });
    expect(await call("test-case.update", change)).toMatchObject({ status: "error", code: 409 });
    const changes = await call("test-case-revisions.find", { testCaseId, limit: 1 });
    expect(changes).toMatchObject({
      items: [{ action: "edited", fields: ["name"] }],
      page: { total: 2, nextCursor: "1" }
    });
    const revisionId = changes.items[0].id;
    expect(await call("test-case-revision.get", { testCaseId, revisionId })).toMatchObject({
      snapshot: { name: "User settings" }
    });
    expect(
      await call("test-case-revision.get", { testCaseId: "another", revisionId })
    ).toMatchObject({
      status: "error",
      code: 404
    });
  });

  it("saves, lists and explicitly removes only project test-case filters", async () => {
    const result = await call("thql-filter.create", {
      name: "Important",
      query: 'priority = "high"'
    });
    expect(result).toMatchObject({ filter: { scope: "project", projectId, entity: "testCases" } });
    const filterId = result.filter.id;
    expect(await call("thql-filters.find")).toMatchObject({ items: [{ id: filterId }] });
    expect(await call("thql-filter.delete", { filterId, confirm: true })).toMatchObject({
      kind: "thql-filter-deleted",
      filterId
    });
    expect(await call("thql-filters.find")).toMatchObject({ items: [] });
  });

  it("resolves dynamic plans at run creation, paginates snapshots and grades a frozen case", async () => {
    const selector = { thql: 'tag = "mobile"' };
    const first = await call("test-case.create", { name: "Login", tags: ["mobile"] });
    const plan = await call("test-plan.create", { name: "Mobile", selector });
    expect(plan).toMatchObject({ selector });
    const planId = plan.id;
    expect(await call("test-plan.get", { planId })).toMatchObject({ selector });
    expect(await call("test-plans.find", { status: "active" })).toMatchObject({
      items: [{ id: planId }]
    });
    expect(await call("test-plan.preview", { selector })).toMatchObject({
      items: [{ id: first.id }],
      total: 1
    });
    const second = await call("test-case.create", { name: "Logout", tags: ["mobile"] });
    const milestone = await call("milestone.create", { name: "Beta", dueDate: "2028-02-29" });
    const milestoneId = milestone.id;
    expect(await call("milestones.find")).toMatchObject({
      items: [{ id: milestoneId, dueDate: "2028-02-29" }]
    });
    const run = await call("test-run.create", {
      name: "Mobile beta",
      testPlanId: planId,
      milestoneId
    });
    expect(run).toMatchObject({ status: "open", casesPage: { total: 2 } });
    const runId = run.id;
    const fixed = { testCaseIds: [second.id] };
    expect(await call("test-plan.update", { planId, selector: fixed })).toMatchObject({
      selector: fixed
    });
    expect(await call("test-run.create", { name: "Ad hoc", selector: fixed })).toMatchObject({
      cases: [{ id: second.id }]
    });
    expect(await call("test-runs.find", { milestoneId })).toMatchObject({
      items: [{ id: runId, totalCases: 2 }]
    });
    const page = await call("test-run.get", { runId, limit: 1 });
    expect(page).toMatchObject({ casesPage: { nextCursor: "1", total: 2 } });
    const more = await call("test-run.get", { runId, limit: 1, cursor: page.casesPage.nextCursor });
    expect([page.cases[0].id, more.cases[0].id].sort()).toEqual([first.id, second.id].sort());
    const grade = { runId, caseId: first.id, result: "blocked", comment: "Pending review" };
    expect((await call("test-run.update", grade)).cases).toContainEqual(
      expect.objectContaining({ id: first.id, result: "blocked", comment: "Pending review" })
    );
    expect(await call("test-run.update", { runId, status: "closed" })).toMatchObject({
      status: "closed"
    });
    expect(await call("test-run.update", grade)).toMatchObject({ status: "error", code: 409 });
    expect(await call("test-run.update", { runId, status: "open" })).toMatchObject({
      status: "open"
    });
    expect(
      await call("milestone.update", { milestoneId, status: "closed", dueDate: null })
    ).toMatchObject({ status: "closed" });
  });

  it("scopes coverage with THQL and filters and orders the case page with read access", async () => {
    const launch = await createProjectLaunch(app, projectId, "Coverage fixture");
    const automationIds = ["coverage-android", "coverage-ios"];
    const uploaded = await app.inject({
      method: "POST",
      url: "/api/v1/launches/" + launch.id + "/results/json",
      payload: {
        files: automationIds.map((id) => ({
          path: id + "-result.json",
          content: JSON.stringify({ uuid: id, testCaseId: id, name: id, status: "failed" })
        }))
      }
    });
    expect(uploaded.statusCode).toBe(200);
    expect(
      (await app.inject({ method: "POST", url: "/api/v1/launches/" + launch.id + "/close" }))
        .statusCode
    ).toBe(200);
    const before = await call("automation-coverage.get");
    expect(before).toMatchObject({ kind: "automation-coverage", projectId, days: 30 });
    const linked = await call("test-case.create", {
      name: "Coverage checkout",
      automationIds,
      workflowStatus: "active",
      caseProperties: { section: "Order", priority: "high", assignee: "QA" }
    });
    const first = await call("test-case.create", {
      name: "Coverage cash",
      caseProperties: { section: "Order" }
    });
    const second = await call("test-case.create", { name: "Coverage card" });
    expect(
      await call("test-case.create", { name: "Coverage archive", workflowStatus: "archived" })
    ).toMatchObject({ workflowStatus: "archived" });
    const original = process.env.TESTHISTORY_MCP_API_TOKEN;
    try {
      vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", await issueToken(["test-cases:read"]));
      const current = await call("automation-coverage.get", {
        days: 7,
        filter: "linked",
        q: automationIds[1]
      });
      expect(current).toMatchObject({
        days: 7,
        total: before.total + 3,
        linked: before.linked + 1,
        unlinked: before.unlinked + 2,
        page: { total: 1 },
        items: [
          { id: linked.id, automationIds, section: "Order", priority: "high", assignee: "QA" }
        ]
      });
      expect(current.series).toHaveLength(7);
      expect(current.series.at(-1)).toMatchObject({ total: current.total, linked: current.linked });
      const thql = 'section = "Order"';
      const scoped = await call("automation-coverage.get", {
        thql,
        sort: "automationCount",
        order: "desc",
        limit: 1
      });
      expect(scoped).toMatchObject({
        total: 2,
        linked: 1,
        unlinked: 1,
        page: { total: 2, limit: 1, hasMore: true },
        items: [{ id: linked.id }]
      });
      expect(scoped.series.at(-1)).toMatchObject({ total: 2, linked: 1 });
      expect(
        await call("automation-coverage.get", { thql, filter: "unlinked", q: "cash" })
      ).toMatchObject({
        total: 2,
        linked: 1,
        unlinked: 1,
        series: scoped.series,
        page: { total: 1 },
        items: [{ id: first.id }]
      });
      expect(await call("automation-coverage.get", { thql: 'status = "failed"' })).toMatchObject({
        status: "error",
        code: 400
      });
      const pages = [];
      for (const offset of [0, 1]) {
        const page = await call("automation-coverage.get", {
          days: 7,
          filter: "unlinked",
          q: "Coverage",
          limit: 1,
          offset
        });
        expect(page).toMatchObject({
          total: current.total,
          linked: current.linked,
          series: current.series,
          page: { total: 2, offset, limit: 1 },
          items: [{ automationIds: [] }]
        });
        pages.push(page.items[0].id);
      }
      expect(pages).toEqual([second.id, first.id]);
    } finally {
      vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", original);
    }
  });

  it("defers to a read-only project token for mutation and cross-project denials", async () => {
    const other = await createProject(app);
    const original = process.env.TESTHISTORY_MCP_API_TOKEN;
    try {
      vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", await issueToken(["test-cases:read"]));
      expect(await call("test-cases.find")).toMatchObject({ canWrite: false });
      expect(await call("automation-coverage.get", { projectId: other.id })).toMatchObject({
        status: "error",
        code: 403
      });
      expect(await call("case-library.find")).toMatchObject({ canWrite: false });
      expect(
        await call("case-library.update", { itemId: "i", archived: true, confirm: true })
      ).toMatchObject({
        status: "error",
        code: 403
      });
      expect(await call("test-case.create", { name: "Denied" })).toMatchObject({
        status: "error",
        code: 403,
        permissionDenied: { requiredScopes: ["test-cases:write"] }
      });
      expect(await call("test-runs.find", { projectId: other.id })).toMatchObject({
        status: "error",
        code: 403
      });
    } finally {
      vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", original);
    }
  });
});
