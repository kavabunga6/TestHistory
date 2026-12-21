import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { TestRailRunImportReport as Report, TestRailConnection } from "@testhistory/contracts";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { TestRailReader, type Row } from "./client.js";
import { importDetails } from "./importDetails.js";

const cloud: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://team.testrail.io",
  email: "qa@example.test",
  apiKey: "fictional-reader-key"
};
const server: TestRailConnection = {
  ...cloud,
  deployment: "server",
  baseUrl: "https://rail.example.test/qa/index.php"
};
const apps: FastifyInstance[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture() {
  const stamp = 1700000000;
  const run = {
    id: 17,
    project_id: 3,
    name: "Regression",
    created_on: stamp,
    plan_id: 7,
    entry_id: "web",
    config: "Chrome"
  };
  const second = { ...run, id: 18, config: "Edge", is_completed: true, completed_on: stamp + 100 };
  const solo = { id: 11, name: "Independent", project_id: 3, created_on: stamp };
  const plan = {
    id: 7,
    name: "Release",
    created_on: stamp,
    created_by: 32,
    project_id: 3,
    entries: [{ id: "web", runs: [second, run] }]
  };
  const cases = [{ id: 25, title: "Login", section_id: 1 }];
  const tests = [
    { id: 31, case_id: 25 },
    { id: 32, case_id: 26 }
  ];
  const results: Row[] = [
    { id: 3, test_id: 31, created_on: stamp + 5, comment: "Note", created_by: 12 },
    { id: 1, test_id: 31, created_on: stamp + 1, status_id: 5, comment: "Failure", created_by: 9 },
    { id: 2, test_id: 31, created_on: stamp + 5, status_id: 1, version: "42" },
    { id: 4, test_id: 32, created_on: stamp + 10, status_id: 4 }
  ];
  const data = new Map<string, unknown>(
    Object.entries({
      "get_project/3": { id: 3, name: "Team", suite_mode: 1 },
      "get_sections/3": [{ id: 1, name: "UI" }],
      "get_cases/3": cases,
      "get_attachments_for_case/25": [],
      "get_attachments_for_case/26": [],
      get_statuses: [
        { id: 1, label: "Passed" },
        { id: 8, label: "Deferred" }
      ],
      "get_plans/3": [{ id: 7, project_id: 3 }],
      "get_plan/7": plan,
      "get_runs/3": [run, solo],
      "get_runs/3&is_completed=0": [],
      "get_tests/17": tests,
      "get_results_for_run/17": results,
      "get_tests/18": [{ id: 41, case_id: 25, status_id: 3 }],
      "get_results_for_run/18": [],
      "get_tests/11": [{ id: 51, case_id: 25 }],
      "get_results_for_run/11": [
        { id: 5, test_id: 51, status_id: 8, comment: "Deferred", created_on: stamp }
      ]
    })
  );
  const requests: string[] = [];
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "rail.example.test");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    const path = url.split("?/api/v2/")[1]!;
    requests.push(path);
    const value = data.get(path);
    if (typeof value === "function") return value();
    if (value === undefined) return new Response(cloud.apiKey, { status: 404 });
    return Response.json(value);
  });
  return { data, run, second, solo, plan, cases, tests, results, requests, stamp };
}

async function setup(connection = cloud, store = createAppStore(), existing?: string) {
  const app = await createApiApp(store);
  apps.push(app);
  const id = existing ?? (await createProject(app)).id;
  const base = "/api/v1/projects/" + id;
  const headers = {
    "x-testhistory-project-scope": id,
    "x-testhistory-actor-id": "project-owner",
    "x-testhistory-scopes": "settings:write test-cases:write test-cases:read"
  };
  const send = (fields: Row = {}, auth: Record<string, string> = headers, kind = "runs") =>
    app.inject({
      method: "POST",
      headers: auth,
      url: base + "/integrations/testrail/import-" + kind,
      payload: { ...connection, sourceProjectId: 3, mode: "apply", ...fields }
    });
  const read = (suffix: string) => app.inject({ method: "GET", headers, url: base + suffix });
  const patch = (suffix: string, payload: Row) =>
    app.inject({ method: "PATCH", headers, url: base + suffix, payload });
  async function importCases() {
    const response = await send({}, headers, "cases");
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().report.failed).toBe(0);
  }
  async function run(fields: Row = {}) {
    const response = await send(fields);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).not.toContain(connection.apiKey);
    return response.json<{ report: Report }>().report;
  }
  const byRun = (sourceId: number) =>
    [...store.testRuns.values()].find(
      (item) => item.projectId === id && item.context?.testRail?.runId === sourceId
    )!;
  const plan = () => [...store.testPlans.values()].find((p) => p.projectId === id)!;
  const history = async (n: number) => store.repositories.testRuns.listHistory(id, byRun(n).id);
  return { app, store, id, headers, send, read, patch, importCases, run, byRun, plan, history };
}

