import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiApp } from "./app.js";
import { createProject, createProjectLaunch } from "./appTestHelpers.js";
import { createAppStore } from "./store.js";
import { createFileBackedAppStore } from "./storeFilePersistence.js";
import { createPostgresRepositories, type PostgresQueryable } from "./persistence/postgres.js";
import { testConfig } from "./persistence/postgresTestUtils.js";

const route = "/api/v1/test-cases";
const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff, 0x25]);
const sample = {
  name: "Снимок входа.png",
  mediaType: "image/png",
  base64: bytes.toString("base64")
};
let store: ReturnType<typeof createAppStore>;
let app: FastifyInstance;
let projectId: string;

beforeEach(async () => {
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
});

afterEach(async () => {
  await app.close();
});

async function create(fields: Record<string, unknown> = {}) {
  const response = await app.inject({
    method: "POST",
    url: route,
    payload: { projectId, name: "Sign in", caseFiles: [sample], ...fields }
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

function patch(id: string, payload: Record<string, unknown>) {
  return app.inject({ method: "PATCH", url: `${route}/${id}?projectId=${projectId}`, payload });
}

function download(id: string, fileId: string, project = projectId) {
  return `${route}/${id}/files/${fileId}?projectId=${project}`;
}

const get = (url: string, headers?: Record<string, string>) =>
  app.inject({ method: "GET", url, ...(headers ? { headers } : {}) });

describe("authored case files", () => {
  it("binds screenshots to manual steps, reorders them without copying bytes and removes detached files", async () => {
    const first = { action: "Enter PIN", expected: "" };
    const second = { action: "Confirm", expected: "Welcome" };
    const record = await create({
      manualSteps: [first, second],
      caseFiles: [{ ...sample, stepIndex: 0 }, sample]
    });
    const [image, document] = record.caseFiles;
    expect(image.stepIndex).toBe(0);
    expect(document).not.toHaveProperty("stepIndex");
    const imageUrl = download(record.id, image.id);
    const reordered = await patch(record.id, {
      manualSteps: [second, first],
      caseFiles: [{ id: image.id, stepIndex: 1 }, { id: document.id }]
    });
    expect(reordered.statusCode).toBe(200);
    const detail = await get(`${route}/${record.id}?projectId=${projectId}`);
    expect(detail.json().caseFiles).toEqual([{ ...image, stepIndex: 1 }, document]);
    expect((await get(imageUrl)).rawPayload).toEqual(bytes);
    expect((await patch(record.id, { name: "Login" })).statusCode).toBe(200);
    expect((await patch(record.id, { manualSteps: [second] })).statusCode).toBe(400);
    expect((await patch(record.id, { manualSteps: [first, second] })).statusCode).toBe(400);
    const removed = await patch(record.id, {
      manualSteps: [second],
      caseFiles: [{ id: document.id }]
    });
    expect(removed.json().caseFiles).toEqual([document]);
    expect((await get(imageUrl)).statusCode).toBe(404);
  });

  it("rejects orphaned and malformed file step indexes before writing any data", async () => {
    const manualSteps = [{ action: "Login", expected: "" }];
    const record = await create({ manualSteps });
    const id = record.caseFiles[0].id;
    for (const stepIndex of [1, -1, 0.5, "0", true, null, [], {}, 500]) {
      for (const file of [sample, { id }]) {
        expect((await patch(record.id, { caseFiles: [{ ...file, stepIndex }] })).statusCode).toBe(
          400
        );
      }
    }
    expect((await get(download(record.id, id))).rawPayload).toEqual(bytes);
    expect((await patch(record.id, { caseFiles: [{ id, stepIndex: 0 }] })).statusCode).toBe(200);
    const general = await patch(record.id, { caseFiles: [{ id }] });
    expect(general.json().caseFiles).toEqual(record.caseFiles);
    const invalid = await app.inject({
      method: "POST",
      url: route,
      payload: { projectId, name: "No step", caseFiles: [{ ...sample, stepIndex: 0 }] }
    });
    expect(invalid.statusCode).toBe(400);
  });

  it("keeps binary data out of JSON and preserves attachments during unrelated edits and archive", async () => {
    const record = await create({ customFields: { Окружение: "iOS" } });
    const file = record.caseFiles[0];
    expect(file).toEqual({
      id: expect.any(String),
      name: sample.name,
      mediaType: sample.mediaType,
      size: bytes.length
    });
    expect(JSON.stringify(record)).not.toContain(sample.base64);
    for (const url of [
      `${route}?projectId=${projectId}`,
      `${route}?view=current&projectId=${projectId}`,
      `${route}/${record.id}/history`
    ]) {
      const response = await get(url);
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toContain(sample.name);
      expect(response.body).not.toContain(sample.base64);
    }
    expect((await patch(record.id, { workflowStatus: "archived" })).statusCode).toBe(200);
    const detail = await get(`${route}/${record.id}?projectId=${projectId}`);
    expect(detail.json()).toMatchObject({
      caseFiles: [file],
      testCase: { workflowStatus: "archived", customFields: { Окружение: "iOS" } }
    });
    expect(detail.json().testCase).not.toHaveProperty("caseFiles");
    expect(detail.body).not.toContain(sample.base64);
    const data = await get(download(record.id, file.id));
    expect(data.statusCode).toBe(200);
    expect(data.rawPayload).toEqual(bytes);
    expect(data.headers["content-disposition"]).toBe(
      "attachment; filename*=UTF-8''" + encodeURIComponent(sample.name)
    );
    expect(data.headers["content-type"]).toBe("image/png");
    expect(data.headers["x-content-type-options"]).toBe("nosniff");
    expect(data.headers["cache-control"]).toContain("no-store");
    const update = await patch(record.id, {
      caseFiles: [{ ...sample, mediaType: "" }, { id: file.id }]
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().caseFiles).toMatchObject([
      { mediaType: "application/octet-stream" },
      file
    ]);
    const clear = await patch(record.id, { caseFiles: [], customFields: {} });
    expect(clear.json()).toMatchObject({ caseFiles: [], customFields: {} });
    expect((await get(download(record.id, file.id))).statusCode).toBe(404);
  });

  it("requires project read rights, case ownership and a known file identifier", async () => {
    const original = await create();
    const second = await create({ caseFiles: [] });
    const otherProject = (await createProject(app)).id;
    const file = original.caseFiles[0];
    const headers = {
      "x-testhistory-actor-id": "project-owner",
      "x-testhistory-project-scope": projectId,
      "x-testhistory-scopes": "test-cases:read"
    };
    expect((await get(download(original.id, file.id), headers)).statusCode).toBe(200);
    expect(
      (
        await get(download(original.id, file.id), {
          ...headers,
          "x-testhistory-scopes": "results:read"
        })
      ).statusCode
    ).toBe(403);
    expect(
      (
        await get(download(original.id, file.id), {
          ...headers,
          "x-testhistory-project-scope": otherProject
        })
      ).statusCode
    ).toBe(403);
    expect((await get(download(original.id, file.id, otherProject))).statusCode).toBe(404);
    expect((await get(download(second.id, file.id))).statusCode).toBe(404);
    expect((await get(download(original.id, randomUUID()))).statusCode).toBe(404);
    expect((await get(download(original.id, "not-a-uuid"))).statusCode).toBe(400);
    expect((await get(`${route}/${original.id}/files/${file.id}`)).statusCode).toBe(400);
    expect((await patch(second.id, { caseFiles: [{ id: file.id }] })).statusCode).toBe(400);
    const forbidden = await app.inject({
      method: "PATCH",
      url: `${route}/${original.id}?projectId=${projectId}`,
      headers,
      payload: { caseFiles: [] }
    });
    expect(forbidden.statusCode).toBe(403);
    expect((await get(download(original.id, file.id))).statusCode).toBe(200);
  });

  it("rejects malformed or oversized files before changing metadata or writing any bytes", async () => {
    const record = await create();
    const id = record.caseFiles[0].id;
    const put = vi.spyOn(store.artifactObjects, "putObject");
    for (const caseFiles of [
      [null],
      [sample, { ...sample, base64: "!!" }],
      [{ ...sample, base64: "" }],
      [{ ...sample, name: "../file.png" }],
      [{ ...sample, name: "a\rb" }],
      [{ ...sample, mediaType: "text/plain\r\nAdmin: true" }],
      [{ ...sample, id }],
      [{ id }, { id }],
      [{ id: randomUUID() }],
      { id },
      Array.from({ length: 11 }, () => sample)
    ]) {
      const response = await patch(record.id, { name: "Do not apply", caseFiles });
      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain(sample.base64);
    }
    const large = Buffer.alloc(5 * 1024 * 1024);
    const max = { ...sample, base64: large.toString("base64") };
    const over = { ...sample, base64: Buffer.concat([large, Buffer.from("x")]).toString("base64") };
    expect((await patch(record.id, { caseFiles: [over] })).statusCode).toBe(400);
    expect((await patch(record.id, { caseFiles: [max, max, { id }] })).statusCode).toBe(400);
    expect(put).not.toHaveBeenCalled();
    expect(store.testCases.get(record.id)?.name).toBe(record.name);
    expect((await get(download(record.id, id))).rawPayload).toEqual(bytes);
  });

  it("rolls back a partial upload without touching the old attachments", async () => {
    const record = await create();
    const putObject = store.artifactObjects.putObject.bind(store.artifactObjects);
    const put = vi
      .spyOn(store.artifactObjects, "putObject")
      .mockImplementationOnce(putObject)
      .mockRejectedValueOnce(new Error("storage details"));
    const response = await patch(record.id, { name: "Do not apply", caseFiles: [sample, sample] });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("storage details");
    expect(store.testCases.get(record.id)?.name).toBe(record.name);
    expect(await store.artifactObjects.headObject(put.mock.calls[0]![0].key)).toBeUndefined();
    expect((await get(download(record.id, record.caseFiles[0].id))).rawPayload).toEqual(bytes);
  });

  it("persists bytes independently of file-backed snapshots through restart and deletion", async () => {
    const directory = mkdtempSync(join(tmpdir(), "testhistory-case-files-"));
    const path = join(directory, "state.json");
    await app.close();
    try {
      app = await createApiApp(createFileBackedAppStore(path, { autosaveMs: 60000 }));
      projectId = (await createProject(app)).id;
      const caseProperties = { section: "Authentication", references: ["QA-55"] };
      const record = await create({ caseProperties });
      const url = download(record.id, record.caseFiles[0].id);
      const libraryUrl = "/api/v1/projects/" + projectId + "/case-library";
      const revisionsUrl =
        "/api/v1/projects/" + projectId + "/test-cases/" + record.id + "/revisions";
      const libraryStep = {
        kind: "step",
        name: "Shared login",
        content: { manualSteps: [{ action: "Sign in", expected: "Welcome" }] }
      };
      const shared = await app.inject({ method: "POST", url: libraryUrl, payload: libraryStep });
      expect(shared.statusCode).toBe(201);
      expect(readFileSync(path, "utf8")).not.toContain(sample.base64);
      await app.close();
      app = await createApiApp(createFileBackedAppStore(path));
      expect((await get(url)).rawPayload).toEqual(bytes);
      expect((await patch(record.id, { caseFiles: [] })).statusCode).toBe(200);
      await app.close();
      app = await createApiApp(createFileBackedAppStore(path));
      expect((await get(url)).statusCode).toBe(404);
      expect((await get(libraryUrl)).json().items).toMatchObject([libraryStep]);
      const revisions = (await get(revisionsUrl)).json().items;
      expect(revisions).toMatchObject([
        { action: "edited", fields: ["caseFiles"] },
        { action: "created" }
      ]);
      const original = (await get(revisionsUrl + "/" + revisions[1].id)).json().snapshot;
      expect(original.caseFiles[0].name).toBe(sample.name);
      expect(original.caseFiles[0]).not.toHaveProperty("base64");
      expect((await get(`${route}/${record.id}`)).json().testCase.caseProperties).toEqual(
        caseProperties
      );
    } finally {
      await app.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps authored custom fields and case files separate from imported results", async () => {
    async function upload(uuid: string) {
      const launch = await createProjectLaunch(app, projectId, uuid);
      const payload = {
        files: [
          {
            path: uuid + "-result.json",
            content: JSON.stringify({
              uuid,
              testCaseId: "login",
              name: "Log in",
              status: "passed",
              labels: [{ name: "custom_field:environment", value: "from upload" }]
            })
          }
        ]
      };
      await app.inject({
        method: "POST",
        url: `/api/v1/launches/${launch.id}/results/json`,
        payload
      });
      await app.inject({ method: "POST", url: `/api/v1/launches/${launch.id}/close` });
      return launch.id;
    }
    await upload("first");
    const response = await patch("login", {
      customFields: { environment: "Manual" },
      caseFiles: [sample]
    });
    expect(response.statusCode).toBe(200);
    const linked = await create({ caseFiles: [], automationId: "login" });
    const launchId = await upload("next");
    const result = await get(`/api/v1/launches/${launchId}/results/next`);
    expect(result.statusCode).toBe(200);
    expect(result.body).not.toContain(sample.name);
    expect((await get(`${route}/${linked.id}`)).json().caseFiles).toEqual([]);
    expect((await get(`${route}/login`)).json()).toMatchObject({
      caseFiles: response.json().caseFiles,
      testCase: { customFields: { environment: "Manual" } }
    });
    await patch("login", { customFields: {} });
    await upload("last");
    expect((await get(`${route}/login`)).json().testCase.customFields).toEqual({});
    expect((await get(download("login", response.json().caseFiles[0].id))).rawPayload).toEqual(
      bytes
    );
  });

  it("rejects invalid custom fields while preserving untouched legacy data", async () => {
    const record = await create();
    const legacy = { field: "x".repeat(5001) };
    store.testCases.get(record.id)!.customFields = legacy;
    for (const customFields of [legacy, { field: 1 }, { " ": "x" }, [], { constructor: "x" }]) {
      expect((await patch(record.id, { customFields })).statusCode).toBe(400);
    }
    const edit = await patch(record.id, { name: "Still editable" });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().customFields).toEqual(legacy);
  });

  it("uses project- and case-scoped PostgreSQL binary data in a single transaction", async () => {
    store.driver = "postgres";
    const query = vi.fn(async (sql: string, params: unknown[]) => ({
      rows: sql.includes("SELECT content") ? [{ content: bytes }] : [],
      rowCount: 1
    }));
    const repositories = createPostgresRepositories(
      { query } as unknown as PostgresQueryable,
      testConfig()
    );
    store.repositories = repositories;
    store.transaction = async (work) => work(repositories);
    const transactions = vi.spyOn(store, "transaction");
    const record = await create({
      manualSteps: [{ action: "Sign in", expected: "" }],
      caseFiles: [{ ...sample, stepIndex: 0 }]
    });
    const file = record.caseFiles[0];
    expect(transactions).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "testhistory"."case_revisions"'),
      [
        expect.any(String),
        projectId,
        record.id,
        expect.stringContaining('"action":"created"'),
        expect.stringContaining(file.name)
      ]
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "testhistory"."test_case_files"'),
      [projectId, record.id, file.id, 0, file.name, file.mediaType, bytes, 0]
    );
    expect((await get(download(record.id, file.id))).rawPayload).toEqual(bytes);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("SELECT content"), [
      projectId,
      record.id,
      file.id
    ]);
    expect((await patch(record.id, { caseFiles: [{ id: file.id }] })).statusCode).toBe(200);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "testhistory"."test_case_files"'),
      [projectId, record.id, file.id, 0, null]
    );
    query.mockRejectedValueOnce(new Error("failed"));
    expect((await patch(record.id, { caseFiles: [] })).statusCode).toBe(500);
    const { stepIndex: _stepIndex, ...general } = file;
    expect(store.testCases.get(record.id)?.caseFiles).toEqual([general]);
  });
});
