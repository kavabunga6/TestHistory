import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type {
  TestRailConnection,
  TestRailJob,
  TestRailAsset,
  TestRailProjectBatch,
  TestRailImportStage
} from "@testhistory/contracts";
import { createApiApp } from "../app.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createProject } from "../appTestHelpers.js";
import type { Row } from "./client.js";

const cloud: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://migration.testrail.io",
  email: "account@example.test",
  apiKey: "fictional-project-reader"
};
const server: TestRailConnection = {
  ...cloud,
  deployment: "server",
  baseUrl: "https://rail.example.test/qa/index.php"
};
const all: TestRailImportStage[] = ["cases", "authoring", "runs", "details"];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup(connection = cloud, size = 1, runCount = 1, store = createAppStore()) {
  const app = await createApiApp(store);
  apps.push(app);
  const project = await createProject(app);
  const headers = {
    "x-testhistory-project-scope": project.id,
    "x-testhistory-actor-id": "project-owner",
    "x-testhistory-scopes": "settings:write test-cases:write test-cases:read"
  };
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "rail.example.test");
  const stamp = 1700000000;
  const cases = Array.from({ length: size }, (_, i) => ({
    id: i + 1,
    title: "Case " + i,
    template_id: 12,
    section_id: 1,
    custom_value: i,
    custom_steps_separated: [{ shared_step_id: 9 }]
  }));
  const plan = {
    id: 1,
    name: "Plan",
    created_on: stamp,
    milestone_id: 3,
    entries: [{ id: "entry", runs: [{ id: 8, plan_id: 1, name: "Plan run", created_on: stamp }] }]
  };
  const runs = Array.from({ length: runCount - 1 }, (_, i) => ({
    id: 9 + i,
    name: "Run " + i,
    created_on: stamp
  }));
  const manifest = { id: 201, name: "log.txt", size: 3, result_id: 200, test_id: 100 };
  const data: Row = {
    "get_project/3": { id: 3, suite_mode: 1, name: "Source" },
    "get_sections/3": [{ id: 1, name: "Folder" }],
    "get_cases/3": cases,
    get_case_fields: [{ id: 1, label: "Value", type_id: 2, system_name: "custom_value" }],
    "get_shared_steps/3": [{ id: 9, title: "Login" }],
    "get_shared_step/9": { id: 9, project_id: 3, custom_steps_separated: [{ content: "Sign in" }] },
    "get_templates/3": [{ id: 12, name: "Mobile" }],
    get_statuses: [{ id: 1, label: "Passed" }],
    "get_plans/3": [{ id: 1 }],
    "get_plan/1": plan,
    "get_runs/3": runs,
    "get_runs/3&is_completed=0": [],
    "get_milestones/3": [{ id: 3, name: "July" }],
    "get_users/3": [{ id: 5, name: "Alice" }],
    "get_attachment/201": new Uint8Array([7, 0, 1]),
    "get_attachment/30": new Uint8Array([0, 5])
  };
  for (let i = 0; i < runCount; i++) {
    const tests = cases
      .filter((_, idx) => idx % runCount === i)
      .map(({ id }) => ({ id: 99 + id, case_id: id }));
    data["get_tests/" + (8 + i)] = tests;
    data["get_results_for_run/" + (8 + i)] = tests.map(({ id }) => ({
      test_id: id,
      id: 100 + id,
      status_id: 1,
      created_by: 5,
      created_on: stamp
    }));
  }
  for (const c of cases) {
    data["get_attachments_for_case/" + c.id] =
      c.id === 1 ? [{ id: 30, name: "case.txt", size: 2 }] : [];
    data["get_attachments_for_test/" + (99 + c.id)] = c.id === 1 ? [manifest] : [];
  }
  const paths: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(init.method).toBe("GET");
    const path = url.split("?/api/v2/")[1]!;
    paths.push(path);
    const value = data[path];
    if (value instanceof Uint8Array) return new Response(new Uint8Array(value));
    if (typeof value === "function") return value(init.signal);
    if (value === undefined) return new Response(connection.apiKey, { status: 404 });
    return Response.json(value);
  });
  const url = "/api/v1/projects/" + project.id + "/integrations/testrail/import-project";
  const send = (fields: Row = {}, auth: Record<string, string> = headers) =>
    app.inject({
      method: "POST",
      url,
      headers: auth,
      payload: { ...connection, sourceProjectId: 3, mode: "preview", ...fields }
    });
  const batch = async (fields: Row = {}) => {
    const response = await send(fields);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).not.toContain(connection.apiKey);
    expect(response.body).not.toContain(connection.email);
    return response.json<TestRailProjectBatch>();
  };
  async function move(mode: "apply" | "preview", stages?: TestRailImportStage[], until = 100) {
    const batches: TestRailProjectBatch[] = [];
    const seen = new Set<string>();
    let continuation: string | undefined;
    do {
      const result = await batch({ mode, stages, continuation });
      batches.push(result);
      continuation = result.continuation;
      if (continuation) {
        expect(seen.has(continuation)).toBe(false);
        seen.add(continuation);
        delete result.continuation;
      }
    } while (continuation && batches.length < until);
    return batches;
  }
  const sizes = () =>
    [
      store.testCases,
      store.caseFolderSets,
      store.caseRevisions,
      store.railFields,
      store.caseLibrary,
      store.testRuns,
      store.testPlans,
      store.manualResults,
      store.railUsers,
      store.milestones,
      store.railFiles
    ].map((s) => s.size);
  return { app, project, batch, send, move, sizes, headers, store, data, paths, cases, manifest };
}

