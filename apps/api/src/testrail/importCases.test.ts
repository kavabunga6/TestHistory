import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { TestRailCaseImportReport, TestRailConnection } from "@testhistory/contracts";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { type Row } from "./client.js";

const cloud: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://team.testrail.io/",
  email: "source@example.test",
  apiKey: "fictional-test-key"
};
const server: TestRailConnection = {
  ...cloud,
  deployment: "server",
  baseUrl: "https://qa.example.test/rail/index.php"
};
const applications: FastifyInstance[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const app of applications.splice(0)) await app.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function source() {
  const section = { id: 11, parent_id: 10, name: "Child" };
  const row: Row = {
    id: 25,
    section_id: 11,
    title: "Авторизация",
    custom_preconds: "Аккаунт",
    custom_steps_separated: [
      { shared_step_id: 42 },
      { content: "Открыть [файл](index.php?/attachments/get/88)", expected: "OK" }
    ]
  };
  const data = new Map<string, unknown>(
    Object.entries({
      "get_project/2": { id: 2, suite_mode: 1, name: "Team" },
      "get_sections/2": [
        section,
        { id: 10, name: "Root" },
        { id: 12, name: "Empty", parent_id: 10 }
      ],
      "get_cases/2": [row],
      "get_shared_step/42": {
        id: 42,
        project_id: 2,
        custom_steps_separated: [{ content: "Вход", expected: "Готово" }]
      },
      "get_attachments_for_case/25": [
        { id: "f-1", legacy_id: 88, size: 3, name: "file.bin", case_id: 25 }
      ],
      "get_attachment/f-1": Buffer.from([0, 1, 255])
    })
  );
  const requests: string[] = [];
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "qa.example.test");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push(url);
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(init.redirect).toBe("manual");
    const path = url.split("?/api/v2/")[1]!;
    const result = data.get(path);
    if (typeof result === "function") return result();
    if (Buffer.isBuffer(result)) return new Response(new Uint8Array(result));
    if (!data.has(path)) return new Response(cloud.apiKey, { status: 404 });
    return Response.json(result);
  });
  return { data, row, section, requests };
}

async function setup(store = createAppStore(), projectId?: string) {
  const app = await createApiApp(store);
  applications.push(app);
  const id = projectId ?? (await createProject(app)).id;
  const headers = {
    "x-testhistory-project-scope": id,
    "x-testhistory-actor-id": "project-owner",
    "x-testhistory-scopes": "settings:write test-cases:write test-cases:read"
  };
  const url = "/api/v1/projects/" + id + "/integrations/testrail/import-cases";
  const send = (payload: Row = {}, auth: Record<string, string> = headers) =>
    app.inject({
      method: "POST",
      url,
      headers: auth,
      payload: { ...cloud, sourceProjectId: 2, mode: "apply", ...payload }
    });
  async function run(payload: Row = {}) {
    const response = await send(payload);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).not.toContain(cloud.apiKey);
    const { report } = response.json<{ report: TestRailCaseImportReport }>();
    expect(report.processed).toBe(
      report.created +
        report.updated +
        report.unchanged +
        report.skipped +
        report.failed +
        report.conflicts
    );
    return report;
  }
  const current = () => [...store.testCases.values()][0]!;
  const file = (caseId: string, fileId: string) =>
    app.inject({
      method: "GET",
      url: "/api/v1/test-cases/" + caseId + "/files/" + fileId + "?projectId=" + id,
      headers
    });
  return { app, store, id, headers, send, run, current, file };
}

it.each([cloud, server])(
  "recovers $deployment case files and revisions after ambiguous commits without duplicate writes",
  async (input) => {
    const { row, data } = source();
    const { store, run, current, file, app, id, headers } = await setup();
    const db = createAppStore();
    const objects = new Map<string, Uint8Array>();
    const find = db.repositories.testCases.findById;
    let offline = false;
    let failure: "rollback" | "lost" | undefined;
    let attempts = 0;
    store.driver = "postgres";
    store.repositories.caseAuthoring = db.repositories.caseAuthoring;
    store.repositories.testCaseHistory = db.repositories.testCaseHistory;
    store.repositories.testCases = {
      ...db.repositories.testCases,
      async findById(projectId, caseId) {
        if (offline) throw new Error("read unavailable");
        return find(projectId, caseId);
      },
      files: {
        async replace() {
          throw new Error("write outside transaction");
        },
        async read(_project, _case, key) {
          return objects.get(key);
        }
      }
    };
    store.transaction = async (work) => {
      attempts++;
      const staged = createAppStore();
      const files = new Map<string, Uint8Array>();
      const result = await work({
        ...store.repositories,
        testCases: {
          ...staged.repositories.testCases,
          async save(record, expected) {
            const previous = db.testCases.get(record.id);
            if ((previous?.updatedAt ?? null) !== expected) throw new Error("stale version");
            await staged.repositories.testCases.save(record);
          },
          files: {
            async replace(_project, _case, items, bodies) {
              for (const item of items)
                files.set(item.id, bodies.get(item.id) ?? objects.get(item.id)!);
            },
            async read(_project, _case, key) {
              return files.get(key);
            }
          }
        },
        caseAuthoring: staged.repositories.caseAuthoring
      });
      if (failure === "rollback") throw new Error("commit rejected");
      for (const [key, record] of staged.testCases) db.testCases.set(key, record);
      for (const [key, revision] of staged.caseRevisions) db.caseRevisions.set(key, revision);
      objects.clear();
      for (const [key, bytes] of files) objects.set(key, bytes);
      if (failure === "lost") throw new Error("lost acknowledgement");
      return result;
    };

    for (let i = 1; i <= 12; i++) {
      const rollback = i % 2 === 0;
      failure = rollback ? "rollback" : "lost";
      offline = i % 4 >= 2;
      row.title = "Case version " + i;
      const bytes = Buffer.from([0, i, 255]);
      data.set("get_attachment/f-1", bytes);
      const first = await run(input);
      expect(first.failed).toBe(Number(offline || rollback));
      expect(store.unconfirmedCaseProjects.size).toBe(Number(offline));
      const beforeRetry = attempts;
      if (offline) {
        expect((await run(input)).failed).toBe(1);
        expect(attempts).toBe(beforeRetry);
        offline = false;
        if (i % 3 === 0) {
          const item = [...db.testCases.values()][0]!;
          const response = await app.inject({
            url: "/api/v1/test-cases/" + item.id + "?projectId=" + id,
            headers
          });
          expect(response.statusCode).toBe(200);
          expect(current().caseFiles).toEqual(item.caseFiles);
        }
      }
      failure = undefined;
      expect(await run(input)).toMatchObject({
        unchanged: Number(!rollback),
        updated: Number(rollback),
        failed: 0
      });
      expect((await run(input)).unchanged).toBe(1);
      expect(attempts).toBe(beforeRetry + Number(rollback));
      expect(store.unconfirmedCaseProjects.size).toBe(0);
      expect(db.testCases.size).toBe(1);
      expect(db.caseRevisions.size).toBe(i);
      expect(objects.size).toBe(1);
      expect((await file(current().id, current().caseFiles![0]!.id)).rawPayload).toEqual(bytes);
    }
  }
);

