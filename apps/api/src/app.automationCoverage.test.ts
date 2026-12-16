import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApiApp } from "./app.js";
import { createProject, createProjectLaunch } from "./appTestHelpers.js";
import { createCaseAuthoringRepository } from "./persistence/postgresCaseAuthoring.js";
import { createRecordingClient, testConfig } from "./persistence/postgresTestUtils.js";
import { removeLaunchRecords } from "./routes/launchDeletion.js";
import { createAppStore, type AppStore, type TestCaseRecord } from "./store.js";
import { newTestCaseRecord } from "./storeTestCaseSync.js";

let app: FastifyInstance;
let projectId: string;
let store: AppStore;
const path = (id = projectId) => "/api/v1/projects/" + id + "/automation-coverage";
const timestamp = (day: number) => "2026-12-" + String(day).padStart(2, "0") + "T12:00:00.000Z";
const setDay = (day: number) => vi.setSystemTime(new Date(timestamp(day)));

beforeEach(async () => {
  setDay(16);
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
});

afterEach(async () => {
  vi.useRealTimers();
  await app.close();
});

function seed(id: string, fields: Partial<TestCaseRecord> = {}) {
  const record = {
    ...newTestCaseRecord(projectId, id, { name: id }, timestamp(1)),
    manual: true,
    ...fields
  };
  store.testCases.set(id, record);
  return record;
}

async function read(query = "") {
  const response = await app.inject({ method: "GET", url: path() + query });
  expect(response.statusCode).toBe(200);
  return response.json<AutomationCoverageReadModel>();
}

function scoped(thql: string, query = "") {
  return read("?days=7&thql=" + encodeURIComponent(thql) + query);
}

it("applies THQL to the whole breakdown before filtering, sorting and paging the list", async () => {
  const params = {
    tags: ["mobile", "smoke"],
    caseProperties: { section: "Shop / Cart", assignee: "Мария", priority: "critical" as const }
  };
  seed("linked", { ...params, automationIds: ["checkout", "order"] });
  seed("todo", { ...params, workflowStatus: "draft", name: "Проверка заказа" });
  seed("noise", { ...params, tags: ["desktop"] });
  seed("auto", { ...params, manual: false });
  seed("private", { ...params, projectId: (await createProject(app)).id });
  const thql =
    'folder = shop and tag = MOBILE and assignee = "Мария" and priority in [high, critical]';
  const all = await scoped(thql);
  expect(all).toMatchObject({ total: 2, linked: 1, unlinked: 1, page: { total: 2 } });
  const subset = await scoped(thql, "&q=order&filter=linked&limit=1");
  expect(subset).toMatchObject({
    total: 2,
    linked: 1,
    unlinked: 1,
    page: { total: 1 },
    items: [{ id: "linked" }]
  });
  expect(subset.series).toEqual(all.series);
  expect(subset.series.every((day) => day.linked === 1 && day.total === 2)).toBe(true);
  expect(
    await scoped('workflowStatus = draft and name ~= "заказ" and linked = false')
  ).toMatchObject({
    total: 1,
    linked: 0,
    unlinked: 1,
    items: [{ id: "todo" }]
  });
  expect(await scoped("automationId = order and linked = true")).toMatchObject({
    total: 1,
    linked: 1,
    unlinked: 0
  });
});