it.each([cloud, server])(
  "previews a complete $deployment move into an empty project without persisting anything",
  async (connection) => {
    const { move, sizes, store, paths, cases, data } = await setup(connection);
    const audits = store.securityAuditEvents.length;
    const preview = await move("preview");
    expect(preview).toMatchObject([
      { stage: "cases", report: { created: 1, folders: 1, files: 1 } },
      {
        stage: "authoring",
        report: {
          templates: { created: 1 },
          sharedSteps: { created: 1 },
          fields: { created: 1 },
          cases: { updated: 1 },
          missingCases: 0
        }
      },
      {
        stage: "runs",
        report: {
          plans: { created: 1 },
          runs: { created: 1 },
          results: { created: 1 },
          missingCases: 0
        }
      },
      {
        stage: "details",
        report: {
          processed: 1,
          users: { created: 1 },
          milestones: { created: 1 },
          linkedPlans: 1,
          linkedRuns: 1,
          files: { created: 1 }
        }
      }
    ]);
    expect(preview.every(({ report }) => report.status === "complete")).toBe(true);
    expect(paths).not.toContain("get_attachment/201");
    expect(sizes().every((n) => n === 0)).toBe(true);
    expect(store.securityAuditEvents).toHaveLength(audits);
    const saved = await move("apply", all.slice().reverse());
    expect(saved).toEqual(
      preview.map(({ stage, report }) => ({ stage, report: { ...report, mode: "apply" } }))
    );
    const current = sizes();
    const events = store.securityAuditEvents.length;
    const record = [...store.testCases.values()][0]!;
    expect(record.testRailImport?.authoring?.sharedSteps).toHaveLength(1);
    expect(record.customFields.Value).toBe("0");
    expect([...store.testRuns.values()][0]?.cases[0]?.id).toBe(record.id);
    expect([...store.railFiles.values()][0]?.resultId).toBe(200);
    expect(await move("apply")).toMatchObject([
      { report: { unchanged: 1 } },
      { report: { cases: { unchanged: 1 } } },
      { report: { results: { unchanged: 1 } } },
      { report: { files: { unchanged: 1 } } }
    ]);
    expect(sizes()).toEqual(current);
    expect(store.securityAuditEvents).toHaveLength(events);
    cases[0]!.custom_value = 11;
    (data["get_results_for_run/8"] as Row[]).push({
      id: 202,
      test_id: 100,
      created_on: 1700000002,
      status_id: 1
    });
    (data["get_attachments_for_test/100"] as Row[]).push({
      id: 203,
      result_id: 202,
      name: "new.txt",
      size: 1
    });
    data["get_attachment/203"] = new Uint8Array([4]);
    const next = await move("preview");
    expect(next).toMatchObject([
      { report: { unchanged: 1 } },
      { report: { cases: { updated: 1 } } },
      { report: { results: { created: 1, unchanged: 1 } } },
      { report: { files: { created: 1, unchanged: 1 } } }
    ]);
    expect(sizes()).toEqual(current);
    expect(await move("apply")).toEqual(
      next.map(({ stage, report }) => ({ stage, report: { ...report, mode: "apply" } }))
    );
  }
);

it("distinguishes local persistence failure from a remote outage and restarts safely", async () => {
  const { send, move, store, sizes } = await setup();
  store.flushPersistence = () => {
    throw new Error("local storage error");
  };
  const failed = await send({ mode: "apply" });
  expect(failed.statusCode).toBe(500);
  expect(failed.json()).toEqual({ reason: "save_failed" });
  expect(sizes().every((n) => n === 0)).toBe(true);
  delete store.flushPersistence;
  expect((await move("apply")).every(({ report }) => !report.failed)).toBe(true);
  expect(store.testCases.size).toBe(1);
});