it.each([cloud, server])(
  "imports $deployment plans and independent runs, then backfills missing links without duplicate events",
  async (connection) => {
    const src = fixture();
    const { run, store, plan, byRun, importCases, read, history } = await setup(connection);
    const empty = await run();
    expect(empty).toMatchObject({
      status: "partial",
      missingCases: 4,
      plans: { created: 0 },
      runs: { created: 0 },
      results: { created: 0 }
    });
    expect(
      store.testCases.size + store.testPlans.size + store.testRuns.size + store.manualResults.size
    ).toBe(0);
    await importCases();
    const preview = await run({ mode: "preview" });
    expect(preview).toMatchObject({
      processed: 2,
      plans: { created: 1 },
      runs: { created: 3 },
      results: { created: 4 },
      missingCases: 1
    });
    expect(preview.issues).toContainEqual({
      planId: 7,
      runId: 17,
      caseId: 26,
      reason: "missing_case"
    });
    expect(preview.issues).toContainEqual({ runId: 11, reason: "custom_status" });
    expect(store.testPlans.size + store.testRuns.size + store.manualResults.size).toBe(0);
    expect(await run()).toEqual({ ...preview, mode: "apply" });
    const item = byRun(17),
      linked = item.cases[0]!,
      firstPlan = plan();
    expect(item).toMatchObject({
      testPlanId: firstPlan.id,
      context: { testRail: { config: "Chrome", entryId: "web" } },
      cases: [{ id: linked.id, result: "passed", comment: "Note" }]
    });
    expect(store.testCases.get(linked.id)?.testRailImport?.caseId).toBe(25);
    expect(firstPlan).toMatchObject({
      name: "Release",
      selector: { testCaseIds: [linked.id] },
      createdBy: "TestRail #32",
      status: "active"
    });
    expect(byRun(11).testPlanId).toBeUndefined();
    expect(byRun(18).status).toBe("closed");
    expect((await history(11))[0]?.testRail).toMatchObject({ statusId: 8, status: "Deferred" });
    const path = "/test-runs/" + item.id + "/results?caseId=" + linked.id;
    const list = (await read(path + "&limit=2")).json();
    expect(list.nextOffset).toBe(2);
    expect(list.items).toMatchObject([
      {
        kind: "comment",
        comment: "Note",
        result: "passed",
        actorId: "TestRail #12",
        testRail: { resultId: 3 }
      },
      { kind: "result", result: "passed", testRail: { resultId: 2, version: "42" } }
    ]);
    expect((await read(path + "&offset=2")).json().items).toMatchObject([
      { result: "failed", testRail: { resultId: 1 } }
    ]);
    expect((await read("/test-plans/" + firstPlan.id)).json()).toEqual(firstPlan);
    const audit = store.securityAuditEvents.length;
    src.results.reverse();
    src.results.push({ ...src.results[0] });
    expect(await run({ apiKey: "rotated-reader-key" })).toMatchObject({
      plans: { unchanged: 1 },
      runs: { unchanged: 3 },
      results: { unchanged: 4 }
    });
    expect(store.securityAuditEvents.length).toBe(audit);
    expect(byRun(17)).toBe(item);
    src.cases.push({ id: 26, title: "Other", section_id: 1 });
    await importCases();
    const added = await run();
    expect(added).toMatchObject({
      plans: { updated: 1 },
      runs: { updated: 1, unchanged: 2 },
      results: { created: 1, unchanged: 4 },
      missingCases: 0
    });
    expect(plan().selector.testCaseIds).toHaveLength(2);
    expect(byRun(17).cases[1]?.result).toBe("retest");
    expect((await history(17)).map((item) => item.testRail?.resultId)).toEqual([1, 2, 3, 4]);
    src.tests.reverse();
    expect(await run()).toMatchObject({
      plans: { unchanged: 1 },
      runs: { unchanged: 3 },
      results: { unchanged: 5 }
    });
    src.results.push({ id: 9, test_id: 31, status_id: 2, created_on: src.stamp + 20 });
    src.plan.name = "Final";
    Object.assign(src.plan, { is_completed: true, completed_on: src.stamp + 100 });
    Object.assign(src.run, { is_completed: true });
    expect(await run()).toMatchObject({
      plans: { updated: 1 },
      runs: { updated: 1 },
      results: { created: 1, unchanged: 5 }
    });
    expect(plan()).toMatchObject({
      id: firstPlan.id,
      name: "Final",
      version: 3,
      status: "archived"
    });
    expect(byRun(17)).toMatchObject({ id: item.id, status: "closed" });
    expect(byRun(17).cases[0]?.result).toBe("blocked");
    expect(store.testRuns.size).toBe(3);
    expect(store.testPlans.size).toBe(1);
    expect(store.caseRevisions.size).toBe(2);
  }
);