it.each([cloud, server])(
  "previews, imports and updates $deployment through the native catalog, file and revision APIs",
  async (input) => {
    const { row, section, requests, data } = source();
    const { app, store, id, headers, run, current, file } = await setup();
    expect(await run({ ...input, mode: "preview" })).toMatchObject({
      created: 1,
      folders: 3,
      files: 1,
      status: "complete"
    });
    expect(store.testCases.size + store.caseRevisions.size + store.caseFolderSets.size).toBe(0);
    expect(await run(input)).toMatchObject({ created: 1, files: 1, folders: 3 });
    const first = current();
    expect(first).toMatchObject({
      manual: true,
      name: "Авторизация",
      testKeys: ["C25"],
      customFields: { "TestRail ID": "C25" },
      testRailImport: { caseId: 25, sectionId: 11, sourceProjectId: 2 },
      caseProperties: { section: "Root/Child", template: "steps" },
      precondition: "Аккаунт",
      manualSteps: [
        { action: "Вход", expected: "Готово" },
        { action: "Открыть [файл](index.php?/attachments/get/88)", expected: "OK" }
      ],
      caseFiles: [{ name: "file.bin", size: 3, stepIndex: 1 }]
    });
    const base = input.deployment === "cloud" ? cloud.baseUrl + "index.php" : server.baseUrl;
    expect(first.links[0]?.url).toBe(base + "?/cases/view/25");
    expect(requests.every((path) => path.startsWith(base + "?/api/v2/get_"))).toBe(true);
    const fileId = first.caseFiles![0]!.id;
    expect((await file(first.id, fileId)).rawPayload).toEqual(Buffer.from([0, 1, 255]));
    const listUrl = "/api/v1/test-cases?projectId=" + id + "&view=manual&includeFolders=true";
    const list = (await app.inject({ method: "GET", url: listUrl, headers })).json();
    expect(list.folders).toEqual([
      { path: "Root", count: 1 },
      { path: "Root/Child", count: 1 },
      { path: "Root/Empty", count: 0 }
    ]);
    expect(
      (
        await app.inject({ method: "GET", url: listUrl + "&search=C25&folder=Root", headers })
      ).json().items[0].id
    ).toBe(first.id);
    expect(await run({ ...input, baseUrl: base + "/" })).toMatchObject({
      unchanged: 1,
      folders: 0
    });
    expect(current()).toBe(first);
    section.name = "Renamed";
    row.title = "Updated";
    expect(await run(input)).toMatchObject({ updated: 1 });
    expect(current()).toMatchObject({
      id: first.id,
      createdAt: first.createdAt,
      name: "Updated",
      caseProperties: { section: "Root/Renamed" },
      caseFiles: [{ id: fileId }]
    });
    expect(store.caseRevisions.size).toBe(2);
    data.set("get_attachment/f-1", Buffer.from([1, 1, 255]));
    expect(await run({ ...input, mode: "preview" })).toMatchObject({ updated: 1 });
    expect(current().caseFiles![0]!.id).toBe(fileId);
    expect(await run(input)).toMatchObject({ updated: 1 });
    const newFileId = current().caseFiles![0]!.id;
    expect(newFileId).not.toBe(fileId);
    expect((await file(first.id, newFileId)).rawPayload).toEqual(Buffer.from([1, 1, 255]));
    expect((await file(first.id, fileId)).statusCode).toBe(404);
    data.set("get_attachments_for_case/25", []);
    delete row.custom_steps_separated;
    row.custom_steps = "Текст";
    row.custom_expected = "Итог";
    expect(await run(input)).toMatchObject({ updated: 1, files: 0 });
    expect(current()).toMatchObject({ scenario: "Текст", expectedResult: "Итог", caseFiles: [] });
    expect(current().manualSteps).toBeUndefined();
    expect((await file(first.id, newFileId)).statusCode).toBe(404);
    expect(store.testCases.size).toBe(1);
    expect(store.caseRevisions.size).toBe(4);
    expect(JSON.stringify([...store.caseRevisions.values()])).not.toContain("testRailImport");
  }
);