it("consumes a continuation exactly once and binds source, mode, choice, credentials, permissions and expiry", async () => {
  const { batch, send, paths, headers, sizes } = await setup();
  for (const invalid of [
    { mode: ["apply"] },
    { stages: [] },
    { stages: "cases" },
    { stages: [["cases"]] },
    { stages: ["cases", "cases"] },
    { stages: ["unknown"] },
    { stage: "details" },
    { offset: 0 },
    { cursor: {} },
    { continuation: 42 }
  ]) {
    expect((await send(invalid)).statusCode).toBe(400);
  }
  expect((await send({}, {})).statusCode).toBe(401);
  expect(paths).toHaveLength(0);
  const { continuation } = await batch();
  expect(continuation).toBeTruthy();
  paths.length = 0;
  for (const wrong of [
    { stages: ["cases"] },
    { sourceProjectId: 4 },
    { apiKey: "another-key" },
    { email: "other@example.test" },
    { mode: "apply" },
    server
  ]) {
    expect((await send({ ...wrong, continuation })).statusCode).toBe(409);
  }
  expect(
    (await send({ continuation }, { ...headers, "x-testhistory-scopes": "test-cases:write" }))
      .statusCode
  ).toBe(403);
  expect(paths).toHaveLength(0);
  const next = await batch({ continuation });
  expect(next.stage).toBe("authoring");
  expect((await send({ continuation })).statusCode).toBe(409);
  const spy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 610000);
  expect((await send({ continuation: next.continuation })).statusCode).toBe(409);
  spy.mockRestore();
  expect(sizes().every((n) => !n)).toBe(true);
});

it("resumes each interrupted stage and reports missing records and transient errors without duplicating successful writes", async () => {
  const { move, store, data, paths } = await setup(server);
  delete data["get_attachment/201"];
  const partial = await move("apply");
  expect(partial[3]?.report).toMatchObject({
    status: "partial",
    failed: 1,
    issues: [{ runId: 8, testId: 100, kind: "error" }]
  });
  const revisions = store.caseRevisions.size;
  data["get_attachment/201"] = new Uint8Array([7, 0, 1]);
  paths.length = 0;
  expect(await move("apply", ["details"])).toMatchObject([
    { stage: "details", report: { files: { created: 1 } } }
  ]);
  expect(paths).not.toContain("get_cases/3");
  expect(paths).not.toContain("get_plans/3");
  expect(store.caseRevisions.size).toBe(revisions);
  expect(store.railFiles.size).toBe(1);
  delete data.get_case_fields;
  const limited = await move("preview", ["runs", "authoring"]);
  expect(limited).toMatchObject([
    {
      stage: "authoring",
      report: { status: "partial", issues: [{ reason: "authoring_unavailable", kind: "error" }] }
    },
    { stage: "runs", report: { results: { unchanged: 1 } } }
  ]);
});

it("keeps all generated subsets, order, partial stops and retries idempotent after every operation", async () => {
  const { move, sizes, store } = await setup();
  let seed = 315;
  const random = (max: number) =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % max;
  let previous = sizes();
  for (let mask = 1; mask < 16; mask++) {
    const selected = all.filter((_, i) => mask & (1 << i));
    const input = selected.slice().reverse();
    const before = sizes();
    const preview = await move("preview", input);
    expect(preview.map((b) => b.stage)).toEqual(selected);
    expect(sizes()).toEqual(before);
    const count = 1 + random(selected.length);
    const prefix = await move("apply", input, count);
    expect(prefix.map((b) => b.stage)).toEqual(selected.slice(0, count));
    const restart = selected.slice(count - 1);
    await move("apply", restart);
    const after = sizes();
    expect(after.every((size, index) => size >= previous[index]!)).toBe(true);
    expect(store.testCases.size).toBe(1);
    expect(store.testPlans.size).toBeLessThanOrEqual(1);
    expect(store.testRuns.size).toBeLessThanOrEqual(1);
    expect(store.railFiles.size).toBeLessThanOrEqual(1);
    const revisions = store.caseRevisions.size;
    await move("apply", input);
    expect(sizes()).toEqual(after);
    expect(store.caseRevisions.size).toBe(revisions);
    previous = after;
  }
  expect(store.caseLibrary.size).toBe(2);
  expect(store.caseRevisions.size).toBe(2);
});

