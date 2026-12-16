import type { FastifyInstance } from "fastify";
import type { NormalizedTestResult } from "@testhistory/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiApp } from "../app.js";
import { createProject, createProjectLaunch } from "../appTestHelpers.js";
import { createAppStore, type AppStore, type TestCaseRecord } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { compileCoverageThql, resolveCaseSelector, validateCaseThql } from "./caseSelector.js";

let app: FastifyInstance;
let store: AppStore;
let projectId: string;

beforeEach(async () => {
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
});

afterEach(async () => {
  await app.close();
});

function manual(id: string, patch: Partial<TestCaseRecord> = {}) {
  store.testCases.set(id, {
    ...newTestCaseRecord(projectId, id, { name: id }),
    manual: true,
    ...patch
  });
}

function result(
  testCaseId: string,
  status: NormalizedTestResult["status"],
  start: number
): NormalizedTestResult {
  const uuid = `${testCaseId}-${start}`;
  return {
    uuid,
    testCaseId,
    status,
    name: testCaseId,
    fullName: `checkout.${testCaseId}`,
    labels: { tag: ["auto"], owner: ["Platform QA"] },
    parameters: [],
    attachments: [],
    steps: [],
    raw: { uuid, name: testCaseId, status, start }
  };
}

async function launchWithRetries() {
  const launch = await createProjectLaunch(app, projectId, "Latest");
  store.launches
    .get(launch.id)!
    .results.push(
      result("login", "failed", 2),
      result("login", "passed", 1),
      result("payment", "broken", 1)
    );
  const close = await app.inject({ method: "POST", url: `/api/v1/launches/${launch.id}/close` });
  expect(close.statusCode).toBe(200);
  return launch;
}

async function list(query: Record<string, string>) {
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/test-cases",
    query: { projectId, ...query }
  });
  expect(response.statusCode).toBe(200);
  return response.json<{ page: { total: number; offset: number }; items: Array<{ id: string }> }>();
}