it("isolates source installations, source and destination projects, including after a file-store restart", async () => {
  const { data } = source();
  const dir = mkdtempSync(join(tmpdir(), "th-test-rail-"));
  dirs.push(dir);
  const path = join(dir, "store.json");
  const original = createFileBackedAppStore(path);
  const { run, current, id, app } = await setup(original);
  try {
    expect((await run()).created).toBe(1);
    expect((await run(server)).created).toBe(1);
    data.set("get_project/3", { id: 3, name: "Other", suite_mode: 1 });
    data.set("get_cases/3", data.get("get_cases/2"));
    data.set("get_sections/3", data.get("get_sections/2"));
    data.set("get_shared_step/42", {
      id: 42,
      project_id: 3,
      custom_steps_separated: [{ content: "Step" }]
    });
    expect((await run({ sourceProjectId: 3 })).created).toBe(1);
    const other = await createProject(app);
    const target = await setup(original, other.id);
    expect((await target.run({ sourceProjectId: 3 })).created).toBe(1);
    expect(original.testCases.size).toBe(4);
    expect((await target.file(current().id, current().caseFiles![0]!.id)).statusCode).toBe(404);
  } finally {
    original.closePersistence?.();
  }
  expect(readFileSync(path, "utf8")).not.toContain(cloud.apiKey);
  const reopened = createFileBackedAppStore(path);
  try {
    source();
    const next = await setup(reopened, id);
    expect(await next.run({ email: "next@example.test", apiKey: "rotated-key" })).toMatchObject({
      unchanged: 1,
      folders: 0
    });
    expect((await next.file(current().id, current().caseFiles![0]!.id)).rawPayload).toEqual(
      Buffer.from([0, 1, 255])
    );
    expect(reopened.testCases.size).toBe(4);
    expect(reopened.caseRevisions.size).toBe(4);
  } finally {
    reopened.closePersistence?.();
  }
});

it("supports pagination and baselines, preserving empty suites, ignoring deletes/duplicates and isolating bad rows", async () => {
  const { data } = source();
  const { run, store } = await setup();
  data.set("get_project/2", { id: 2, suite_mode: 2, name: "Team" });
  data.set("get_suites/2", [
    { id: 20, name: "Regression", is_baseline: true },
    { id: 10, name: "Regression" },
    { id: 30, name: "Empty" }
  ]);
  for (const id of [10, 20, 30]) {
    data.set(
      "get_sections/2&suite_id=" + id,
      id === 30 ? [] : [{ id: 11, name: "Login", suite_id: id }]
    );
    data.set("get_cases/2&suite_id=" + id, []);
  }
  const valid = { id: 1, title: "A", section_id: 11, custom_steps: "Script" };
  data.set("get_cases/2&suite_id=10", {
    cases: [valid, { ...valid, id: 2, is_deleted: true }],
    offset: 0,
    _links: { next: "/get_cases/2&offset=2" }
  });
  data.set("get_cases/2&suite_id=10&offset=2", {
    cases: [valid, { ...valid, id: 0 }],
    offset: 2,
    _links: { next: null }
  });
  data.set("get_cases/2&suite_id=20", [
    { ...valid, id: 3, project_id: 4 },
    { ...valid, id: 4, section_id: 99 },
    { ...valid, id: 5 }
  ]);
  for (const id of [1, 5]) data.set("get_attachments_for_case/" + id, []);
  expect(await run({ limit: 3 })).toMatchObject({
    created: 1,
    processed: 3,
    nextOffset: 3,
    skipped: 2,
    folders: 5
  });
  expect(await run({ limit: 3, offset: 3 })).toMatchObject({
    status: "partial",
    failed: 3,
    processed: 3,
    nextOffset: 6
  });
  const last = await run({ limit: 3, offset: 6 });
  expect(last.created).toBe(1);
  expect(last.nextOffset).toBeUndefined();
  expect([...store.testCases.values()].map((item) => item.caseProperties?.section)).toEqual([
    "Regression/Login",
    "Regression [U20]/Login"
  ]);
  expect(await run()).toMatchObject({
    processed: 7,
    created: 0,
    unchanged: 2,
    skipped: 2,
    failed: 3,
    folders: 0
  });
  expect(store.caseRevisions.size).toBe(2);
});

it("resumes a modern page at its source offset and preserves custom_case fields on upgraded installations", async () => {
  const { data, requests } = source();
  const { run, current, store } = await setup();
  const entry = {
    section_id: 11,
    title: "Modern",
    custom_case_preconds: "Prepare",
    custom_case_steps_separated: [{ shared_step_id: 42 }],
    custom_case_expected: "Done"
  };
  data.set("get_shared_step/42", {
    id: 42,
    custom_case_steps_separated: [{ content: "Action", expected: "Result" }]
  });
  data.set("get_cases/2", {
    cases: [{ id: 1, ...entry }],
    offset: 0,
    _links: { next: "/get_cases/2&offset=1" }
  });
  data.set("get_cases/2&offset=1", {
    cases: [
      { id: 2, ...entry },
      { id: 3, ...entry }
    ],
    offset: 1,
    _links: { next: null }
  });
  for (const id of [1, 2, 3]) data.set("get_attachments_for_case/" + id, []);
  const result = await run({ limit: 2 });
  expect(result.nextCursor).toEqual({ suiteId: 0, pageOffset: 1, skip: 1 });
  expect(current()).toMatchObject({
    precondition: "Prepare",
    expectedResult: "Done",
    manualSteps: [{ action: "Action", expected: "Result" }]
  });
  requests.length = 0;
  expect(await run({ offset: result.nextOffset, cursor: result.nextCursor })).toMatchObject({
    created: 1,
    processed: 1
  });
  expect(requests.some((url) => url.endsWith("/get_cases/2"))).toBe(false);
  expect(store.testCases.size).toBe(3);
  data.set("get_cases/2", [{ ...entry, id: 1, custom_preconds: "Conflict" }]);
  expect((await run()).issues).toEqual([{ caseId: 1, reason: "invalid-step", kind: "error" }]);
  expect(current().precondition).toBe("Prepare");
  data.set("get_sections/2", [{ id: 11, parent_id: 11, name: "Cycle" }]);
  expect(await run()).toMatchObject({ status: "partial", issues: [{ reason: "invalid-folder" }] });
  expect(store.caseRevisions.size).toBe(3);
});