it("evaluates each day's own metadata including cases outside today's query", async () => {
  const original = {
    name: "Payment",
    tags: ["mobile"],
    workflowStatus: "draft" as const,
    customFields: { Browser: "Safari" },
    caseProperties: {
      priority: "high" as const,
      section: "Store/Checkout",
      assignee: "Анна",
      automationStatus: "planned" as const
    }
  };
  const item = seed("moving", {
    ...original,
    automationId: "AT-legacy",
    description: "Not needed"
  });
  const change = async (day: number, patch: Partial<TestCaseRecord>) => {
    setDay(day);
    const response = await app.inject({
      method: "PATCH",
      url: "/api/v1/test-cases/" + item.id + "?projectId=" + projectId,
      payload: patch
    });
    expect(response.statusCode).toBe(200);
  };
  await change(12, { caseProperties: { ...original.caseProperties, section: "Other" } });
  await change(13, { ...original, customFields: { Browser: "Chrome" } });
  await change(14, { ...original, workflowStatus: "active" });
  await change(15, { ...original, automationIds: [] });
  await change(16, { name: "Former title", tags: [] });
  const thql =
    'folder = store and cf["browser"] = safari and tag = mobile and priority = high and ' +
    'assignee = "Анна" and automationStatus = planned and name = payment and workflowStatus = draft';
  const result = await scoped(thql);
  expect(result).toMatchObject({
    total: 0,
    linked: 0,
    unlinked: 0,
    items: [],
    historyPartial: false
  });
  expect(result.series.map((point) => [point.total, point.linked])).toEqual([
    [1, 1],
    [1, 1],
    [0, 0],
    [0, 0],
    [0, 0],
    [1, 0],
    [0, 0]
  ]);
  const linked = await scoped('linked = true and automationId = "AT-legacy"');
  expect(linked.series.map((point) => point.total)).toEqual([1, 1, 1, 1, 1, 0, 0]);
  const changes = await store.repositories.caseAuthoring.listCoverageChanges(
    projectId,
    "2026-12-10",
    ["tags", "customFields"]
  );
  expect(changes[0]?.metadata).toEqual({ tags: ["mobile"], customFields: { Browser: "Safari" } });
});

it("sorts by each supported attribute with absent values last and a stable tie break", async () => {
  seed("A", {
    name: "Gamma",
    automationIds: ["a", "b"],
    caseProperties: { priority: "high", section: "Z", assignee: "C" }
  });
  seed("B", {
    name: "Alpha",
    automationId: "z",
    caseProperties: { priority: "critical", section: "A", assignee: "B" }
  });
  seed("C", { name: "Delta" });
  seed("D", {
    name: "Beta",
    automationId: "s",
    caseProperties: { priority: "medium", section: "A", assignee: "A" }
  });
  for (const [sort, order, ids] of [
    ["name", "desc", "ACDB"],
    ["id", "desc", "DCBA"],
    ["priority", "asc", "DABC"],
    ["priority", "desc", "BADC"],
    ["section", "asc", "BDAC"],
    ["assignee", "desc", "ABDC"],
    ["automationCount", "desc", "ABDC"]
  ]) {
    const result = await read("?sort=" + sort + "&order=" + order);
    expect(result.items.map((row) => row.id).join(""), sort).toBe(ids);
  }
  const page = await read("?sort=automationCount&order=desc&limit=2&offset=1");
  expect(page.items.map(({ id }) => id)).toEqual(["B", "D"]);
});

it("rejects malformed or execution-based THQL on an empty project before reading history", async () => {
  const history = vi.spyOn(store.repositories.caseAuthoring, "listCoverageChanges");
  for (const thql of [
    " ",
    "name =",
    "tag in []",
    "priority > high",
    "linked = 1",
    "linked ~= true",
    "status = passed",
    "automated = true",
    "muted = false",
    "totalResults > 0",
    'search ~= "text"',
    "tag[foo] = x",
    "constructor = foo",
    "name = x or bogus = y",
    "x".repeat(4001)
  ]) {
    const response = await app.inject({ method: "GET", url: path(), query: { thql } });
    expect(response.statusCode, thql).toBe(400);
    expect(response.json().message, thql).toBeTruthy();
  }
  expect(history).not.toHaveBeenCalled();
});