describe("case selector and catalog THQL", () => {
  it("uses the same metadata readers for snapshots without fetching execution data", () => {
    const match = compileCoverageThql(
      "caseType = manual and projectId = shop and testcaseId = cart and owner = qa and " +
        "member = lead and (automationId = backup or not linked = true) and automationId != ignored and " +
        "type = smoke and template = steps and references ~= pay and automationType = api and " +
        'custom_field["browser"] = chrome and workflow = ready',
      "shop"
    )!;
    expect(match.fields).toEqual([
      "members",
      "automationId",
      "automationIds",
      "caseProperties",
      "customFields",
      "workflowStatus"
    ]);
    const snapshot = {
      automationIds: ["primary", "backup"],
      members: ["QA", "Lead"],
      customFields: { Browser: "Chrome" },
      caseProperties: {
        type: "Smoke",
        template: "steps" as const,
        references: ["PAY-42"],
        automationType: "API"
      }
    };
    expect(match.matches("cart", true, snapshot)).toBe(true);
    expect(match.matches("cart", true, { ...snapshot, automationIds: ["backup", "ignored"] })).toBe(
      false
    );
    expect(match.matches("other", true, snapshot)).toBe(false);
  });

  it("distinguishes coverage links from execution-based catalog predicates", () => {
    const linked = compileCoverageThql("linked = true", "shop")!;
    expect(linked.fields).toEqual([]);
    expect(linked.matches("id", true)).toBe(true);
    expect(linked.matches("id", false)).toBe(false);
    expect(() => validateCaseThql("linked = true")).toThrow(/linked/);
    expect(() => compileCoverageThql("linked = yes", "shop")).toThrow(/boolean/);
    expect(() => compileCoverageThql("passRate > 0", "shop")).toThrow(/automation coverage/);
  });

  it("applies q and THQL to the whole project before paging and excludes archives by default", async () => {
    for (let i = 0; i < 510; i++) manual(`A-${i}`, { tags: ["noise"] });
    for (const id of ["B-1", "B-2", "B-3"]) {
      manual(id, { tags: ["smoke", "auth"], caseProperties: { section: "Корзина" } });
    }
    manual("B-4", { tags: ["smoke"] });
    manual("B-5", { tags: ["smoke"], workflowStatus: "archived" });
    manual("B-6", { tags: ["smoke"], workflowStatus: "deprecated" });
    const thql = 'tag = "SMOKE" and tag != "noise"';
    const query = { thql, q: "корзина", sort: "name", order: "asc", cursor: "1", limit: "1" };
    const page = await list(query);
    expect(page.page).toMatchObject({ total: 3, offset: 1 });
    expect(page.items.map(({ id }) => id)).toEqual(["B-2"]);
    expect((await list({ thql })).page.total).toBe(4);
    expect((await list({ thql: 'view = "archived"', view: "archived" })).page.total).toBe(2);
    expect((await list({ q: "B-" })).page.total).toBe(6);
    const selected = await resolveCaseSelector(store, projectId, {
      thql: `(${thql}) and search ~= "корзина" and view = "manual"`
    });
    expect(selected.map(({ id }) => id).sort()).toEqual(["B-1", "B-2", "B-3"]);
    expect(await resolveCaseSelector(store, projectId, { thql: 'view = "current"' })).toHaveLength(
      514
    );
  });

  it("combines ID, tag and THQL groups, preserves requested order and never resolves foreign cases", async () => {
    const other = (await createProject(app)).id;
    const fields: Partial<TestCaseRecord> = {
      tags: ["smoke", "mobile"],
      members: ["QA", "Support"],
      customFields: { Browser: "Chrome" },
      workflowStatus: "draft",
      caseProperties: {
        priority: "critical",
        type: "Smoke",
        assignee: "Alice",
        section: "Home",
        automationStatus: "planned",
        automationType: "Playwright"
      }
    };
    manual("one", fields);
    manual("two", fields);
    manual("absent", fields);
    manual("foreign", { ...fields, projectId: other });
    manual("archived", { ...fields, workflowStatus: "archived" });
    manual("no-tag", { ...fields, tags: [] });
    manual("unassigned", { ...fields, caseProperties: {} });
    const selector = {
      testCaseIds: ["two", "foreign", "unassigned", "archived", "no-tag", "one", "two"],
      tags: ["SMOKE", "regression"],
      thql: 'owner = "QA" and member = "support" and cf["browser"] = "Chrome" and workflow = draft and priority = critical and section = home and type = smoke and assignee = alice and automationType = playwright and automationStatus = planned and automated = false and totalResults = 0'
    };
    expect(await resolveCaseSelector(store, projectId, selector)).toEqual([
      { id: "two", name: "two" },
      { id: "one", name: "one" }
    ]);
    expect((await list({ thql: 'tag != "smoke"' })).items.map(({ id }) => id)).toEqual(["no-tag"]);
    expect(
      (await list({ thql: 'customFields["browser"] = "chrome" and id = "foreign"' })).page.total
    ).toBe(0);
    expect(
      await resolveCaseSelector(store, projectId, { testCaseIds: ["foreign", "archived"] })
    ).toEqual([]);
    await expect(resolveCaseSelector(store, projectId, {})).rejects.toThrow(/selector/i);
  });

  it("follows the final retry and current quarantine for both linked and standalone automation", async () => {
    const launch = await launchWithRetries();
    manual("manual", { automationId: "login", tags: ["smoke"] });
    manual("waiting", { tags: ["smoke"] });
    const thql =
      '(status in ["failed", "broken"] and view = automated) or (tag = smoke and totalResults = 0)';
    const selected = await resolveCaseSelector(store, projectId, { thql });
    expect(selected).toHaveLength(4);
    expect(selected).toEqual(
      expect.arrayContaining([
        { id: "manual", name: "manual", automationId: "login" },
        { id: "login", name: "login", automationId: "login" },
        { id: "payment", name: "payment", automationId: "payment" },
        { id: "waiting", name: "waiting" }
      ])
    );
    const matches = await list({
      thql: "automationId = login and automated = true and status = failed and totalResults > 1"
    });
    expect(matches.items.map(({ id }) => id).sort()).toEqual(["login", "manual"]);
    expect(
      (await list({ thql: 'owner = "Platform QA" and suite ~= checkout and not (tag = smoke)' }))
        .page.total
    ).toBe(2);
    const quarantine = await app.inject({
      method: "POST",
      url: `/api/v1/launches/${launch.id}/results/login-2/quarantine`,
      payload: { reason: "Known failure" }
    });
    expect(quarantine.statusCode).toBe(201);
    const muted = await resolveCaseSelector(store, projectId, {
      thql: "muted = true and status = failed"
    });
    expect(muted.map(({ id }) => id).sort()).toEqual(["login", "manual"]);
    expect((await list({ thql: "muted = false" })).page.total).toBe(2);
    store.launches.get(launch.id)!.results.push(result("login", "passed", 3));
    expect(await resolveCaseSelector(store, projectId, { thql: "status = failed" })).toEqual([]);
  });

  it("rejects malformed or unsupported selectors even on an empty catalog and enforces project access", async () => {
    for (const thql of [
      " ",
      "name =",
      "status in [",
      "id in []",
      "secret = true",
      "tag[abc] = x",
      'automated = "true"',
      "totalResults = many",
      "workflow > 0",
      "constructor = foo",
      "status = failed or unknownField = true",
      "search = test",
      "x".repeat(4001)
    ]) {
      expect(() => validateCaseThql(thql), thql).toThrow();
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/test-cases",
        query: { projectId, thql }
      });
      expect(response.statusCode, thql).toBe(400);
    }
    const denied = await app.inject({
      method: "GET",
      url: "/api/v1/test-cases",
      query: { projectId, thql: "automated = false" },
      headers: { authorization: "Bearer invalid-project-token" }
    });
    expect(denied.statusCode).toBe(403);
  });
});