it("reconciles an unacknowledged case batch on restart and rejects its old continuation", async () => {
  const { batch, send, move, store } = await setup(server, 51);
  const interrupted = await batch({ mode: "apply" });
  expect(interrupted).toMatchObject({ stage: "cases", report: { created: 50, nextOffset: 50 } });
  expect(store.caseRevisions.size).toBe(50);
  const preview = await move("preview", ["cases", "authoring"]);
  expect(preview).toMatchObject([
    { report: { unchanged: 50 } },
    { report: { created: 1 } },
    { report: { missingCases: 0, cases: { updated: 51 } } }
  ]);
  expect((await send({ mode: "apply", continuation: interrupted.continuation })).statusCode).toBe(
    409
  );
  expect(store.caseRevisions.size).toBe(50);
  await move("apply", ["cases", "authoring"]);
  expect(store.testCases.size).toBe(51);
  expect(store.caseRevisions.size).toBe(102);
  expect(store.testRuns.size).toBe(0);
  expect(store.railUsers.size).toBe(0);
});

it("previews and applies multiple pages in every phase and keeps all dependencies across boundaries", async () => {
  const { move, store, sizes } = await setup(cloud, 103, 7);
  const preview = await move("preview", all);
  expect(preview.map((item) => item.stage)).toEqual([
    "cases",
    "cases",
    "cases",
    "authoring",
    "authoring",
    "runs",
    "runs",
    "details",
    "details",
    "details",
    "details",
    "details"
  ]);
  expect(preview.flatMap((item) => item.report.issues)).toEqual([]);
  expect(sizes().every((n) => !n)).toBe(true);
  const saved = await move("apply", all);
  expect(saved).toEqual(
    preview.map(({ stage, report }) => ({ stage, report: { ...report, mode: "apply" } }))
  );
  expect(store.caseRevisions.size).toBe(206);
  expect(store.testRuns.size).toBe(7);
  expect(store.manualResults.size).toBe(103);
  expect(store.railFiles.size).toBe(1);
}, 20000);

type Setup = Awaited<ReturnType<typeof setup>>;
function jobApi({ app, project, headers }: Setup) {
  const prefix = "/api/v1/projects/" + project.id + "/integrations/testrail";
  const request = async (path: string, body?: Row, auth: Record<string, string> = headers) => {
    const res = await app.inject({
      method: body ? "POST" : "GET",
      url: prefix + path,
      headers: auth,
      ...(body ? { payload: body } : {})
    });
    if (!path.endsWith("/file")) {
      expect(res.body).not.toContain(cloud.apiKey);
      expect(res.body).not.toContain(cloud.email);
      expect(res.body).not.toContain("encryptedConnection");
    }
    return res;
  };
  const submit = async (body: Row, code = 202, path = "/jobs") => {
    const res = await request(path, body);
    expect(res.statusCode, res.body).toBe(code);
    expect(res.headers["cache-control"]).toBe("no-store");
    return res.json<{ job: TestRailJob }>().job;
  };
  const wait = async (id: string) => {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      const res = await request("/jobs/" + id);
      expect(res.statusCode, res.body).toBe(200);
      const job = res.json<{ job: TestRailJob }>().job;
      if (job.status !== "running") return job;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("Job did not settle");
  };
  return { request, submit, wait };
}

function archiveFixtures({ data, cases }: Setup) {
  Object.assign(data, {
    "get_suites/3": [{ id: 4, name: "Catalog", is_master: true }],
    get_case_types: [{ id: 5, name: "Functional" }],
    get_priorities: [{ id: 6, name: "High" }],
    get_result_fields: [{ id: 9, type_id: 1, label: "Device", system_name: "custom_device" }],
    "get_configs/3": [{ id: 7, name: "Browser", configs: [{ id: 91, name: "Chrome" }] }],
    "get_attachment/21": new Uint8Array([0, 5]),
    "get_attachments_for_section/1": [{ id: 21, section_id: 1, size: 2, name: "section.log" }],
    "get_attachments_for_plan/1": [{ id: 21, plan_id: 1, size: 2, name: "plan.log" }],
    "get_attachments_for_plan_entry/1/entry": [
      { id: 21, entry_id: "entry", size: 2, name: "entry.log" }
    ],
    "get_attachments_for_run/8": [{ id: 21, run_id: 8, size: 2, name: "run.log" }]
  });
  (data["get_results_for_run/8"] as Row[])[0]!.custom_device = "ios";
  for (const item of cases) {
    data["get_history_for_case/" + item.id] = {
      history: [
        {
          id: 29,
          case_id: item.id,
          type_id: 6,
          user_id: 5,
          created_on: 1700000000,
          changes: [{ field: "title", old_value: "Old", new_value: "New" }]
        }
      ]
    };
  }
}