it("keeps duplicate plan and run IDs in notices without changing batch status", async () => {
  const { data, cases, solo } = fixture();
  cases.push({ id: 26, title: "Other", section_id: 1 });
  data.set("get_plans/3", [{ id: 7 }, { id: 7 }]);
  data.set("get_runs/3", [solo, solo]);
  data.set("get_results_for_run/11", []);
  const { importCases, run } = await setup();
  await importCases();
  for (const mode of ["preview", "apply"]) {
    expect(await run({ mode })).toMatchObject({
      status: "complete",
      skipped: 2,
      failed: 0,
      issues: [
        { reason: "duplicate", planId: 7 },
        { reason: "duplicate", runId: 11 }
      ]
    });
  }
});

it("resumes plan and standalone windows across pages and includes open runs on a completed-only server", async () => {
  const { data, run: planned, solo, requests } = fixture();
  const { importCases, run, store } = await setup(server);
  await importCases();
  data.set("get_runs/3", {
    runs: [planned, { ...solo, is_completed: true }],
    offset: 0,
    _links: { next: "/get_runs/3&offset=2" }
  });
  data.set("get_runs/3&offset=2", {
    runs: [{ ...solo, id: 12, is_completed: true }],
    offset: 2,
    _links: { next: null }
  });
  data.set("get_runs/3&is_completed=0", [{ ...solo, id: 13, is_completed: false }]);
  for (const id of [12, 13]) {
    data.set("get_tests/" + id, [{ id: id + 100, case_id: 25 }]);
    data.set("get_results_for_run/" + id, []);
  }
  let options: Row = { limit: 1 };
  for (let i = 0; i < 4; i++) {
    const report = await run(options);
    expect(report.processed).toBe(1);
    expect(report.failed).toBe(0);
    if (i === 3) expect(report.nextOffset).toBeUndefined();
    else expect(report.nextOffset).toBeGreaterThan(Number(options.offset ?? 0));
    options = { limit: 1, offset: report.nextOffset, cursor: report.nextCursor };
  }
  expect(requests.filter((path) => path === "get_tests/17")).toHaveLength(1);
  expect(store.testRuns.size).toBe(5);
  expect((await run()).runs).toEqual({ created: 0, updated: 0, unchanged: 5 });
});

it("validates the parent of nested and separately loaded run rows before attaching a plan", async () => {
  const { data, run: original } = fixture();
  const { importCases, run, store } = await setup();
  await importCases();
  data.set("get_runs/3", []);
  data.set("get_plan/7", {
    id: 7,
    name: "Plan",
    created_on: 100,
    entries: [{ id: "web", suite_id: 9, runs: [{ id: 17 }] }]
  });
  for (const patch of [
    { plan_id: null },
    { plan_id: 8 },
    { entry_id: "other" },
    { suite_id: 8 },
    { project_id: 100 }
  ]) {
    data.set("get_run/17", { ...original, ...patch });
    expect(await run()).toMatchObject({
      failed: 1,
      issues: [{ reason: "project_mismatch", kind: "error" }]
    });
    expect(store.testPlans.size + store.testRuns.size).toBe(0);
  }
  data.set("get_run/17", original);
  expect((await run()).plans.created).toBe(1);
});

it("keeps historical titles, automation links and labels independent from later catalog changes", async () => {
  const { data } = fixture();
  const { importCases, run, byRun, store, history } = await setup();
  await importCases();
  await run();
  const linked = store.testCases.get(byRun(11).cases[0]!.id)!;
  linked.name = "Different";
  linked.automationId = "new-local-target";
  data.delete("get_statuses");
  expect((await run()).runs).toEqual({ created: 0, updated: 0, unchanged: 3 });
  expect(byRun(11).cases[0]?.name).toBe("Login");
  expect(byRun(11).cases[0]?.automationId).toBeUndefined();
  expect((await history(11))[0]?.testRail?.status).toBe("Deferred");
});

it("protects all runs of a locally modified plan, other plans and local attempts", async () => {
  const src = fixture();
  const { importCases, run, plan, byRun, patch, history } = await setup();
  await importCases();
  await run();
  const change = await patch("/test-plans/" + plan().id, { name: "Local" });
  expect(change.statusCode, change.body).toBe(200);
  const solo = byRun(11);
  const local = await patch("/test-runs/" + solo.id, {
    caseId: solo.cases[0]!.id,
    result: "passed",
    comment: "Local grade"
  });
  expect(local.statusCode, local.body).toBe(200);
  src.results.push({ id: 7, test_id: 31, status_id: 4 });
  expect(await run()).toMatchObject({
    conflicts: 2,
    failed: 0,
    runs: { updated: 0 },
    results: { created: 0 }
  });
  expect(plan().name).toBe("Local");
  expect((await history(11)).at(-1)?.comment).toBe("Local grade");
  expect(await history(17)).toHaveLength(3);
});