it("recognizes custom step and Gherkin fields and rejects ambiguous scenarios", async () => {
  const { data } = source();
  const { run, store } = await setup();
  data.set("get_case_fields", [
    { system_name: "custom_case_check", type_id: 10 },
    { system_name: "custom_spec", type_id: 13 }
  ]);
  const row = { title: "Custom", section_id: 11 };
  data.set("get_cases/2", [
    { ...row, id: 1, custom_case_check: [{ content: "Do", expected: "See" }] },
    { ...row, id: 2, custom_spec: "Given a user" },
    { ...row, id: 3, custom_spec: "Given a user", custom_steps: "Other" }
  ]);
  for (const id of [1, 2]) data.set("get_attachments_for_case/" + id, []);
  expect(await run()).toMatchObject({
    created: 2,
    failed: 1,
    issues: [{ caseId: 3, reason: "invalid-step" }]
  });
  expect([...store.testCases.values()].map((item) => item.scenario)).toEqual([
    "Do",
    "Given a user"
  ]);
});

it("denies missing grants, coercion of apply and invalid windows before contacting TestRail", async () => {
  const { requests } = source();
  const { send, headers } = await setup();
  expect((await send({}, {})).statusCode).toBe(401);
  for (const scope of ["test-cases:write", "settings:write"])
    expect((await send({}, { ...headers, "x-testhistory-scopes": scope })).statusCode).toBe(403);
  for (const payload of [
    { mode: undefined },
    { mode: ["apply"] },
    { mode: "force" },
    { offset: -1 },
    { limit: 0 },
    { limit: 101 },
    { sourceProjectId: 0 },
    { sourceProjectId: "2" }
  ])
    expect((await send(payload)).statusCode).toBe(400);
  expect(requests).toEqual([]);
});

it("allows a login name in steps and folders but never persists a reflected API key", async () => {
  const { row, section } = source();
  const { run, store } = await setup();
  row.custom_preconds = "Login as admin";
  section.name = "admin";
  expect((await run({ email: "admin" })).created).toBe(1);
  row.title = cloud.apiKey;
  expect((await run({ email: "admin" })).failed).toBe(1);
  expect(JSON.stringify([...store.testCases.values()])).not.toContain(cloud.apiKey);
});

it("stops a throttled batch immediately, keeping the previous case intact until a retry", async () => {
  const { data, row, requests } = source();
  const { send, store, run } = await setup();
  data.set("get_cases/2", [row, { ...row, id: 26 }]);
  data.set(
    "get_attachment/f-1",
    () => new Response(null, { status: 429, headers: { "retry-after": "60" } })
  );
  expect((await send()).statusCode).toBe(429);
  expect(requests.at(-1)).toContain("get_attachment/f-1");
  expect(store.testCases.size).toBe(0);
  source();
  expect((await run()).created).toBe(1);
});

it("keeps local edits made during download and rejects overlapping operations", async () => {
  const { row, data } = source();
  const { app, id, current, send, run, headers, store } = await setup();
  await run();
  row.title = "Source";
  let start!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  let release!: (response: Response) => void;
  const finish = new Promise<Response>((resolve) => {
    release = resolve;
  });
  data.set("get_attachment/f-1", () => {
    start();
    return finish;
  });
  const running = run();
  await started;
  expect((await send()).statusCode).toBe(409);
  const edit = await app.inject({
    method: "PATCH",
    url: "/api/v1/test-cases/" + current().id + "?projectId=" + id,
    headers,
    payload: { name: "Local" }
  });
  release(new Response(new Uint8Array([0, 1, 255])));
  expect(edit.statusCode, edit.body).toBe(200);
  expect(await running).toMatchObject({
    status: "partial",
    conflicts: 1,
    issues: [{ caseId: 25, reason: "local_changes" }]
  });
  expect(current().name).toBe("Local");
  expect(store.caseRevisions.size).toBe(2);
  source();
  expect((await run({ mode: "preview" })).conflicts).toBe(1);
});