it("filters and pages the manual inventory independently of project totals and history", async () => {
  seed("case-a", {
    name: "Альфа",
    automationId: "AT-legacy",
    workflowStatus: "draft",
    description: "private details",
    caseProperties: {
      assignee: "Мария",
      priority: "high",
      section: "Заказ",
      automationStatus: "planned"
    }
  });
  seed("case-b", {
    name: "Бета",
    automationId: "AT-legacy",
    automationIds: ["AT-legacy", "checkout/2"]
  });
  seed("case-c", { name: "Гамма", caseProperties: { automationStatus: "automated" } });
  seed("at", { manual: false });
  seed("gone", { workflowStatus: "archived" });
  seed("old", { workflowStatus: "deprecated", automationId: "ignored" });
  seed("other", { projectId: (await createProject(app)).id, automationId: "AT-legacy" });

  const all = await read();
  expect(all).toMatchObject({
    kind: "automation-coverage",
    projectId,
    days: 30,
    total: 3,
    linked: 2,
    unlinked: 1,
    historyPartial: false,
    page: { total: 3, limit: 100, offset: 0, returned: 3, hasMore: false }
  });
  expect(all.series).toHaveLength(30);
  expect(all.series.at(-1)).toEqual({ date: "2026-12-16", total: 3, linked: 2 });
  expect(all.items).toEqual([
    {
      id: "case-a",
      name: "Альфа",
      automationIds: ["AT-legacy"],
      assignee: "Мария",
      priority: "high",
      section: "Заказ"
    },
    { id: "case-b", name: "Бета", automationIds: ["AT-legacy", "checkout/2"] },
    { id: "case-c", name: "Гамма", automationIds: [] }
  ]);
  for (const [query, index] of [
    ["?filter=unlinked", 2],
    ["?q=CHECKOUT%2F2", 1],
    ["?q=CASE-A", 0],
    ["?q=" + encodeURIComponent(" гамМА "), 2]
  ] as const) {
    const result = await read(query);
    expect(result).toMatchObject({ total: 3, linked: 2, unlinked: 1, page: { total: 1 } });
    expect(result.series).toEqual(all.series);
    expect(result.items).toEqual([all.items[index]]);
  }
  const first = await read("?filter=linked&q=legacy&limit=1");
  expect(first.page).toMatchObject({ total: 2, returned: 1, hasMore: true, nextCursor: "1" });
  const next = await read("?filter=linked&q=legacy&limit=1&offset=1");
  expect(next.page).toMatchObject({ total: 2, offset: 1, hasMore: false });
  expect(next.items).toEqual([all.items[1]]);
  expect((await read("?filter=unlinked&q=legacy")).items).toEqual([]);
});

it("replays links, archival, restoration and same-day edits without depending on retained results", async () => {
  setDay(5);
  const launch = await createProjectLaunch(app, projectId, "Nightly");
  const ids = ["login", "pay"];
  const upload = await app.inject({
    method: "POST",
    url: "/api/v1/launches/" + launch.id + "/results/json",
    payload: {
      files: ids.map((uuid) => ({
        path: uuid + "-result.json",
        content: JSON.stringify({ uuid, testCaseId: uuid, name: uuid, status: "passed" })
      }))
    }
  });
  expect(upload.statusCode).toBe(200);
  const create = async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/test-cases",
      payload: { projectId, name: "Manual" }
    });
    expect(response.statusCode).toBe(201);
    return response.json<TestCaseRecord>().id;
  };
  const edit = async (id: string, payload: Partial<TestCaseRecord>) => {
    const response = await app.inject({
      method: "PATCH",
      url: "/api/v1/test-cases/" + id + "?projectId=" + projectId,
      payload
    });
    expect(response.statusCode).toBe(200);
  };
  const first = await create();
  setDay(6);
  await edit(first, { automationId: "login" });
  vi.setSystemTime(new Date("2026-12-11T00:00:00.000Z"));
  await edit(first, { automationIds: ids });
  await edit(first, { automationIds: [] });
  setDay(12);
  const second = await create();
  setDay(13);
  await edit(first, { workflowStatus: "archived" });
  await edit(second, { automationId: "pay" });
  setDay(14);
  await edit(first, { workflowStatus: "active", automationIds: ids });
  setDay(15);
  await edit(second, { workflowStatus: "deprecated" });
  await removeLaunchRecords(store, launch.id);
  setDay(16);
  await create();
  const result = await read("?days=7");
  expect(result.historyPartial).toBe(false);
  expect(result.series).toEqual([
    { date: "2026-12-10", total: 1, linked: 1 },
    { date: "2026-12-11", total: 1, linked: 0 },
    { date: "2026-12-12", total: 2, linked: 0 },
    { date: "2026-12-13", total: 1, linked: 1 },
    { date: "2026-12-14", total: 2, linked: 2 },
    { date: "2026-12-15", total: 1, linked: 1 },
    { date: "2026-12-16", total: 2, linked: 1 }
  ]);
  expect(result.items.find((item) => item.id === first)?.automationIds).toEqual(ids);
});