it("fails closed on truncated history, wrong projects, invalid pages, rate limits and storage rollback", async () => {
  const src = fixture();
  const { store, importCases, run, plan, byRun, send, history } = await setup();
  await importCases();
  src.data.set("get_runs/3", []);
  const flush = vi.fn(() => {
    throw new Error("storage");
  });
  store.flushPersistence = flush;
  const before = store.securityAuditEvents.length;
  expect(await run()).toMatchObject({ failed: 1, plans: { created: 0 }, results: { created: 0 } });
  expect(store.testPlans.size + store.testRuns.size + store.manualResults.size).toBe(0);
  expect(store.securityAuditEvents.length).toBe(before);
  delete store.flushPersistence;
  await run();
  const old = byRun(17),
    saved = plan();
  src.data.set("get_results_for_run/17", src.results.slice(1));
  expect(await run()).toMatchObject({ conflicts: 1 });
  src.data.set("get_results_for_run/17", src.results);
  src.data.set("get_results_for_run/18", { results: [], _links: { next: "invalid" } });
  expect((await run()).failed).toBe(1);
  src.data.set("get_results_for_run/18", []);
  src.second.project_id = 77;
  expect((await run()).failed).toBe(1);
  src.second.project_id = 3;
  src.plan.name = "Changed";
  src.results.push({ id: 7, test_id: 31, status_id: 4 });
  store.flushPersistence = flush;
  expect((await run()).failed).toBe(1);
  delete store.flushPersistence;
  expect(byRun(17)).toBe(old);
  expect(plan()).toBe(saved);
  expect(await history(17)).toHaveLength(3);
  src.data.set(
    "get_results_for_run/17",
    () => new Response(null, { status: 429, headers: { "retry-after": "70" } })
  );
  expect((await send()).statusCode).toBe(429);
  expect(byRun(17)).toBe(old);
});

it("keeps source, tenant and target identities separate and preserves provenance on restart", async () => {
  fixture();
  const directory = mkdtempSync(join(tmpdir(), "rail-history-"));
  dirs.push(directory);
  const file = join(directory, "store.json");
  const original = createFileBackedAppStore(file);
  const { id, importCases, run, app, store } = await setup(cloud, original);
  try {
    await importCases();
    expect((await run(server)).runs.created).toBe(0);
    const other = await setup(cloud, original, (await createProject(app)).id);
    expect((await other.run()).runs.created).toBe(0);
    expect((await run()).runs.created).toBe(3);
    await other.importCases();
    expect((await other.run()).runs.created).toBe(3);
    expect(store.testPlans.size).toBe(2);
    expect(store.testRuns.size).toBe(6);
  } finally {
    original.closePersistence?.();
  }
  expect(readFileSync(file, "utf8")).not.toContain(cloud.apiKey);
  const reopened = createFileBackedAppStore(file);
  try {
    const next = await setup(cloud, reopened, id);
    expect(await next.run()).toMatchObject({
      plans: { unchanged: 1 },
      runs: { unchanged: 3 },
      results: { unchanged: 4 }
    });
    expect(await next.history(17)).toHaveLength(3);
  } finally {
    reopened.closePersistence?.();
  }
});

it("checks both permissions and the explicit import mode before calling the source", async () => {
  const { requests } = fixture();
  const { headers, send } = await setup();
  expect((await send({}, {})).statusCode).toBe(401);
  for (const scope of ["test-cases:write", "settings:write"]) {
    expect(
      (await send({ mode: "preview" }, { ...headers, "x-testhistory-scopes": scope })).statusCode
    ).toBe(403);
  }
  for (const fields of [
    { mode: undefined },
    { mode: ["apply"] },
    { sourceProjectId: 0 },
    { limit: 26 },
    { cursor: {} }
  ])
    expect((await send(fields)).statusCode).toBe(400);
  expect(requests).toEqual([]);
});