it("checks idempotency, exact byte replacement, skips and rollback after every generated operation", async () => {
  const { data, row } = source();
  const { store, run, current, file } = await setup();
  let seed = 93413;
  let revision = 0;
  let expected: string | undefined;
  let expectedBytes = 0;
  let expectedId: string | undefined;
  let expectedFile: string | undefined;
  const actions = new Set<number>();
  for (let i = 0; i < 80; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const action = (seed >>> 8) % 10;
    actions.add(action);
    const title = "Title " + (seed % 4);
    const byte = seed % 3;
    row.title = action === 7 ? cloud.apiKey : title;
    row.is_deleted = action === 6;
    row.custom_steps_separated = action === 4 ? [{ content: "" }] : [{ content: "Go" }];
    data.set("get_attachment/f-1", Buffer.from(action === 3 ? [1] : [byte, 0, 1]));
    if (action === 5)
      store.flushPersistence = () => {
        throw new Error("storage");
      };
    const before = current();
    const report = await run({ mode: action === 2 ? "preview" : "apply" });
    delete store.flushPersistence;
    const changed = expected !== title || expectedBytes !== byte;
    if (action === 6) expect(report.skipped).toBe(1);
    else if ([3, 4, 7].includes(action) || (action === 5 && changed)) expect(report.failed).toBe(1);
    else if (action !== 2 && changed) {
      expect(expected === undefined ? report.created : report.updated).toBe(1);
      if (expected !== undefined && byte === expectedBytes)
        expect(current().caseFiles![0]!.id).toBe(expectedFile);
      expected = title;
      expectedBytes = byte;
      expectedId ??= current().id;
      expectedFile = current().caseFiles![0]!.id;
      revision++;
      expect((await run()).unchanged).toBe(1);
    }
    if (!changed || [2, 3, 4, 5, 6, 7].includes(action)) expect(current()).toBe(before);
    expect(store.testCases.size).toBe(expected === undefined ? 0 : 1);
    expect(store.caseRevisions.size).toBe(revision);
    if (expected !== undefined) {
      expect(current().name).toBe(expected);
      expect(current().id).toBe(expectedId);
      expect((await file(current().id, expectedFile!)).rawPayload).toEqual(
        Buffer.from([expectedBytes, 0, 1])
      );
    }
  }
  expect(actions.size).toBe(10);
});

function authoringSource() {
  const fixture = source();
  const { data, row } = fixture;
  const field = {
    id: 1,
    label: "Канал",
    system_name: "custom_case_channel",
    type_id: 6,
    configs: [
      { context: { is_global: true }, options: { items: "1, Global" } },
      {
        context: { is_global: false, project_ids: [2] },
        options: { is_required: true, items: "1, Web\n2, Android", default_value: 1 }
      }
    ]
  };
  const fields = [
    field,
    field,
    { id: 2, label: "Канал", system_name: "custom_count", type_id: 2 },
    { id: 3, label: "Отключено", system_name: "custom_disabled", type_id: 5, template_ids: [10] },
    { id: 4, label: "Сценарий", system_name: "custom_steps_separated", type_id: 10 },
    {
      id: 5,
      label: "Список",
      system_name: "custom_list",
      type_id: 12,
      options: { items: "1, A\n2, B" }
    },
    { id: 6, label: "TestRail ID", system_name: "custom_id", type_id: 1 },
    {
      id: 7,
      label: "Чужое",
      system_name: "custom_other",
      type_id: 1,
      configs: [{ context: { is_global: false, project_ids: [3] } }]
    }
  ];
  const template = { id: 10, name: "Тест с шагами", is_default: true };
  const group = data.get("get_shared_step/42") as Row;
  Object.assign(group, { title: "Войти", case_ids: [25] });
  Object.assign(row, {
    template_id: 10,
    custom_case_channel: 2,
    custom_count: 0,
    custom_disabled: false,
    custom_list: [2, 1],
    custom_id: "Other"
  });
  data.set("get_templates/2", [template]);
  data.set("get_case_fields", fields);
  data.set("get_shared_steps/2", [{ id: 42, title: group.title }]);
  return { ...fixture, field, fields, group, template };
}

function authoringApi({ app, id, headers }: Awaited<ReturnType<typeof setup>>, connection = cloud) {
  const base = "/api/v1/projects/" + id + "/integrations/testrail/";
  const send = (input: Row = {}, auth: Record<string, string> = headers) =>
    app.inject({
      method: "POST",
      url: base + "import-authoring",
      headers: auth,
      payload: { ...connection, sourceProjectId: 2, mode: "apply", ...input }
    });
  const get = (url: string, auth: Record<string, string> = headers) =>
    app.inject({ method: "GET", url, headers: auth });
  const run = async (input: Row = {}) => {
    const response = await send(input);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).not.toContain(connection.apiKey);
    return response.json<{
      report: import("@testhistory/contracts").TestRailAuthoringImportReport;
    }>().report;
  };
  return { run, send, get, base };
}