it.each([cloud, server])(
  "runs all five stages on $deployment without another client request and preserves the archive",
  async (connection) => {
    const ctx = await setup(connection);
    archiveFixtures(ctx);
    const { request, submit, wait } = jobApi(ctx);
    const repo = ctx.store.repositories.railMigration;
    const start = { ...connection, sourceProjectId: 3, mode: "preview" };
    const preview = await submit(start);
    await vi.waitFor(
      async () =>
        expect((await repo.findJob(ctx.project.id, preview.id))?.job.status).not.toBe("running"),
      { timeout: 5000 }
    );
    const result = await wait(preview.id);
    expect(result.status, JSON.stringify(result)).toBe("completed");
    expect(result.reports.extras).toMatchObject({
      changes: { created: 1 },
      files: { created: 4 },
      planEntries: { created: 1 },
      suites: { created: 1 },
      resultValues: { created: 1 }
    });
    expect(ctx.sizes().every((n) => !n)).toBe(true);
    expect(ctx.paths).not.toContain("get_attachment/21");
    expect((await request("/archive")).json().items).toEqual([]);
    const options = { ...start, previousJobId: preview.id, mode: "apply" };
    await submit({ ...options, sourceProjectId: 1 }, 409);
    const applied = await wait((await submit(options)).id);
    expect(applied.status, JSON.stringify(applied)).toBe("completed");
    const items = (await request("/archive?limit=100")).json<{ items: TestRailAsset[] }>().items;
    const change = items.find((a) => a.kind === "change")!;
    expect(change.ownerId).toBe([...ctx.store.testCases.keys()][0]);
    expect(change.data.changes).toEqual([{ field: "title", old_value: "Old", new_value: "New" }]);
    expect(
      items.some((i) => i.kind === "resultValues" && JSON.stringify(i.data).includes("ios"))
    ).toBe(true);
    const page = (await request("/archive?limit=2&kind=file")).json();
    expect(page.nextOffset).toBe(2);
    const file = page.items[0];
    const download = await request("/archive/" + file.id + "/file");
    expect(download.rawPayload).toEqual(Buffer.from([0, 5]));
    expect(download.headers["content-disposition"]).toContain("attachment;");
    expect((await request("/archive/" + change.id + "/file")).statusCode).toBe(404);
    const sizes = ctx.sizes();
    const repeated = await wait((await submit(options)).id);
    expect(repeated.status, JSON.stringify(repeated)).toBe("completed");
    expect(repeated.reports.extras).toMatchObject({
      changes: { unchanged: 1 },
      files: { unchanged: 4 },
      planEntries: { unchanged: 1 }
    });
    expect(ctx.sizes()).toEqual(sizes);
    expect((await request("/archive?limit=100")).json().items).toEqual(items);
    const saved = JSON.stringify(await repo.listJobs(ctx.project.id));
    for (const secret of [connection.email, connection.baseUrl, connection.apiKey])
      expect(saved).not.toContain(secret);
    const invalid = await request("/jobs/" + applied.id + "/resume", {});
    expect(invalid.statusCode).toBe(409);
  }
);

it("keeps the legacy connection prompt for a memory-only job without a deployment key", async () => {
  vi.stubEnv("TESTHISTORY_INTEGRATION_MASTER_KEY", undefined);
  const ctx = await setup(cloud, 53);
  const { submit, request } = jobApi(ctx);
  const options = { ...cloud, sourceProjectId: 3, mode: "apply", stages: ["cases"] };
  let release!: () => void;
  const read = new Promise<void>((resolve) => {
    release = resolve;
  });
  ctx.data["get_attachments_for_case/52"] = (signal: AbortSignal) =>
    new Promise((_, reject) => {
      release();
      signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
    });
  const { id } = await submit(options);
  await read;
  expect(ctx.store.testCases.size).toBe(51);
  await submit(options, 409);
  const record = (await request("/jobs/" + id)).json().job;
  expect(record.reports.cases.processed).toBe(50);
  await ctx.app.close();
  apps.splice(apps.indexOf(ctx.app), 1);
  ctx.app = await createApiApp(ctx.store);
  apps.push(ctx.app);
  const api = jobApi(ctx);
  const restored = (await api.request("/jobs")).json().items[0];
  expect(restored).toMatchObject({
    id,
    status: "paused",
    needsConnection: true,
    batches: 1,
    reason: "interrupted"
  });
  const resume = "/jobs/" + id + "/resume";
  await api.submit({}, 409, resume);
  await api.submit(server, 409, resume);
  ctx.paths.length = 0;
  ctx.data["get_attachments_for_case/52"] = [];
  await api.submit(cloud, 200, resume);
  const finished = await api.wait(id);
  expect(finished).toMatchObject({
    status: "completed",
    batches: 2,
    reports: { cases: { created: 52, unchanged: 1, processed: 53 } }
  });
  expect(ctx.paths).not.toContain("get_attachments_for_case/1");
  expect(ctx.store.testCases.size).toBe(53);
  expect(ctx.store.caseRevisions.size).toBe(53);
  expect(finished.log).toContainEqual({
    reason: "interrupted",
    stage: "cases",
    batch: 2,
    kind: "event"
  });
}, 20000);