it("checks update, rollback, duplicate and replay invariants after every generated operation", async () => {
  const { data, stamp } = fixture();
  data.set("get_plans/3", []);
  const { run, store, importCases, history, byRun } = await setup();
  await importCases();
  const model = new Map<number, Row>();
  const observed = new Set<number>();
  let seed = 29841;
  let runId: string | undefined;
  for (let step = 0; step < 70; step++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const action = step === 0 ? 0 : (seed >>> 7) % 6;
    observed.add(action);
    const id = action === 0 ? model.size + 1 : (seed % model.size) + 1;
    const candidate = new Map(model);
    const record = {
      id,
      test_id: 51,
      status_id: action === 1 ? null : 1 + (seed % 5),
      created_on: stamp + id,
      comment: "Event " + step
    };
    if (action !== 2) candidate.set(id, record);
    const values = [...candidate.values()].reverse();
    data.set("get_results_for_run/11", [...values, values[0]]);
    if (action === 4) data.set("get_results_for_run/11", [{ ...record, test_id: 99 }]);
    if (action === 5)
      store.flushPersistence = () => {
        throw new Error("storage");
      };
    const report = await run({ mode: action === 3 ? "preview" : "apply" });
    delete store.flushPersistence;
    if (action === 4 || action === 5) expect(report.failed).toBe(1);
    else if (action !== 3) model.set(id, candidate.get(id)!);
    runId ??= byRun(11).id;
    expect(byRun(11).id).toBe(runId);
    expect(store.testRuns.size).toBe(1);
    const actual = await history(11);
    expect(actual.map((item) => item.testRail?.resultId)).toEqual([...model.keys()]);
    expect(actual.map((item) => item.comment)).toEqual(
      [...model.values()].map((item) => item.comment)
    );
    expect(new Set(actual.map((item) => item.id)).size).toBe(model.size);
    const stable = actual.filter((item) => item.kind === "result").at(-1)?.result ?? "untested";
    expect(byRun(11).cases[0]?.result).toBe(stable);
  }
  expect(observed.size).toBe(6);
});

function detailsFixture() {
  const src = fixture();
  const members = [
    { id: 12, name: "A. Tester", email: "actor@example.test", is_active: true },
    { id: 32, name: "Lead", is_active: false }
  ];
  const child = { id: 6, name: "Beta", parent_id: 5, due_on: src.stamp, is_completed: true };
  const parent = { id: 5, name: "Version", milestones: [child] };
  Object.assign(src.plan, { milestone_id: 5 });
  Object.assign(src.run, { milestone_id: 6, created_by: 32 });
  Object.assign(src.tests[0]!, { assignedto_id: 12 });
  Object.assign(src.results[0]!, { assignedto_id: 32 });
  const first = { id: 81, name: "image.png", size: 3, test_id: 31, result_id: 1 };
  const note = {
    id: "uuid_82",
    filename: "log.txt",
    size: 4,
    entity_type: "result",
    entity_id: "3"
  };
  src.data.set("get_users/3", { users: members, _links: { next: null } });
  src.data.set("get_milestones/3", [parent, child]);
  src.data.set("get_attachments_for_test/31", [first, note, { ...first }]);
  for (const id of [41, 51]) src.data.set("get_attachments_for_test/" + id, []);
  src.data.set("get_attachment/81", () => new Response(new Uint8Array([0, 255, 1])));
  src.data.set("get_attachment/uuid_82", () => new Response("note"));
  return { ...src, members, parent, child, first, note };
}

async function prepareDetails(connection = cloud, store = createAppStore(), existing?: string) {
  const api = await setup(connection, store, existing);
  const post = (fields: Row = {}) => api.send(fields, api.headers, "details");
  async function details(fields: Row = {}) {
    const res = await post(fields);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).not.toContain(connection.apiKey);
    expect(res.body).not.toContain("actor@example.test");
    return res.json<{ report: import("@testhistory/contracts").TestRailDetailsImportReport }>()
      .report;
  }
  if (!existing) {
    await api.importCases();
    expect((await api.run()).runs.created).toBe(3);
  }
  const milestone = (n: number) =>
    [...store.milestones.values()].find(
      (m) => m.projectId === api.id && m.testRail?.milestoneId === n
    )!;
  const path = () => "/test-runs/" + api.byRun(17).id;
  const items = async () =>
    (await api.read(path() + "/results?caseId=" + api.byRun(17).cases[0]!.id)).json().items;
  return { ...api, details, post, milestone, items, path };
}