it.each([cloud, server])(
  "links native fields, templates and shared groups to existing $deployment cases without duplicate revisions",
  async (connection) => {
    const { requests, row, group, field, template } = authoringSource();
    const api = await setup();
    const { store, current, id } = api;
    const { run, get, base } = authoringApi(api, connection);
    expect(await run({ mode: "preview" })).toMatchObject({
      missingCases: 1,
      skipped: 1,
      cases: { created: 0, updated: 0 },
      issues: [{ caseId: 25, reason: "missing_case" }]
    });
    expect(store.testCases.size).toBe(0);
    expect(await api.run(connection)).toMatchObject({ created: 1 });
    const before = current();
    const file = before.caseFiles![0]!;
    requests.length = 0;
    const preview = await run({ mode: "preview" });
    expect(preview).toMatchObject({
      status: "complete",
      fields: { created: 6 },
      templates: { created: 1 },
      sharedSteps: { created: 1 },
      cases: { updated: 1 },
      issues: []
    });
    expect(current()).toBe(before);
    expect(store.railFields.size + store.caseLibrary.size).toBe(0);
    expect(await run()).toEqual({ ...preview, mode: "apply" });
    expect(
      requests.every((url) => !url.includes("get_attachment") && !url.includes("get_sections"))
    ).toBe(true);
    const fields = await get(base + "fields");
    expect(fields.headers["cache-control"]).toBe("no-store");
    expect(fields.json().items).toHaveLength(6);
    expect(fields.json().items).toContainEqual(
      expect.objectContaining({ fieldId: 1, key: "Канал", required: true, defaultValue: "Web" })
    );
    const links = current().testRailImport!.authoring!;
    expect(links).toMatchObject({
      template: { templateId: 10, name: template.name },
      sharedSteps: [{ sharedStepId: 42, stepIndex: 0, count: 1, name: group.title }]
    });
    expect(links.fields).toHaveLength(5);
    expect(links.fields.find((f) => f.fieldId === 5)?.optionIds).toEqual([1, 2]);
    expect(links.fields.every((f) => store.railFields.has(f.id))).toBe(true);
    expect(current().customFields).toEqual({
      "TestRail ID": "C25",
      "TestRail ID [F6]": "Other",
      Канал: "Android",
      "Канал [F2]": "0",
      Отключено: "Нет",
      Список: "A, B"
    });
    expect(store.caseLibrary.get(links.template!.id)).toMatchObject({
      kind: "template",
      testRail: { isDefault: true, sourceId: 10 },
      content: { customFields: { Канал: "Web" }, caseProperties: { template: "steps" } }
    });
    expect(store.caseLibrary.get(links.sharedSteps[0]!.id)?.content.manualSteps).toEqual(
      before.manualSteps!.slice(0, 1)
    );
    const detail = await get("/api/v1/test-cases/" + before.id + "?projectId=" + id);
    expect(detail.json().testCase.testRailAuthoring).toEqual(links);
    expect(detail.body).not.toContain("testRailImport");
    const unchanged = current();
    expect(await run()).toMatchObject({
      status: "complete",
      cases: { unchanged: 1 },
      fields: { unchanged: 6 },
      templates: { unchanged: 1 },
      sharedSteps: { unchanged: 1 }
    });
    expect(await api.run(connection)).toMatchObject({ unchanged: 1 });
    expect(current()).toBe(unchanged);
    expect(store.caseRevisions.size).toBe(2);

    group.custom_steps_separated = [{ content: "Форма" }, { content: "Ответ", expected: "Успех" }];
    group.title = "Новый вход";
    field.label = "Платформа";
    template.name = "Сценарий входа";
    row.custom_count = null;
    expect(await run()).toMatchObject({
      fields: { updated: 2 },
      templates: { updated: 1 },
      sharedSteps: { updated: 1 },
      cases: { updated: 1 }
    });
    expect(current().customFields).toMatchObject({ Платформа: "Android" });
    expect(current().customFields).not.toHaveProperty("Канал");
    expect(current().customFields).not.toHaveProperty("Канал [F2]");
    expect(current().testRailImport?.authoring).toMatchObject({
      template: { id: links.template!.id, name: template.name },
      sharedSteps: [{ id: links.sharedSteps[0]!.id, count: 2, name: group.title }]
    });
    expect(current().caseFiles).toMatchObject([{ id: file.id, stepIndex: 2 }]);
    expect((await api.file(before.id, file.id)).rawPayload).toEqual(Buffer.from([0, 1, 255]));
    expect(await api.run(connection)).toMatchObject({ unchanged: 1 });
    row.title = "Заголовок";
    expect(await api.run(connection)).toMatchObject({ updated: 1 });
    expect(await run()).toMatchObject({ cases: { unchanged: 1 } });
    expect(store.caseRevisions.size).toBe(4);
    expect(store.caseLibrary.size).toBe(2);
    expect(current().customFields.Платформа).toBe("Android");
    expect(current().testRailImport?.authoring?.sharedSteps[0]?.count).toBe(2);
  }
);

it("checks permissions and project identity and resumes authoring by source cursor", async () => {
  const { data, row, requests } = authoringSource();
  const api = await setup();
  const { run, send, get, base } = authoringApi(api);
  expect(
    (await send({}, { ...api.headers, "x-testhistory-scopes": "settings:write" })).statusCode
  ).toBe(403);
  expect(
    (await get(base + "fields", { ...api.headers, "x-testhistory-project-scope": "other" }))
      .statusCode
  ).toBe(403);
  expect((await send({ mode: "go" })).statusCode).toBe(400);
  expect(requests).toHaveLength(0);
  data.set("get_cases/2", [row, { ...row, id: 26 }, { ...row, id: 27, project_id: 10 }]);
  data.set("get_attachments_for_case/26", []);
  const second = (data.get("get_cases/2") as Row[])[1]!;
  second.custom_steps_separated = [{ shared_step_id: 42 }, { shared_step_id: 42 }];
  expect(await api.run()).toMatchObject({ created: 2 });
  const first = await run({ limit: 1 });
  expect(first).toMatchObject({ nextOffset: 1, cases: { updated: 1 }, fields: { created: 6 } });
  const next = await run({ offset: first.nextOffset, cursor: first.nextCursor });
  expect(next).toMatchObject({
    processed: 2,
    cases: { updated: 1 },
    fields: { created: 0, unchanged: 0 },
    failed: 1,
    issues: [{ caseId: 27, reason: "project_mismatch" }]
  });
  const linked = [...api.store.testCases.values()].find((c) => c.testRailImport?.caseId === 26)!;
  expect(linked.testRailImport?.authoring?.sharedSteps.map((s) => s.stepIndex)).toEqual([0, 1]);
  expect(await run(server)).toMatchObject({ missingCases: 2, fields: { created: 6 } });
  expect(api.store.caseLibrary.size).toBe(4);
  expect(api.store.railFields.size).toBe(12);
});

