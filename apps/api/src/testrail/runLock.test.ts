import { setImmediate } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { saveRailGroup, type RunGroup } from "./saveRuns.js";

function group(projectId: string, name: string): RunGroup {
  return {
    labels: new Map(),
    runs: [
      {
        run: {
          id: "tr-fixture-R1",
          projectId,
          name,
          status: "open",
          createdAt: new Date(0).toISOString(),
          cases: [{ id: "tr-fixture-C1", name: "Login", result: "untested" }],
          context: {
            testRail: { sourceProjectId: 3, runId: 1, tests: [{ testId: 5, caseId: 1 }] }
          }
        },
        catalogNames: new Set(),
        results: []
      }
    ]
  };
}

it("queues imports behind manual grading and releases the queue after cancellation", async () => {
  const store = createAppStore();
  const app = await createApiApp(store);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => (release = resolve));
  try {
    const { id } = await createProject(app);
    const save = (name: string, signal = new AbortController().signal) =>
      saveRailGroup(store, group(id, name), "apply", "importer", signal);
    await expect(save("Original")).resolves.toMatchObject({ runs: { created: 1 } });
    const { testInventory, testRuns } = store.repositories;
    const append = testInventory.appendResults.bind(testInventory);
    const grading = vi
      .spyOn(testInventory, "appendResults")
      .mockImplementationOnce(async (...args) => {
        await pending;
        return append(...args);
      });
    const edit = app.inject({
      method: "PATCH",
      url: "/api/v1/projects/" + id + "/test-runs/tr-fixture-R1",
      headers: {
        "x-testhistory-project-scope": id,
        "x-testhistory-actor-id": "project-owner",
        "x-testhistory-scopes": "test-cases:write"
      },
      payload: { caseId: "tr-fixture-C1", result: "passed" }
    });
    await vi.waitFor(() => expect(grading).toHaveBeenCalledOnce());
    const lookup = vi.spyOn(testRuns, "findById");
    const cancel = new AbortController();
    const queued = Promise.allSettled([save("Cancelled", cancel.signal), save("Retry")]);
    await setImmediate();
    expect(lookup).not.toHaveBeenCalled();
    cancel.abort();
    release();
    expect((await edit).statusCode).toBe(200);
    expect(await queued).toMatchObject([
      { status: "rejected", reason: { reason: "deadline" } },
      { status: "fulfilled", value: { reason: "local_changes", runId: 1 } }
    ]);
    expect(store.testRuns.get("tr-fixture-R1")).toMatchObject({
      name: "Original",
      cases: [{ id: "tr-fixture-C1", result: "passed" }]
    });
    expect(await testRuns.listHistory(id, "tr-fixture-R1")).toMatchObject([
      { caseId: "tr-fixture-C1", result: "passed", actorId: "project-owner" }
    ]);
  } finally {
    release();
    await app.close();
  }
});
