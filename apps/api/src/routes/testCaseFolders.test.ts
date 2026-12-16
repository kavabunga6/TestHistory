import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";

let app: FastifyInstance;
let projectId: string;
beforeAll(async () => {
  app = await createApiApp();
  projectId = (await createProject(app)).id;
  const other = (await createProject(app)).id;
  for (const [name, section, project, workflowStatus] of [
    ["Parent", "Платежи", projectId, "active"],
    ["Deep", " платежи / Карты / Visa ", projectId, "active"],
    ["Sibling", "Платежи B", projectId, "active"],
    ["Loose", "", projectId, "active"],
    ["Other", "Платежи/Чужое", other, "active"],
    ["Archive", "Платежи/Архив", projectId, "archived"]
  ] as const) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/test-cases",
      payload: {
        name,
        projectId: project,
        workflowStatus,
        ...(section ? { caseProperties: { section } } : {})
      }
    });
    expect(res.statusCode, res.body).toBe(201);
  }
});
afterAll(async () => {
  await app.close();
});

async function list(params: Record<string, string>) {
  const res = await app.inject({
    method: "GET",
    url: "/api/v1/test-cases",
    query: { projectId, view: "current", ...params }
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

it("computes folder counts across the full filtered project before subtree filtering and paging", async () => {
  const result = await list({
    folder: "Платежи",
    includeFolders: "true",
    limit: "1",
    sort: "name",
    order: "asc"
  });
  expect(result.items).toHaveLength(1);
  expect(result.page.total).toBe(2);
  expect(result.folders).toEqual(
    expect.arrayContaining([
      { path: "", count: 1 },
      { path: "Платежи", count: 2 },
      { path: "платежи/Карты", count: 1 },
      { path: "платежи/Карты/Visa", count: 1 },
      { path: "Платежи B", count: 1 }
    ])
  );
  expect(result.folders).toHaveLength(5);
  expect((await list({ folder: "платежи / карты" })).items).toMatchObject([{ name: "Deep" }]);
  expect((await list({ folder: "" })).items).toMatchObject([{ name: "Loose" }]);
  expect((await list({ folder: "Платежи", view: "archived" })).items).toMatchObject([
    { name: "Archive" }
  ]);
  expect(await list({ folder: "Платежи", q: "loose", includeFolders: "true" })).toMatchObject({
    items: [],
    folders: [{ path: "", count: 1 }]
  });
  expect(await list({})).not.toHaveProperty("folders");
});

it("matches a complete subtree in THQL and dynamic plan previews, leaving section equality exact", async () => {
  const thql = 'folder = "Платежи"';
  const matches = await list({ thql });
  expect(matches.page.total).toBe(2);
  expect((await list({ thql: 'section = "Платежи"' })).items).toMatchObject([{ name: "Parent" }]);
  expect((await list({ thql: 'folder = ""' })).items).toMatchObject([{ name: "Loose" }]);
  const preview = await app.inject({
    method: "POST",
    url: "/api/v1/projects/" + projectId + "/test-plans/preview",
    payload: { selector: { thql } }
  });
  expect(preview.statusCode, preview.body).toBe(200);
  expect(
    preview
      .json()
      .items.map((item: { name: string }) => item.name)
      .sort()
  ).toEqual(["Deep", "Parent"]);
});

it("requires the same project access for folder metadata and cases", async () => {
  const res = await app.inject({
    method: "GET",
    url: "/api/v1/test-cases",
    query: { projectId, includeFolders: "true" },
    headers: { authorization: "Bearer invalid" }
  });
  expect(res.statusCode).toBe(403);
  expect(res.json()).not.toHaveProperty("folders");
});