it.each([cloud, server])(
  "links $deployment directories and evidence to imported snapshots and preserves them across a history refresh",
  async (connection) => {
    const src = detailsFixture();
    const { store, details, read, plan, items, path, milestone, byRun, run, history } =
      await prepareDetails(connection);
    const accounts = [...store.users];
    const preview = await details({ mode: "preview" });
    expect(preview).toMatchObject({
      status: "complete",
      processed: 3,
      linkedPlans: 1,
      linkedRuns: 2,
      files: { created: 2 },
      milestones: { created: 2 },
      users: { created: 2 }
    });
    expect(store.railFiles.size + store.railUsers.size + store.milestones.size).toBe(0);
    expect(byRun(17).milestoneId).toBeUndefined();
    expect(src.requests.filter((s) => s.startsWith("get_attachment/"))).toEqual([]);
    expect(await details()).toEqual({ ...preview, mode: "apply" });
    expect([...store.users]).toEqual(accounts);
    expect(milestone(6)).toMatchObject({
      parentId: milestone(5).id,
      status: "closed",
      dueDate: "2023-11-14"
    });
    expect(byRun(17).milestoneId).toBe(milestone(6).id);
    expect(byRun(18).milestoneId).toBe(milestone(5).id);
    expect(byRun(11).milestoneId).toBeUndefined();
    const p = (await read("/test-plans/" + plan().id)).json();
    expect(p.testRail).toMatchObject({ localMilestoneId: milestone(5).id, createdByName: "Lead" });
    const projectRuns = (await read("/test-runs?milestoneId=" + milestone(6).id)).json();
    expect(projectRuns.items).toMatchObject([
      { context: { testRail: { createdByName: "Lead", tests: [{ assignedToName: "A. Tester" }] } } }
    ]);
    expect((await read(path())).body).not.toContain("actor@example.test");
    const directory = await read("/integrations/testrail/users");
    expect(directory.json().items).toHaveLength(2);
    expect(directory.body).toContain("actor@example.test");
    expect(directory.headers["cache-control"]).toBe("no-store");
    const result = await items();
    expect(result).toMatchObject([
      {
        kind: "comment",
        actorId: "TestRail #12",
        testRail: { resultId: 3, createdByName: "A. Tester", assignedToName: "Lead" },
        files: [{ name: "log.txt", attachmentId: "uuid_82" }]
      },
      { testRail: { resultId: 2 } },
      { testRail: { resultId: 1 }, files: [{ name: "image.png", attachmentId: "81" }] }
    ]);
    expect(result[1].files).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("actor@example.test");
    const suffix = "/result-files/" + result[2].files[0].id;
    const file = await read(path() + suffix);
    expect(file.rawPayload).toEqual(Buffer.from([0, 255, 1]));
    expect(file.headers["content-disposition"]).toBe("attachment");
    expect((await read("/test-runs/" + byRun(11).id + suffix)).statusCode).toBe(404);
    const audits = store.securityAuditEvents.length;
    src.requests.length = 0;
    src.members.reverse();
    expect(await details()).toMatchObject({
      linkedPlans: 0,
      linkedRuns: 0,
      files: { unchanged: 2 },
      milestones: { unchanged: 2 },
      users: { unchanged: 2 }
    });
    expect(src.requests.filter((s) => s.startsWith("get_attachment/"))).toEqual([]);
    expect(await run()).toMatchObject({
      runs: { unchanged: 3 },
      results: { unchanged: 4 },
      conflicts: 0
    });
    expect(store.securityAuditEvents.length).toBe(audits);
    src.results.push({ id: 9, test_id: 31, status_id: 2, created_on: src.stamp + 20 });
    expect((await run()).results.created).toBe(1);
    expect((await items()).slice(1)).toEqual(result);
    expect(await history(17)).toHaveLength(4);
    expect((await read(path() + suffix)).rawPayload).toEqual(file.rawPayload);
  }
);

it("resumes new associations by test, isolates installations and never guesses a missing attempt", async () => {
  const src = detailsFixture();
  src.data.set("get_attachments_for_test/31", [src.first, { ...src.first, id: 90, result_id: 90 }]);
  const { details, store, run, items } = await prepareDetails();
  const first = await details({ limit: 1 });
  expect(first).toMatchObject({
    nextOffset: 1,
    files: { created: 0 },
    users: { created: 2 },
    linkedRuns: 2
  });
  const second = await details({ limit: 1, offset: first.nextOffset });
  expect(second).toMatchObject({
    nextOffset: 2,
    unlinked: 1,
    files: { created: 1 },
    issues: [{ reason: "missing_result", testId: 31 }]
  });
  expect(await details({ limit: 1, offset: second.nextOffset })).not.toHaveProperty("nextOffset");
  expect(src.requests.filter((s) => s === "get_users/3")).toHaveLength(1);
  expect(src.requests).not.toContain("get_attachment/90");
  expect(await details(server)).toMatchObject({
    processed: 0,
    linkedRuns: 0,
    files: { created: 0 },
    users: { created: 2 }
  });
  expect(store.railUsers.size).toBe(4);
  src.results.push({ id: 90, test_id: 31, status_id: 1, created_on: src.stamp + 30 });
  src.data.set("get_attachment/90", () => new Response("new"));
  await run();
  expect((await details()).files).toEqual({ created: 1, updated: 0, unchanged: 1 });
  expect((await items())[0]).toMatchObject({
    testRail: { resultId: 90 },
    files: [{ attachmentId: "90" }]
  });
});