it("uses confirmed reverse links, refuses ambiguous and locally changed cases and keeps edited library groups", async () => {
  const { group, row } = authoringSource();
  const api = await setup();
  const { run } = authoringApi(api);
  const steps = row.custom_steps_separated as Row[];
  steps[0] = { content: "Вход", expected: "Готово" };
  expect(await api.run()).toMatchObject({ created: 1 });
  expect(await run()).toMatchObject({ cases: { updated: 1 } });
  const current = api.current();
  const id = current.testRailImport!.authoring!.sharedSteps[0]!.id;
  steps.unshift({ ...steps[0] });
  expect(await run()).toMatchObject({
    conflicts: 1,
    issues: [{ caseId: 25, reason: "ambiguous_step" }]
  });
  expect(api.current()).toBe(current);
  steps.shift();
  const edit = await api.app.inject({
    method: "PATCH",
    url: "/api/v1/test-cases/" + current.id + "?projectId=" + api.id,
    headers: api.headers,
    payload: { name: "Локальный кейс" }
  });
  expect(edit.statusCode, edit.body).toBe(200);
  expect(await run()).toMatchObject({
    conflicts: 1,
    issues: [{ caseId: 25, reason: "local_changes" }]
  });
  expect(api.current().name).toBe("Локальный кейс");
  const patch = await api.app.inject({
    method: "PATCH",
    url: "/api/v1/projects/" + api.id + "/case-library/" + id,
    headers: api.headers,
    payload: { name: "Локальное имя" }
  });
  expect(patch.statusCode, patch.body).toBe(200);
  group.title = "Источник";
  expect(await run()).toMatchObject({
    conflicts: 2,
    issues: [
      { sharedStepId: 42, reason: "local_changes" },
      { caseId: 25, reason: "local_changes" }
    ]
  });
  expect(api.store.caseLibrary.get(id)?.name).toBe("Локальное имя");
});

it("detaches a removed reference only with confirmed membership data and an unchanged scenario", async () => {
  const { group, row, data } = authoringSource();
  const api = await setup();
  const { run } = authoringApi(api);
  await api.run();
  await run();
  const steps = row.custom_steps_separated as Row[];
  steps[0] = { content: "Вход", expected: "Готово" };
  const before = api.current();
  data.delete("get_shared_steps/2");
  expect(await run()).toMatchObject({
    status: "partial",
    conflicts: 1,
    issues: [{ reason: "unsupported_steps" }, { caseId: 25, reason: "scenario_changed" }]
  });
  expect(api.current()).toBe(before);
  group.case_ids = [];
  data.set("get_shared_steps/2", [group]);
  expect(await run()).toMatchObject({ cases: { updated: 1 } });
  expect(api.current().testRailImport!.authoring!.sharedSteps).toEqual([]);
  expect(await run()).toMatchObject({ cases: { unchanged: 1 } });
  expect(await api.run()).toMatchObject({ unchanged: 1 });
});

it("rolls back catalog writes, rejects incomplete catalogs and retries after a file-store restart", async () => {
  const { field, row } = authoringSource();
  const dir = mkdtempSync(join(tmpdir(), "th-authoring-"));
  dirs.push(dir);
  const path = join(dir, "store.json");
  const original = createFileBackedAppStore(path);
  const api = await setup(original);
  const { run } = authoringApi(api);
  try {
    await api.run();
    const before = api.current();
    const flush = original.flushPersistence!;
    const events = original.securityAuditEvents.length;
    original.flushPersistence = () => {
      throw new Error("storage");
    };
    expect(await run()).toMatchObject({
      status: "partial",
      fields: { created: 0 },
      failed: 1,
      issues: [{ reason: "save_failed" }]
    });
    original.flushPersistence = flush;
    expect(original.securityAuditEvents).toHaveLength(events);
    expect(original.railFields.size + original.caseLibrary.size).toBe(0);
    expect(api.current()).toBe(before);
    field.label = cloud.apiKey;
    expect(await run()).toMatchObject({ status: "partial", issues: [{ reason: "invalid_field" }] });
    field.label = "Канал";
    expect(await run()).toMatchObject({ cases: { updated: 1 } });
    const saved = api.current();
    row.custom_id = [];
    expect(await run()).toMatchObject({
      failed: 1,
      issues: [{ caseId: 25, reason: "invalid_field_value" }]
    });
    expect(api.current()).toBe(saved);
    row.custom_id = "Other";
  } finally {
    original.closePersistence?.();
  }
  expect(readFileSync(path, "utf8")).not.toContain(cloud.apiKey);
  const reopened = createFileBackedAppStore(path);
  try {
    const next = await setup(reopened, api.id);
    expect(await authoringApi(next).run()).toMatchObject({
      fields: { unchanged: 6 },
      sharedSteps: { unchanged: 1 },
      templates: { unchanged: 1 },
      cases: { unchanged: 1 }
    });
    expect(reopened.caseRevisions.size).toBe(2);
  } finally {
    reopened.closePersistence?.();
  }
});

