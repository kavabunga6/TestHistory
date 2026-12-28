import { expect, it, onTestFinished } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { closeLaunch } from "../routes/launchClose.js";
import { createAppStore, type Launch } from "../store.js";

it("queues a single summary for the matching owner, with no external requests and no report secrets", async () => {
  const store = createAppStore();
  const app = await createApiApp(store);
  onTestFinished(() => app.close());
  const project = await createProject(app);
  const token = (
    await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "admin", password: "admin" }
    })
  ).json().session.token;
  const headers = { authorization: "Bearer " + token };
  const base = "/api/v1/projects/" + project.id;
  const subscribe = (owner?: string) =>
    app.inject({
      method: "POST",
      url: base + "/integrations/notifications",
      headers,
      payload: {
        name: "Summary",
        provider: "generic",
        endpointUrl: "https://example.invalid/reports",
        events: ["test-stability.regression"],
        ...(owner ? { stabilityOwner: owner } : {})
      }
    });
  expect((await subscribe()).statusCode).toBe(400);
  const matching = await subscribe("Development team");
  expect(matching.statusCode).toBe(201);
  expect((await subscribe("Unrelated")).statusCode).toBe(201);
  const launch: Launch = {
    id: "one",
    projectId: project.id,
    name: "Private",
    status: "open",
    createdAt: new Date().toISOString(),
    results: [
      {
        name: "Private",
        uuid: "r1",
        testCaseId: "shared",
        status: "passed",
        steps: [],
        attachments: [],
        parameters: [{ name: "hidden", value: "hidden-input", mode: "hidden" }],
        labels: { owner: ["development team"] },
        raw: { uuid: "r1", name: "Private", statusDetails: { flaky: true, trace: "private-trace" } }
      },
      {
        name: "Other parameters",
        uuid: "r2",
        testCaseId: "shared",
        status: "passed",
        steps: [],
        attachments: [],
        parameters: [{ name: "hidden", value: "different", mode: "hidden" }],
        labels: { owner: ["Unrelated"] },
        raw: { uuid: "r2", name: "Other parameters" }
      }
    ]
  };
  store.launches.set(launch.id, launch as import("@testhistory/domain").Launch);
  const close = () => closeLaunch(store, launch, { type: "system", systemId: "fixture" });
  const previousAudit = store.securityAuditEvents.length;
  store.flushPersistence = () => {
    throw new Error("simulate write failure");
  };
  await expect(close()).rejects.toThrow("Could not save launch close");
  expect(store.integrationDeliveries.size).toBe(0);
  expect(store.securityAuditEvents).toHaveLength(previousAudit);
  expect(store.testCases.size).toBe(0);
  expect(launch.status).toBe("open");
  delete store.flushPersistence;
  const created = await Promise.all(Array.from({ length: 8 }, () => close()));
  expect(created.filter((item) => item.changed)).toHaveLength(1);
  expect(store.securityAuditEvents.length).toBe(previousAudit + 1);
  expect(store.integrationDeliveries.size).toBe(1);
  const notice = [...store.integrationDeliveries.values()][0]!;
  expect(notice.integrationId).toBe(matching.json().integration.id);
  expect(notice.payload).toMatchObject({
    stability: { affected: 1, flaky: 1, slow: 0, results: ["r1"] }
  });
  const report = await app.inject({
    url: base + "/analytics/stability?kind=flaky&query=development",
    headers
  });
  expect(report.statusCode).toBe(200);
  expect(report.json()).toMatchObject({
    total: 1,
    variants: 2,
    flaky: 1,
    slow: 0,
    items: [{ owners: ["development team"] }]
  });
  const record = store.testCases.get("shared")!;
  expect(record.members).toEqual(["Unrelated"]);
  record.editedFields = ["members"];
  record.members = ["Assigned QA"];
  const assigned = await app.inject({ url: base + "/analytics/stability?query=assigned", headers });
  expect(assigned.json()).toMatchObject({
    total: 1,
    items: [{ owners: ["Assigned QA", "development team"] }]
  });
  expect((await app.inject({ url: base + "/analytics/stability" })).statusCode).toBe(403);
  for (const secret of ["hidden-input", "private-trace"]) {
    expect(report.body).not.toContain(secret);
    expect(JSON.stringify(notice.payload)).not.toContain(secret);
  }
  expect(JSON.stringify(notice.payload)).not.toContain("development team");
});