it("protects the directory, local edits, old attachments and the previous snapshot on failure", async () => {
  const src = detailsFixture();
  const { id, app, post, send, read, headers, details, store, items, milestone, patch, path } =
    await prepareDetails();
  for (const role of ["test-cases:write", "settings:write"]) {
    expect(
      (await send({}, { ...headers, "x-testhistory-scopes": role }, "details")).statusCode
    ).toBe(403);
  }
  expect((await post({ mode: undefined })).statusCode).toBe(400);
  const url = "/api/v1/projects/" + id + "/integrations/testrail/users";
  expect((await app.inject({ url })).statusCode).toBe(401);
  expect(
    (await app.inject({ url, headers: { ...headers, "x-testhistory-scopes": "test-cases:read" } }))
      .statusCode
  ).toBe(403);
  expect(src.requests).not.toContain("get_users/3");
  const audits = store.securityAuditEvents.length;
  store.flushPersistence = () => {
    throw new Error("storage");
  };
  expect((await post()).statusCode).toBe(502);
  delete store.flushPersistence;
  expect(store.milestones.size + store.railUsers.size + store.railFiles.size).toBe(0);
  expect(store.securityAuditEvents).toHaveLength(audits);
  await details();
  const prior = await items();
  src.first.name = "new.png";
  src.data.set("get_attachment/81", () => new Response("x"));
  expect((await patch("/milestones/" + milestone(5).id, { name: "Local" })).statusCode).toBe(200);
  const edit = await patch(path(), { milestoneId: null });
  expect(edit.statusCode).toBe(200);
  expect(edit.json().context.testRail.createdByName).toBe("Lead");
  const partial = await details();
  expect(partial).toMatchObject({ status: "partial", failed: 1, conflicts: 2 });
  expect(milestone(5).name).toBe("Local");
  expect((await read(path())).json().milestoneId).toBeUndefined();
  expect(await items()).toEqual(prior);
  src.data.set("get_users/3", () => new Response(null, { status: 404 }));
  src.data.set("get_attachments_for_test/31", [{ ...src.first, result_id: 3 }]);
  const conflict = await details();
  expect(conflict.issues.map((i) => i.reason)).toEqual(
    expect.arrayContaining(["unsupported_users", "attachment-conflict"])
  );
  expect(await items()).toEqual(prior);
  expect(src.requests).not.toContain("get_users");
});

it("reports a conflict only once when the reader defers a test to the next batch", async () => {
  const src = detailsFixture();
  src.cases.push({ id: 26, title: "More", section_id: 1 });
  src.data.set("get_attachments_for_test/32", []);
  const { details, store, id } = await prepareDetails();
  await details();
  src.data.set("get_attachments_for_test/32", [{ ...src.first, test_id: 32, result_id: 4 }]);
  const read = (offset: number, budget: number) =>
    importDetails(
      store,
      id,
      new TestRailReader(cloud, new AbortController().signal, budget),
      { sourceProjectId: 3, mode: "preview", offset, limit: 2 },
      "project-owner"
    );
  for (const budget of [4, 5, 6]) {
    const first = await read(1, budget);
    const pages = [first];
    if (budget === 4) {
      expect(first).toMatchObject({ processed: 1, nextOffset: 2, issues: [], conflicts: 0 });
      pages.push(await read(first.nextOffset!, budget));
    }
    expect(pages.reduce((n, page) => n + page.conflicts, 0)).toBe(1);
    expect(pages.flatMap((page) => page.issues)).toMatchObject([
      { reason: "attachment-conflict", testId: 32 }
    ]);
  }
});

it("detects an attachment reassigned to a different test outside the current page", async () => {
  const src = detailsFixture();
  src.cases.push({ id: 26, title: "More", section_id: 1 });
  src.data.set("get_attachments_for_test/32", []);
  const { details, store, items } = await prepareDetails();
  expect((await details()).files.created).toBe(2);
  src.requests.length = 0;
  src.data.set("get_attachments_for_test/32", [{ ...src.first, test_id: 32, result_id: 4 }]);
  expect(await details({ offset: 2, limit: 1 })).toMatchObject({
    conflicts: 1,
    files: { created: 0 },
    issues: [{ reason: "attachment-conflict", testId: 32, resultId: 4 }]
  });
  expect(src.requests).not.toContain("get_attachment/81");
  expect((await items())[2].files[0].attachmentId).toBe("81");
  expect(store.railFiles.size).toBe(2);
});

