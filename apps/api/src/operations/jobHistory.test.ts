import { getProjectAccessSettings } from "../routes/projectSettings.js";
import type { PersistentIntegrationDelivery, Project, RailJobRecord } from "@testhistory/domain";
import { expect, it, onTestFinished, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createLaunch } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { jobHistory } from "./jobHistory.js";
import { retryDelivery } from "./retryDelivery.js";

function fixture(project: Project) {
  const now = new Date().toISOString();
  project.accessSettings = {
    ...getProjectAccessSettings(project, now),
    updatedAt: now,
    notificationIntegrations: [
      {
        id: "route",
        provider: "generic",
        enabled: true,
        name: "Example",
        events: ["launch.closed"],
        endpointUrl: "https://example.invalid/secret",
        createdAt: now,
        updatedAt: now,
        createdBy: "admin"
      }
    ]
  };
  const delivery: PersistentIntegrationDelivery = {
    id: "delivery:fixture",
    projectId: project.id,
    kind: "notification",
    event: "launch.closed",
    integrationId: "route",
    payload: { sensitive: "private-data" },
    status: "dead",
    attempts: 5,
    maxAttempts: 5,
    version: 6,
    createdAt: now,
    updatedAt: now,
    nextAttemptAt: now,
    lastError: "private-data",
    responseStatus: 500
  };
  return delivery;
}

it("returns a scoped chronological history, neutral diagnostics and the action the actor may perform", async () => {
  const store = createAppStore();
  const app = await createApiApp(store);
  onTestFinished(() => app.close());
  const a = await createLaunch(app),
    b = await createLaunch(app);
  const project = store.projects.get(a.projectId)!;
  const delivery = fixture(project);
  const now = delivery.createdAt;
  store.integrationDeliveries.set(delivery.id, delivery);
  const record: RailJobRecord = {
    job: {
      id: "rail",
      projectId: project.id,
      sourceProjectId: 1,
      deployment: "cloud",
      mode: "apply",
      stages: ["cases", "runs"],
      stage: "runs",
      status: "paused",
      createdAt: now,
      updatedAt: now,
      batches: 32,
      reports: {},
      log: Array.from({ length: 31 }, (_, batch) => ({
        stage: "runs",
        reason: "private-data checksum",
        batch
      })),
      omitted: 2
    },
    actorId: "default-admin",
    sourceId: "private-data",
    version: 2,
    encryptedConnection: [
      "v1",
      Buffer.alloc(12).toString("base64url"),
      Buffer.alloc(16).toString("base64url"),
      Buffer.from("private-data").toString("base64url")
    ].join("."),
    position: { stage: "runs", offset: 1 }
  };
  await store.repositories.railMigration.saveJob({ ...record, version: 1 }, null);
  store.automationJobs.set("ci", {
    id: "ci",
    projectId: project.id,
    name: "private-data",
    trigger: "ci",
    requestedBy: "private-data",
    status: "failed",
    launchId: a.id,
    external: {
      provider: "jenkins",
      pipelineUrl: "https://example.invalid/run?token=private-data"
    },
    createdAt: now,
    updatedAt: now,
    version: 1
  });
  for (const launch of [a, b])
    store.uploadJobs.set(launch.id, {
      id: launch.id,
      launchId: launch.id,
      status: "failed",
      errors: [{ path: "private-data", errors: ["private-data checksum"], warnings: [] }],
      createdAt: now,
      updatedAt: now,
      storedArtifacts: 0,
      importedResults: 0,
      duplicateResults: 0,
      receivedFiles: 1
    });
  const restricted = await jobHistory(store, project, "user", false, {});
  expect(restricted.items.map((job) => job.kind).sort()).toEqual(["ci", "upload"]);
  const login = await app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email: "admin", password: "admin" }
  });
  const headers = { authorization: "Bearer " + login.json().session.token };
  const base = "/api/v1/projects/" + project.id + "/operations/";
  const response = await app.inject({ url: base + "jobs", headers });
  expect(response.statusCode).toBe(200);
  expect(response.body).not.toContain("private-data");
  expect(response.body).not.toContain(record.encryptedConnection);
  expect(response.body).not.toContain(b.id);
  expect(response.json()).toMatchObject({ total: 4 });
  expect(response.json().items).toContainEqual(
    expect.objectContaining({
      kind: "testrail",
      action: "resume",
      omitted: 8,
      processed: 1,
      total: 2
    })
  );
  expect(
    (await app.inject({ url: base + "jobs?kind=upload&state=failed&limit=1", headers })).json()
  ).toMatchObject({ total: 1, items: [{ reason: "checksum" }] });
  expect((await app.inject({ url: base + "jobs" })).statusCode).toBe(403);
  const retry = () =>
    app.inject({
      method: "POST",
      url: base + "deliveries/" + encodeURIComponent(delivery.id) + "/retry",
      headers,
      payload: { revision: 6 }
    });
  const outcomes = await Promise.all(Array.from({ length: 8 }, retry));
  expect(outcomes.filter((item) => item.statusCode === 202)).toHaveLength(1);
  expect(outcomes.filter((item) => item.statusCode === 409)).toHaveLength(7);
  expect(store.integrationDeliveries.get(delivery.id)).toMatchObject({
    attempts: 5,
    maxAttempts: 6,
    status: "pending",
    version: 7
  });
  expect(
    store.securityAuditEvents.filter((event) => event.type === "integration-delivery.queued")
  ).toHaveLength(1);
});

it("never resends an issue, a leased delivery, a newer revision or a delivery after access was revoked", async () => {
  const store = createAppStore();
  const project = { id: "p", key: "p", name: "project", createdAt: new Date().toISOString() };
  const original = fixture(project);
  store.projects.set(project.id, project);
  for (const status of ["dead", "delivered", "processing", "pending", "retrying"] as const) {
    for (const kind of ["issue", "notification"] as const) {
      for (const revision of [5, 6, 7]) {
        for (const allow of [true, false]) {
          const saved = { ...original, kind, status };
          store.integrationDeliveries.set(saved.id, saved);
          const outcome = await retryDelivery(store, project.id, saved.id, revision, () =>
            allow ? "admin" : undefined
          );
          const valid = allow && revision === 6 && kind === "notification" && status === "dead";
          expect(outcome === "queued").toBe(valid);
          expect(store.integrationDeliveries.get(saved.id) === saved).toBe(!valid);
        }
      }
    }
  }
  store.integrationDeliveries.set(original.id, {
    ...original,
    lease: { workerId: "one", token: "private", expiresAt: original.createdAt }
  });
  expect(await retryDelivery(store, "p", original.id, 6, () => "admin")).toBe("conflict");
  store.integrationDeliveries.set(original.id, original);
  store.flushPersistence = vi.fn(() => {
    throw new Error("not writable");
  });
  const count = store.securityAuditEvents.length;
  await expect(retryDelivery(store, "p", original.id, 6, () => "admin")).rejects.toThrow();
  expect(store.integrationDeliveries.get(original.id)).toBe(original);
  expect(store.securityAuditEvents.length).toBe(count);
});