it.each([cloud, server])(
  "distinguishes errors and skipped objects in one $deployment job batch",
  async (connection) => {
    const ctx = await setup(connection, 3);
    const { submit, wait } = jobApi(ctx);
    ctx.data["get_cases/3"] = [{ ...ctx.cases[0], is_deleted: true }, ...ctx.cases.slice(1)];
    ctx.data["get_attachments_for_case/2"] = [{ id: 45, name: "test.txt", size: 0 }];
    for (const mode of ["preview", "apply"]) {
      const { id } = await submit({ ...connection, sourceProjectId: 3, stages: ["cases"], mode });
      const job = await wait(id);
      expect(job.reports.cases).toMatchObject({
        processed: 3,
        skipped: 1,
        failed: 1,
        noticeCount: 1,
        created: 1
      });
      expect(job.log).toEqual([
        { stage: "cases", batch: 1, caseId: 1, reason: "deleted", kind: "notice" },
        { stage: "cases", batch: 1, caseId: 2, reason: "attachment-size", kind: "error" }
      ]);
    }
  }
);

it("enforces project permissions and reports source errors without leaking credentials", async () => {
  const ctx = await setup();
  const { request, submit, wait } = jobApi(ctx);
  const input = { ...cloud, sourceProjectId: 3, mode: "apply", stages: ["cases"] };
  for (const bad of [
    { mode: 1 },
    { stages: [] },
    { stages: ["cases", "cases"] },
    { stages: ["unknown"] },
    { offset: 99 },
    { sourceProjectId: "3" },
    { estimates: { cases: -1 } }
  ]) {
    await submit({ ...input, ...bad }, 400);
  }
  ctx.data["get_project/3"] = () => new Response(cloud.apiKey, { status: 401 });
  const failed = await wait((await submit(input)).id);
  expect(failed).toMatchObject({
    status: "failed",
    reason: "http-401",
    needsConnection: true,
    log: [{ reason: "http-401", kind: "event" }]
  });
  for (const [path, payload] of [
    ["/jobs", input],
    ["/jobs"],
    ["/jobs/" + failed.id],
    ["/jobs/" + failed.id + "/resume", cloud],
    ["/archive"],
    ["/archive/abcd/file"]
  ] as const) {
    expect((await request(path, payload, {})).statusCode).toBe(401);
    expect(
      (await request(path, payload, { ...ctx.headers, "x-testhistory-scopes": "settings:write" }))
        .statusCode
    ).toBe(403);
  }
  ctx.data["get_project/3"] = { id: 3, suite_mode: 1, name: "Source" };
  await submit(cloud, 200, "/jobs/" + failed.id + "/resume");
  expect((await wait(failed.id)).status).toBe("completed");
  archiveFixtures(ctx);
  ctx.data["get_attachments_for_section/1"] = [
    { id: 22, name: "../file", size: 1 },
    { id: 23, project_id: 7, name: "foreign", size: 1 }
  ];
  ctx.data["get_history_for_case/1"] = [
    { id: 1, created_on: 1, type_id: 6, changes: [{ old_value: cloud.apiKey }] }
  ];
  const partial = await wait((await submit({ ...input, stages: ["extras"] })).id);
  expect(partial.status).toBe("partial");
  expect(partial.log).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sectionId: 1, reason: "invalid-attachment", kind: "error" }),
      expect.objectContaining({ caseId: 1, reason: "invalid-response", kind: "error" })
    ])
  );
  expect(ctx.paths).not.toContain("get_attachment/22");
  expect(ctx.paths).not.toContain("get_attachment/23");
  expect((await request("/archive?kind=change")).json().items).toEqual([]);
  expect((await request("/jobs")).json().items.every((j: TestRailJob) => !j.log.length)).toBe(true);
});