it("marks only unknown days before legacy snapshots and uses the authoritative current record today", async () => {
  seed("no-revisions", { createdAt: timestamp(11), updatedAt: timestamp(13), automationId: "at" });
  const previous = seed("older", {
    createdAt: timestamp(12),
    updatedAt: timestamp(14),
    automationId: "old"
  });
  setDay(15);
  const response = await app.inject({
    method: "PATCH",
    url: "/api/v1/test-cases/" + previous.id + "?projectId=" + projectId,
    payload: { automationIds: [] }
  });
  expect(response.statusCode).toBe(200);
  setDay(16);
  store.testCases.get(previous.id)!.workflowStatus = "archived";
  const result = await read("?days=7");
  expect(result.historyPartial).toBe(true);
  expect(result.series).toEqual([
    { date: "2026-12-10", total: 0, linked: 0 },
    { date: "2026-12-11", total: 0, linked: 0, partial: true },
    { date: "2026-12-12", total: 0, linked: 0, partial: true },
    { date: "2026-12-13", total: 1, linked: 1, partial: true },
    { date: "2026-12-14", total: 2, linked: 2 },
    { date: "2026-12-15", total: 2, linked: 1 },
    { date: "2026-12-16", total: 1, linked: 1 }
  ]);
});

it("checks project token scope and project visibility before consulting the history repository", async () => {
  seed("private-case");
  const history = vi.spyOn(store.repositories.caseAuthoring, "listCoverageChanges");
  const other = (await createProject(app)).id;
  seed("other-case", { projectId: other });
  const issue = async (scope: string) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/projects/" + projectId + "/settings/access/tokens",
      headers: {
        "x-testhistory-actor-id": "project-owner",
        "x-testhistory-project-scope": projectId,
        "x-testhistory-scopes": "settings:write"
      },
      payload: { name: "Coverage", ownerSubject: "ci", scopes: [scope] }
    });
    expect(response.statusCode).toBe(201);
    return { authorization: "Bearer " + response.json().secret };
  };
  const allowed = await issue("test-cases:read");
  const denied = await issue("uploads:write");
  for (const [url, headers] of [
    [path(), denied],
    [path(other), allowed],
    [path(), { authorization: "Bearer invalid" }]
  ] as const) {
    const response = await app.inject({ method: "GET", url, headers });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ requiredScopes: ["test-cases:read"], redacted: true });
  }
  expect(history).not.toHaveBeenCalled();
  const response = await app.inject({ method: "GET", url: path(), headers: allowed });
  expect(response.statusCode).toBe(200);
  expect(response.json().items).toMatchObject([{ id: "private-case" }]);
  expect(history).toHaveBeenCalledTimes(1);
});

it("validates the range and pagination and handles empty projects", async () => {
  for (const query of [
    "days=31",
    "days=-7",
    "filter=manual",
    "sort=status",
    "order=down",
    "limit=0",
    "limit=501",
    "offset=-1",
    "q=" + "a".repeat(2049)
  ]) {
    const response = await app.inject({ method: "GET", url: path() + "?" + query });
    expect(response.statusCode).toBe(400);
  }
  expect((await app.inject({ method: "GET", url: path("unknown") })).statusCode).toBe(404);
  const empty = await read("?days=90");
  expect(empty).toMatchObject({
    total: 0,
    linked: 0,
    unlinked: 0,
    historyPartial: false,
    items: []
  });
  expect(empty.series).toHaveLength(90);
  expect(empty.series.every(({ total, linked }) => !total && !linked)).toBe(true);
});

it("uses a single project-scoped PostgreSQL projection, regardless of inventory size", async () => {
  const client = createRecordingClient();
  store.repositories.caseAuthoring = createCaseAuthoringRepository(client, testConfig());
  for (let i = 0; i < 200; i++) seed("manual-" + i);
  const result = await read("?days=7&limit=2");
  expect(result.total).toBe(200);
  expect(client.queries).toHaveLength(1);
  const [query] = client.queries;
  expect(query!.params).toEqual([projectId, "2026-12-10"]);
  expect(query!.sql).toContain('FROM "testhistory"."case_revisions"');
  expect(query!.sql).toContain("t.project_id = r.project_id AND t.manual AND t.deleted_at IS NULL");
  expect(query!.sql).toContain("max(r.seq)");
  expect(query!.sql).toContain("r.snapshot->'automationIds'");
  expect(query!.sql).toContain("r.snapshot->>'automationId'");
  await scoped(
    'tag = smoke and section = shopping and priority = high and linked = true and cf["browser"] = safari'
  );
  expect(client.queries).toHaveLength(2);
  expect(client.queries[1]!.params).toEqual([
    projectId,
    "2026-12-10",
    ["tags", "caseProperties", "customFields"]
  ]);
  expect(client.queries[1]!.sql).toContain("unnest($3::text[])");
  expect(client.queries[1]!.sql).not.toContain("safari");
});