it("maintains one binding per source ID and exact revision counts across generated sequences of changes and retries", async () => {
  const { row, group, fields } = authoringSource();
  const api = await setup();
  const { current, store } = api;
  const { run } = authoringApi(api);
  await api.run();
  await run();
  let seed = 812;
  const random = (max: number) =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % max;
  const initial = current();
  const file = initial.caseFiles![0]!;
  let expectedCount = 0,
    expectedLength = 1,
    revision = 2;
  const covered = new Set<number>();
  for (let n = 0; n < 56; n++) {
    const action = random(8);
    covered.add(action);
    const before = current();
    const count = [Number.MIN_SAFE_INTEGER, 0, 1, Number.MAX_SAFE_INTEGER][random(4)]!;
    const length = random(4) + 1;
    if (action === 0) fields.reverse();
    if (action === 1) row.custom_list = [1, 2, 2];
    if (action === 2) row.custom_count = Number.MAX_SAFE_INTEGER + 1;
    if (action === 3) row.custom_count = count;
    if (action === 4) row.custom_case_channel = 99;
    if (action === 5)
      group.custom_steps_separated = Array.from({ length }, (_, i) =>
        i ? { content: "Шаг " + i } : { content: "Вход", expected: "Готово" }
      );
    if (action === 6 || action === 7) row.custom_count = expectedCount === 0 ? 1 : 0;
    if (action === 7)
      store.flushPersistence = () => {
        throw new Error("save failed");
      };
    const report = await run({ mode: action === 6 ? "preview" : "apply" });
    delete store.flushPersistence;
    if (action === 2 || action === 4 || action === 7) expect(report.failed).toBe(1);
    const changed =
      (action === 3 && count !== expectedCount) || (action === 5 && length !== expectedLength);
    if (changed) revision++;
    else expect(current()).toBe(before);
    if (action === 3) expectedCount = count;
    if (action === 5) expectedLength = length;
    row.custom_count = expectedCount;
    row.custom_case_channel = 2;
    expect(await run()).toMatchObject({
      status: "complete",
      cases: { unchanged: 1 },
      fields: { unchanged: 6 },
      sharedSteps: { unchanged: 1 },
      templates: { unchanged: 1 }
    });
    expect(store.caseRevisions.size).toBe(revision);
    expect(store.caseLibrary.size).toBe(2);
    expect(store.testCases.size).toBe(1);
    expect(store.railFields.size).toBe(6);
    expect(current().id).toBe(initial.id);
    expect(current().customFields["Канал [F2]"]).toBe(String(expectedCount));
    expect(current().caseFiles).toMatchObject([{ id: file.id, stepIndex: expectedLength }]);
    expect(current().testRailImport!.authoring!.sharedSteps).toMatchObject([
      { sharedStepId: 42, count: expectedLength }
    ]);
  }
  expect(covered.size).toBe(8);
});

it("clears omitted group issues when a catalog rejection replaces the batch report", async () => {
  const { data } = authoringSource();
  const { run } = authoringApi(await setup());
  const missing = Array.from({ length: 101 }, (_, i) => ({ id: 100 + i }));
  data.set("get_shared_steps/2", [...missing, { id: 400, project_id: 3 }]);
  const report = await run();
  expect(report).toMatchObject({
    failed: 1,
    issues: [{ reason: "project_mismatch", kind: "error" }]
  });
  expect(report.omitted).toBeUndefined();
});

it("keeps other shared groups and their case links when an individual detail vanishes, and fills the gap on retry", async () => {
  const { data, row, group, requests } = authoringSource();
  const api = await setup();
  await api.run();
  const { run } = authoringApi(api);
  const missing = { id: 53, title: "Проверка" };
  data.set("get_shared_steps/2", [missing, { id: 42, title: group.title }, missing]);
  (row.custom_steps_separated as Row[])[0] = {
    shared_step_id: 42,
    content: "Вход",
    expected: "Готово"
  };
  expect(await run()).toMatchObject({
    status: "partial",
    failed: 1,
    issues: [{ sharedStepId: 53, reason: "missing_shared_step", kind: "error" }],
    sharedSteps: { created: 1 },
    cases: { updated: 1 }
  });
  expect(requests.filter((path) => path.endsWith("get_shared_step/53"))).toHaveLength(1);
  data.set("get_shared_step/53", {
    ...missing,
    project_id: 2,
    case_ids: [],
    custom_steps_separated: [{ content: "Проверить" }]
  });
  expect(await run()).toMatchObject({
    status: "complete",
    sharedSteps: { created: 1, unchanged: 1 },
    cases: { unchanged: 1 }
  });
  expect(await run()).toMatchObject({
    status: "complete",
    sharedSteps: { unchanged: 2 },
    cases: { unchanged: 1 }
  });
  expect(api.store.caseRevisions.size).toBe(2);
});
it("distinguishes selected IDs even with identical labels, and protects field values when source keys are omitted", async () => {
  const { data, row } = authoringSource();
  const api = await setup();
  const { run } = authoringApi(api);
  const defs = data.get("get_case_fields") as Row[];
  defs.find((f) => f.id === 5)!.options = { items: "1, Same\n2, Same" };
  row.custom_list = [1];
  await api.run();
  await run();
  row.custom_list = [2];
  delete row.custom_disabled;
  expect(await run()).toMatchObject({
    cases: { updated: 1 },
    status: "partial",
    issues: [{ fieldId: 3, reason: "missing_field" }]
  });
  expect(
    api.current().testRailImport?.authoring?.fields.find((f) => f.fieldId === 5)?.optionIds
  ).toEqual([2]);
  expect(api.current().customFields).toMatchObject({ Список: "Same", Отключено: "Нет" });
  row.custom_disabled = false;
  expect(await run()).toMatchObject({ status: "complete", cases: { unchanged: 1 } });
  expect(api.store.caseRevisions.size).toBe(3);
});