it("keeps a single durable cursor across generated pause, race and resume sequences", async () => {
  vi.stubEnv("TESTHISTORY_INTEGRATION_MASTER_KEY", "synthetic-master-for-rail-sequences-123");
  const ctx = await setup(cloud, 51);
  const api = jobApi(ctx);
  const start = { ...cloud, sourceProjectId: 3, mode: "preview", stages: ["cases", "runs"] };
  const signalPath = "get_attachments_for_case/51";
  let calls = 0;
  ctx.data[signalPath] = (signal: AbortSignal) =>
    new Promise((_, reject) => {
      calls++;
      signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
    });
  const { id } = await api.submit(start);
  const path = "/jobs/" + id;
  let seed = 931;
  let running = true;
  let expectedCalls = 1;
  for (let n = 0; n < 28; n++) {
    if (running)
      await vi.waitFor(() => expect(calls).toBe(expectedCalls), { timeout: 3000, interval: 10 });
    seed = (seed * 16807) % 2147483647;
    const op = seed % 5;
    if (op < 2) {
      await api.submit({}, 200, path + "/pause");
      running = false;
    } else if (op < 4) {
      const requests = await Promise.all([
        api.request(path + "/resume", {}),
        api.request(path + "/resume", {})
      ]);
      expect(requests.map((r) => r.statusCode).sort()).toEqual(running ? [409, 409] : [200, 409]);
      if (!running) expectedCalls++;
      running = true;
    } else
      await api.submit({ ...cloud, baseUrl: "https://other.testrail.io" }, 409, path + "/resume");
    const state = (await api.request(path)).json().job;
    expect(state).toMatchObject({
      status: running ? "running" : "paused",
      batches: 1,
      reports: { cases: { processed: 50, created: 50 } }
    });
    expect(ctx.sizes().every((n) => !n)).toBe(true);
    expect((await api.request("/jobs")).json().items.length).toBe(1);
  }
  await api.submit({}, 200, path + "/pause");
  ctx.data[signalPath] = [];
  await api.submit({}, 200, path + "/resume");
  const completed = await api.wait(id);
  expect(completed).toMatchObject({
    status: "completed",
    reports: { cases: { processed: 51 }, runs: { missingCases: 0, runs: { created: 1 } } }
  });
  expect(ctx.sizes().every((n) => !n)).toBe(true);
}, 20000);

it("recovers an expired lease once and keeps batch issues bounded", async () => {
  const ctx = await setup();
  const api = jobApi(ctx);
  const { id } = await api.submit({
    ...cloud,
    sourceProjectId: 3,
    mode: "preview",
    stages: ["cases"]
  });
  await api.wait(id);
  const repo = ctx.store.repositories.railMigration;
  const previous = (await repo.findJob(ctx.project.id, id))!;
  const log = Array.from({ length: 2000 }, (_, i) => ({
    stage: "cases" as const,
    batch: i + 1,
    reason: "duplicate"
  }));
  await repo.saveJob(
    {
      ...previous,
      job: { ...previous.job, status: "running", log },
      version: previous.version + 1,
      leaseUntil: new Date(0).toISOString()
    },
    previous.version
  );
  const states = await Promise.all(Array.from({ length: 4 }, () => api.request("/jobs/" + id)));
  for (const response of states) {
    const job = response.json().job;
    expect(job).toMatchObject({
      status: "paused",
      needsConnection: true,
      reason: "interrupted",
      omitted: 1
    });
    expect(job.log).toHaveLength(2000);
  }
  expect((await repo.findJob(ctx.project.id, id))?.version).toBe(previous.version + 2);
});

const masterEnv = "TESTHISTORY_INTEGRATION_MASTER_KEY";
const master = "synthetic-master-for-rail-file-tests-456";
async function closeApi(app: FastifyInstance) {
  await app.close();
  apps.splice(apps.indexOf(app), 1);
}

async function reopen(ctx: Setup, file: string) {
  ctx.store = createFileBackedAppStore(file);
  ctx.app = await createApiApp(ctx.store);
  apps.push(ctx.app);
  await ctx.app.ready();
}