it("keeps all previous evidence if one replacement fails and does not exceed per-result limits", async () => {
  const src = detailsFixture();
  const { details, store, items } = await prepareDetails();
  await details();
  const previous = await items();
  src.first.name = "new";
  src.data.set("get_attachment/81", () => new Response("wrong length"));
  for (const skipped of [0, 1, 3]) {
    const adjacent = Array.from({ length: skipped }, (_, i) => ({ ...src.first, id: i + 2 }));
    for (const file of adjacent)
      src.data.set("get_attachment/" + file.id, () => new Response("new"));
    src.data.set("get_attachments_for_test/31", [...adjacent, src.first]);
    const report = await details();
    expect(report).toMatchObject({ failed: 1, skipped, files: { created: 0, updated: 0 } });
    expect(report.issues.filter((issue) => issue.kind !== "error")).toEqual(
      skipped ? [{ runId: 17, testId: 31, reason: "attachments_skipped" }] : []
    );
    expect(await items()).toEqual(previous);
  }
  src.data.set("get_attachments_for_test/31", [{ ...src.first, id: 2, size: 2097152 }]);
  expect((await details()).issues).toContainEqual({
    runId: 17,
    testId: 31,
    kind: "error",
    reason: "attachment-limit"
  });
  expect(store.railFiles.size).toBe(2);
});

it("never publishes a half-staged snapshot when storage fails midway", async () => {
  detailsFixture();
  const dir = mkdtempSync(join(tmpdir(), "rail-staging-"));
  dirs.push(dir);
  const path = join(dir, "store.json");
  const store = createFileBackedAppStore(path);
  const { post } = await prepareDetails(server, store);
  try {
    const save = store.artifactObjects.putObject.bind(store.artifactObjects);
    let writes = 0;
    const spy = vi.spyOn(store.artifactObjects, "putObject").mockImplementation(async (arg) => {
      store.flushPersistence?.();
      if (++writes === 2) throw new Error("storage");
      return save(arg);
    });
    expect((await post()).statusCode).toBe(502);
    expect(writes).toBe(2);
    spy.mockRestore();
    expect(readFileSync(path, "utf8")).not.toContain("actor@example.test");
    expect(store.railFiles.size + store.milestones.size + store.railUsers.size).toBe(0);
  } finally {
    store.closePersistence?.();
  }
});

it("persists imported identities and evidence across restart and never promotes external users", async () => {
  detailsFixture();
  const directory = mkdtempSync(join(tmpdir(), "rail-details-"));
  dirs.push(directory);
  const file = join(directory, "store.json");
  const original = createFileBackedAppStore(file);
  const api = await prepareDetails(server, original);
  try {
    await api.details();
  } finally {
    original.closePersistence?.();
  }
  expect(readFileSync(file, "utf8")).not.toContain(server.apiKey);
  const reopened = createFileBackedAppStore(file);
  try {
    const next = await prepareDetails(server, reopened, api.id);
    expect(await next.details()).toMatchObject({
      files: { unchanged: 2 },
      milestones: { unchanged: 2 },
      users: { unchanged: 2 },
      conflicts: 0
    });
    const note = (await next.items())[0];
    expect((await next.read(next.path() + "/result-files/" + note.files[0].id)).body).toBe("note");
    expect([...reopened.users.values()].some((u) => u.email === "actor@example.test")).toBe(false);
  } finally {
    reopened.closePersistence?.();
  }
});

it("maintains one identity, parent, run link and file after every generated preview, update, reordering and failure", async () => {
  const src = detailsFixture();
  const { details, items, store, milestone, byRun, read, path } = await prepareDetails();
  await details();
  let seed = 5473;
  const id = (await items())[2].files[0].id;
  let expected = {
    user: "A. Tester",
    milestone: "Beta",
    file: "image.png",
    bytes: Buffer.from([0, 255, 1])
  };
  for (let n = 0; n < 36; n++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const action = seed % 5;
    const changed = {
      user: "User " + n,
      milestone: "Title " + n,
      file: "item" + n + ".png",
      bytes: Buffer.from([n, 0, 255])
    };
    src.members[0]!.name = changed.user;
    src.child.name = changed.milestone;
    src.first.name = changed.file;
    src.data.set(
      "get_attachment/81",
      () => new Response(action === 2 ? Buffer.alloc(1) : changed.bytes)
    );
    src.data.set(
      "get_attachments_for_test/31",
      action === 3 ? [src.note] : [src.note, src.first, { ...src.first }]
    );
    const report = await details({ mode: action === 1 ? "preview" : "apply" });
    if (action === 2) expect(report.failed).toBe(1);
    if (action !== 1)
      expected =
        action === 2 || action === 3
          ? { ...expected, user: changed.user, milestone: changed.milestone }
          : changed;
    expect(store.railUsers.size).toBe(2);
    expect(store.milestones.size).toBe(2);
    expect(store.railFiles.size).toBe(2);
    expect(milestone(6)).toMatchObject({ name: expected.milestone, parentId: milestone(5).id });
    expect(byRun(17).milestoneId).toBe(milestone(6).id);
    const entries = await items();
    expect(entries[0].testRail.createdByName).toBe(expected.user);
    expect(entries[2].files).toMatchObject([{ id, name: expected.file }]);
    expect((await read(path() + "/result-files/" + id)).rawPayload).toEqual(expected.bytes);
  }
});
