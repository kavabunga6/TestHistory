import { describe, expect, it } from "vitest";
import type { TestHistoryPersistence } from "@testhistory/domain";
import { createApiApp } from "./app.js";
import { enqueueIssueDelivery } from "./integrationDeliveryService.js";
import { cleanupRuleFixture } from "./persistence/postgresTestUtils.js";
import { createAppStore } from "./store.js";
import { hydratePostgresAppStore } from "./postgresAppStore.js";

describe("PostgreSQL runtime projection", () => {
  it("reads plans, jobs, deliveries and rules from the repository after writes and restarts", async () => {
    const source = createAppStore();
    const project = {
      id: "00000000-0000-4000-8000-000000000201",
      key: "PG",
      name: "Repository",
      createdAt: "2026-08-09T00:00:00.000Z",
      updatedAt: "2026-08-09T00:00:00.000Z",
      version: 1
    };
    await source.repositories.projects.save(project);
    const path = `/api/v1/projects/${project.id}`;
    const expected = new Map<string, string>();
    for (const phase of ["write", "restart"]) {
      const store = await hydratePostgresAppStore({
        repositories: source.repositories,
        transaction: source.transaction,
        health: source.health,
        readStartup: async (sink) => sink.project(project)
      });
      const app = await createApiApp(store);
      try {
        if (phase === "write") {
          const plan = await app.inject({
            method: "POST",
            url: path + "/test-plans",
            payload: { name: "Smoke", selector: { tags: ["smoke"] } }
          });
          expect(plan.statusCode).toBe(201);
          const planId = plan.json<{ id: string }>().id;
          expected.set("test-plans", planId);
          const job = await app.inject({
            method: "POST",
            url: path + "/automation-jobs",
            payload: { name: "Pipeline", testPlanId: planId }
          });
          expect(job.statusCode).toBe(201);
          expected.set("automation-jobs", job.json<{ id: string }>().id);
          const delivery = await enqueueIssueDelivery({
            store,
            projectId: project.id,
            integrationId: "issue-tracker",
            summary: "Investigate",
            actor: { type: "actor", actorId: "qa" }
          });
          expected.set("integration-deliveries", delivery.id);
          await store.repositories.cleanupRules.save(cleanupRuleFixture());
        }
        for (const [resource, id] of expected) {
          const response = await app.inject({ method: "GET", url: path + "/" + resource });
          expect(response.statusCode).toBe(200);
          expect(response.json()).toMatchObject({ items: [{ id }] });
        }
        expect(await store.repositories.cleanupRules.listActive({ projectId: project.id })).toEqual(
          [cleanupRuleFixture()]
        );
        expect(store.testPlans.size + store.automationJobs.size).toBe(0);
        expect(store.integrationDeliveries.size + store.cleanupRules.size).toBe(0);
      } finally {
        await app.close();
      }
    }
  });

  it("hydrates durable repositories into the route-compatible runtime read model", async () => {
    const source = createAppStore();
    const persistence: TestHistoryPersistence = {
      repositories: source.repositories,
      health: async () => ({ driver: "postgres", writable: true, migrated: true }),
      transaction: source.transaction
    };
    await source.repositories.projects.save({
      id: "00000000-0000-4000-8000-000000000901",
      key: "PG",
      name: "PostgreSQL project",
      createdAt: "2026-08-09T00:00:00.000Z",
      updatedAt: "2026-08-09T00:00:00.000Z",
      version: 1
    });
    await source.repositories.launches.save({
      id: "launch-pg-1",
      projectId: "00000000-0000-4000-8000-000000000901",
      name: "PostgreSQL launch",
      status: "closed",
      resultCount: 0,
      createdAt: "2026-08-09T00:01:00.000Z",
      updatedAt: "2026-08-09T00:02:00.000Z",
      version: 1
    });
    await source.repositories.defectDispositions.append({
      id: "disposition-pg-1",
      projectId: "00000000-0000-4000-8000-000000000901",
      defectId: "defect:pg",
      action: "archived",
      occurrences: [{ launchId: "launch-pg-1", resultUuid: "result-pg-1" }],
      actorId: "owner",
      reason: "Test projection",
      occurredAt: "2026-08-09T00:03:00.000Z",
      createdAt: "2026-08-09T00:03:00.000Z",
      updatedAt: "2026-08-09T00:03:00.000Z",
      version: 1
    });

    const hydrated = await hydratePostgresAppStore(persistence);

    expect(hydrated.driver).toBe("postgres");
    expect(hydrated.projects.get("00000000-0000-4000-8000-000000000901")?.name).toBe(
      "PostgreSQL project"
    );
    expect(hydrated.launches.get("launch-pg-1")).toEqual(
      expect.objectContaining({ name: "PostgreSQL launch", results: [] })
    );
    expect(hydrated.defectDispositionEvents).toEqual([
      expect.objectContaining({ id: "disposition-pg-1" })
    ]);
    await expect(hydrated.health()).resolves.toEqual(
      expect.objectContaining({ driver: "postgres", writable: true })
    );
  });
});