it.each([cloud, server])(
  "resumes a $deployment job from disk without a browser or another request",
  async (connection) => {
    vi.stubEnv(masterEnv, master);
    const dir = mkdtempSync(join(tmpdir(), "rail-restart-"));
    const file = join(dir, "state.json");
    const ctx = await setup(connection, 53, 1, createFileBackedAppStore(file));
    try {
      let started = false;
      const waitPath = "get_attachments_for_case/52";
      ctx.data[waitPath] = (signal: AbortSignal) =>
        new Promise((_, reject) => {
          started = true;
          signal.addEventListener("abort", () => reject(new Error("stop")), { once: true });
        });
      const api = jobApi(ctx);
      const { id } = await api.submit({
        ...connection,
        mode: "apply",
        sourceProjectId: 3,
        stages: ["cases"]
      });
      await vi.waitFor(() => expect(started).toBe(true), { timeout: 10000 });
      const before = (await ctx.store.repositories.railMigration.findJob(ctx.project.id, id))!;
      expect(before.position.offset).toBe(50);
      expect(before.encryptedConnection).toMatch(/^v1\./);
      expect(ctx.store.testCases.size).toBe(51);
      for (const path of ["/jobs", "/jobs/" + id]) {
        const res = await api.request(path);
        expect(res.body).not.toContain(before.encryptedConnection!);
      }
      await closeApi(ctx.app);
      const snapshot = readFileSync(file, "utf8");
      expect(snapshot).toContain(before.encryptedConnection);
      for (const secret of [connection.apiKey, connection.email, master])
        expect(snapshot).not.toContain(secret);
      ctx.data[waitPath] = [];
      ctx.paths.length = 0;
      await reopen(ctx, file);
      const repo = ctx.store.repositories.railMigration;
      await vi.waitFor(
        async () => expect((await repo.findJob(ctx.project.id, id))?.job.status).toBe("completed"),
        { timeout: 6000 }
      );
      const done = (await repo.findJob(ctx.project.id, id))!;
      expect(done.encryptedConnection).toBeUndefined();
      expect(done.job).toMatchObject({
        id,
        batches: 2,
        reports: { cases: { processed: 53, created: 52, unchanged: 1 } }
      });
      expect(done.job.log).toContainEqual({
        stage: "cases",
        batch: 2,
        reason: "recovered",
        kind: "event"
      });
      expect(ctx.paths).not.toContain("get_attachments_for_case/1");
      expect(ctx.store.caseRevisions.size).toBe(53);
      expect(ctx.store.testCases.size).toBe(53);
      expect(readFileSync(file, "utf8")).not.toContain(before.encryptedConnection!);
      await closeApi(ctx.app);
      ctx.paths.length = 0;
      await reopen(ctx, file);
      expect((await jobApi(ctx).request("/jobs")).json().items).toHaveLength(1);
      expect(ctx.paths).toEqual([]);
    } finally {
      if (apps.includes(ctx.app)) await closeApi(ctx.app);
      rmSync(dir, { recursive: true, force: true });
    }
  },
  25000
);

it("does not start a durable migration without a usable master key and honors a deliberate pause across restarts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rail-paused-"));
  const file = join(dir, "state.json");
  const ctx = await setup(cloud, 1, 1, createFileBackedAppStore(file));
  try {
    const options = { ...cloud, sourceProjectId: 3, mode: "preview", stages: ["cases"] };
    const api = jobApi(ctx);
    for (const key of [undefined, "", "x".repeat(31)]) {
      vi.stubEnv(masterEnv, key);
      const response = await api.request("/jobs", options);
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ reason: "encryption_required" });
      expect(ctx.paths).toEqual([]);
      expect(ctx.store.railJobs.size).toBe(0);
    }
    vi.stubEnv(masterEnv, master);
    const original = ctx.data["get_project/3"];
    ctx.data["get_project/3"] = (signal: AbortSignal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("stop")), { once: true });
      });
    const { id } = await api.submit(options);
    const path = "/jobs/" + id;
    const paused = await api.submit({}, 200, path + "/pause");
    expect(paused).toMatchObject({ status: "paused", needsConnection: false });
    await closeApi(ctx.app);
    ctx.paths.length = 0;
    ctx.data["get_project/3"] = original;
    await reopen(ctx, file);
    const fresh = jobApi(ctx);
    expect((await fresh.request(path)).json().job).toMatchObject({
      status: "paused",
      needsConnection: false
    });
    expect(ctx.paths).toEqual([]);
    vi.stubEnv(masterEnv, undefined);
    await fresh.submit(cloud, 503, path + "/resume");
    vi.stubEnv(masterEnv, master);
    await fresh.submit({}, 200, path + "/resume");
    expect((await fresh.wait(id)).status).toBe("completed");
    expect(ctx.store.testCases.size).toBe(0);
  } finally {
    if (apps.includes(ctx.app)) await closeApi(ctx.app);
    rmSync(dir, { recursive: true, force: true });
  }
}, 10000);
