import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApiApp } from "./app.js";
import { createProject, createProjectLaunch } from "./appTestHelpers.js";
import { createAppStore } from "./store.js";

const cases = "/api/v1/test-cases";
let app: FastifyInstance;
let projectId: string;
let store: ReturnType<typeof createAppStore>;

async function upload(scope: string, ids: string[]) {
  const launch = await createProjectLaunch(app, scope, "Automation");
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/launches/" + launch.id + "/results/json",
    payload: {
      files: ids.map((testCaseId, index) => {
        const uuid = testCaseId + index;
        return {
          path: uuid + "-result.json",
          content: JSON.stringify({
            testCaseId,
            uuid,
            name: "AT " + testCaseId,
            start: index + 1,
            status: ["failed", "passed", "broken"][index]
          })
        };
      })
    }
  });
  expect(response.statusCode).toBe(200);
  const close = await app.inject({
    method: "POST",
    url: "/api/v1/launches/" + launch.id + "/close"
  });
  expect(close.statusCode).toBe(200);
}

beforeEach(async () => {
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
  await upload(projectId, ["pay", "pay", "login"]);
});

afterEach(async () => {
  await app.close();
});

async function create(fields: Record<string, unknown> = { automationIds: ["pay", "login"] }) {
  const response = await app.inject({
    method: "POST",
    url: cases,
    payload: { projectId, name: "Manual", ...fields }
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

function patch(id: string, payload: Record<string, unknown>) {
  return app.inject({
    method: "PATCH",
    url: cases + "/" + id + "?projectId=" + projectId,
    payload
  });
}

async function read(path: string) {
  const response = await app.inject({
    method: "GET",
    headers: {
      "x-testhistory-actor-id": "project-owner",
      "x-testhistory-project-scope": projectId,
      "x-testhistory-scopes": "test-cases:read"
    },
    url: cases + path + (path.includes("?") ? "&" : "?") + "projectId=" + projectId
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

it("keeps all links, aggregates by latest result, and separates attempts in the same launch", async () => {
  const record = await create();
  const path = "/" + record.id;
  const links = { automationId: "pay", automationIds: ["pay", "login"] };
  expect(record).toMatchObject(links);
  const summary = { id: record.id, totalResults: 3, lastStatus: "broken", testCase: links };
  const detail = await read(path);
  expect(detail).toMatchObject({
    ...summary,
    identity: { value: "login" },
    automations: [
      { id: "pay", name: "AT pay", lastStatus: "passed", totalResults: 2 },
      { id: "login", name: "AT login", lastStatus: "broken", totalResults: 1 }
    ]
  });
  expect(detail.automation).toEqual({ id: "pay", name: "AT pay", workflowStatus: "active" });
  const history = await read(path + "/history");
  expect(history.points).toEqual(detail.history);
  expect(history.points).toMatchObject([
    { testCaseId: "pay", resultUuid: "pay0", attemptNumber: 1 },
    { testCaseId: "pay", resultUuid: "pay1", attemptNumber: 2 },
    { testCaseId: "login", resultUuid: "login2", attemptNumber: 1 }
  ]);
  for (const id of links.automationIds) {
    expect((await read("/" + id)).linkedCases).toMatchObject([{ id: record.id }]);
  }
  for (const filter of ["q=login", "thql=" + encodeURIComponent('automationId = "login"')]) {
    const list = await read("?view=automated&" + filter);
    expect(list.items).toContainEqual(
      expect.objectContaining({ ...summary, testCase: expect.objectContaining(links) })
    );
  }
  await patch(record.id, { automationIds: ["login", "pay"] });
  const compare = await read(path + "/history/compare?baseResultUuid=pay0&targetResultUuid=pay1");
  expect(compare).toMatchObject({ base: { resultUuid: "pay0" }, target: { resultUuid: "pay1" } });
});

it("validates multiple new links in one scan and skips revalidation on reorder", async () => {
  const reads = vi.spyOn(store.launches, "values");
  const record = await create();
  expect(reads).toHaveBeenCalledOnce();
  const update = await patch(record.id, { automationIds: ["login", "pay"] });
  expect(update.statusCode).toBe(200);
  expect(reads).toHaveBeenCalledOnce();
});

it("retains old primary links and supports reordering or detaching independently", async () => {
  const { id } = await create({ automationId: "pay" });
  const path = "/" + id;
  delete store.testCases.get(id)!.automationIds;
  expect((await read(path)).testCase.automationIds).toEqual(["pay"]);
  const links = { automationId: "login", automationIds: ["login", "pay"] };
  expect((await patch(id, { automationIds: links.automationIds })).json()).toMatchObject(links);
  await patch(id, { name: "Renamed" });
  expect((await read(path)).testCase).toMatchObject(links);
  await patch(id, { automationIds: ["pay"] });
  expect((await read("/login")).linkedCases).toEqual([]);
  expect(await read(path)).toMatchObject({ totalResults: 2, automation: { id: "pay" } });
  await patch(id, { automationIds: [] });
  const unlinked = await read(path);
  expect(unlinked.testCase).not.toHaveProperty("automationId");
  expect(unlinked).toMatchObject({ automations: [], totalResults: 0, history: [] });
  await patch(id, { automationId: "login" });
  expect((await read(path)).testCase.automationIds).toEqual(["login"]);
});

it("rejects invalid target sets without losing an existing link or crossing projects", async () => {
  const { id } = await create({ automationId: "pay" });
  const other = (await createProject(app)).id;
  await upload(other, ["foreign", "pay"]);
  for (const automationIds of [
    ["pay", "pay"],
    ["pay", id],
    ["pay", "foreign"],
    ["missing"],
    [""],
    [false],
    "pay",
    Array.from({ length: 51 }, (_, i) => String(i))
  ]) {
    expect((await patch(id, { automationIds })).statusCode, JSON.stringify(automationIds)).toBe(
      400
    );
  }
  expect((await patch("pay", { automationIds: ["login"] })).statusCode).toBe(400);
  expect(await read("/" + id)).toMatchObject({
    totalResults: 2,
    testCase: { automationIds: ["pay"] }
  });
});
