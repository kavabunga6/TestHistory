import { afterEach, expect, it, vi } from "vitest";
import type { ManualResult, TestRun } from "@testhistory/domain";
import { createAppStore } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { railBase, railSourceId, RailError, TestRailReader } from "./client.js";
import { importDetails } from "./importDetails.js";
import { importRuns } from "./importRuns.js";
import { ProjectPreview } from "./projectPreview.js";
import type { RunGroup } from "./saveRuns.js";

const project = "destination";
const options = { mode: "preview", sourceProjectId: 3 } as const;
const connection = {
  deployment: "cloud",
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "example-project-preview-key"
} as const;
const source = railSourceId(project, railBase(connection), options.sourceProjectId);
const stamp = "2024-01-01T00:00:00.000Z";
afterEach(() => {
  vi.unstubAllGlobals();
});

function reader() {
  return new TestRailReader(connection, new AbortController().signal);
}

function fixture() {
  const data: Record<string, unknown> = {
    "get_project/3": { id: 3, name: "Example", suite_mode: 1 },
    "get_plans/3": [{ id: 4 }],
    "get_plan/4": {
      id: 4,
      name: "Plan",
      created_on: 1700000000,
      milestone_id: 7,
      entries: [{ runs: [{ id: 8, plan_id: 4, name: "Run", created_on: 1700000000 }] }]
    },
    "get_runs/3": [],
    "get_runs/3&is_completed=0": [],
    get_statuses: [],
    "get_tests/8": [
      { id: 13, case_id: 21 },
      { id: 14, case_id: 22 }
    ],
    "get_results_for_run/8": [
      { id: 31, test_id: 13, status_id: 1, comment: "[icon](index.php?/attachments/get/61)" },
      {
        id: 32,
        test_id: 14,
        status_id: 5,
        custom_step_results: [{ actual: "[screenshot](index.php?/attachments/get/62)" }]
      }
    ],
    "get_milestones/3": [{ id: 7, name: "Release" }],
    "get_users/3": [{ id: 9, name: "QA" }],
    "get_attachments_for_test/13": [{ id: 61, size: 2, name: "icon.png" }],
    "get_attachments_for_test/14": [{ id: 62, size: 3, name: "screen.png" }]
  };
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.split("?/api/v2/")[1]!;
    if (!Object.hasOwn(data, path)) return new Response(null, { status: 404 });
    return Response.json(data[path]);
  });
  const create = (caseId: number) => {
    const item = newTestCaseRecord(
      project,
      source + "-C" + caseId,
      { name: "Test " + caseId },
      stamp
    );
    item.manual = true;
    item.testRailImport = {
      caseId,
      sourceProjectId: 3,
      updatedAt: stamp,
      digest: "source",
      sectionId: 1,
      fileDigests: []
    };
    return item;
  };
  return { create, data };
}

it("resolves new, changed and stored cases, inherited milestones and legacy attachment links without destination writes", async () => {
  const { create } = fixture();
  const store = createAppStore();
  const previous = create(21);
  const added = create(22);
  const other = create(23);
  store.testCases.set(previous.id, previous);
  store.testCases.set(other.id, other);
  const account = vi.fn();
  const preview = new ProjectPreview(account);
  const view = preview.view(store);
  preview.cases.set(previous.id, { ...previous, name: "Renamed" });
  preview.cases.set(added.id, added);
  expect(view.testCases.get(other.id)).toBe(other);
  const report = await importRuns(view, project, reader(), options, "qa", preview.accept);
  expect(report).toMatchObject({
    status: "complete",
    missingCases: 0,
    plans: { created: 1 },
    runs: { created: 1 },
    results: { created: 2 }
  });
  expect(account).toHaveBeenCalledTimes(3);
  const runId = source + "-R8";
  const run = await view.repositories.testRuns.findById(project, runId);
  expect(run?.cases.map((item) => item.name)).toEqual(["Renamed", added.name]);
  expect(await view.repositories.testRuns.findById("other", runId)).toBeUndefined();
  expect(await view.repositories.testRuns.listHistory("other", runId)).toEqual([]);
  expect(await view.repositories.testRuns.listRailTargets(project, "other", 0, 10)).toEqual([]);
  expect(await view.repositories.testRuns.listRailMilestones("other", source)).toEqual({
    plans: [],
    runs: []
  });
  const details = await importDetails(view, project, reader(), options, "qa");
  expect(details).toMatchObject({
    status: "complete",
    linkedRuns: 1,
    linkedPlans: 1,
    users: { created: 1 },
    milestones: { created: 1 },
    files: { created: 2 }
  });
  expect(await importRuns(view, project, reader(), options, "qa", preview.accept)).toMatchObject({
    runs: { unchanged: 1 },
    plans: { unchanged: 1 },
    results: { unchanged: 2 }
  });
  expect(account).toHaveBeenCalledTimes(3);
  expect(store.testCases.get(previous.id)?.name).toBe(previous.name);
  expect(store.testCases.has(added.id)).toBe(false);
  expect(
    store.testRuns.size +
      store.manualResults.size +
      store.testPlans.size +
      store.milestones.size +
      store.railUsers.size +
      store.railFiles.size +
      store.securityAuditEvents.length
  ).toBe(0);
  for (const [id, record] of preview.cases) store.testCases.set(id, record);
  const observe = vi.fn();
  expect(
    await importRuns(store, project, reader(), { ...options, mode: "apply" }, "qa", observe)
  ).toEqual({ ...report, mode: "apply" });
  expect(observe).not.toHaveBeenCalled();
  expect(await importDetails(store, project, reader(), options, "qa")).toEqual(details);
  const stored = store.testRuns.get(runId)!;
  stored.cases[0]!.comment = "Local comment";
  expect(
    await importRuns(
      new ProjectPreview(account).view(store),
      project,
      reader(),
      options,
      "qa",
      observe
    )
  ).toMatchObject({ conflicts: 1 });
  expect(observe).not.toHaveBeenCalled();
});

it("aborts rather than publishing an incomplete group when the projection budget runs out", async () => {
  const { create } = fixture();
  for (const threshold of [0, 1, 2]) {
    let count = 0;
    const preview = new ProjectPreview(() => {
      if (count++ === threshold) throw new RailError("projection_limit");
    });
    const view = preview.view(createAppStore());
    const added = create(22);
    preview.cases.set(added.id, added);
    await expect(
      importRuns(view, project, reader(), options, "qa", preview.accept)
    ).rejects.toHaveProperty("reason", "projection_limit");
    expect(await view.repositories.testRuns.listRailTargets(project, source, 0, 10)).toEqual([]);
    expect(await view.repositories.testPlans.findById(project, source + "-P4")).toBeUndefined();
  }
});

function generate(id: number, size: number, change: number) {
  const tests = Array.from({ length: size }, (_, i) => ({
    caseId: i + 1,
    testId: id * 1000 + i + 1
  }));
  const run: TestRun = {
    id: source + "-R" + id,
    projectId: project,
    name: "Run " + change,
    status: "open",
    createdAt: stamp,
    cases: tests.map(({ caseId }) => ({
      id: source + "-C" + caseId,
      name: "Case " + caseId,
      result: "passed"
    })),
    context: {
      testRail: {
        runId: id,
        sourceProjectId: 3,
        tests,
        ...(change % 3 ? { milestoneId: change } : {})
      }
    }
  };
  const results: ManualResult[] = tests.map(({ testId }, idx) => ({
    caseId: run.cases[idx]!.id,
    id: run.id + "-A" + testId,
    kind: "result",
    result: "passed",
    createdAt: stamp,
    comment: "Attempt " + change,
    testRail: { testId, resultId: testId }
  }));
  return { run, results, catalogNames: new Set<string>() };
}

it("matches the destination's ordered pages, history and milestone links across generated overlapping and repeated updates", async () => {
  const store = createAppStore();
  const applied = createAppStore();
  const preview = new ProjectPreview(() => {});
  const choices = [1, 2, 10, 20, 3, 100, 11, 101];
  for (const id of choices.slice(0, 5)) {
    const { run, results } = generate(id, 122, id);
    for (const target of [store, applied])
      await target.repositories.testRuns.saveImported(run, results, true);
  }
  const baseline = await store.repositories.testRuns.listRailTargets(project, source, 0, 10000);
  let seed = 3412;
  const next = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const covered = new Set<number>();
  for (let i = 1; i <= 27; i++) {
    const id = choices[next(choices.length)]!;
    covered.add(id);
    const item = generate(id, 1 + next(160), i);
    const group: RunGroup = { runs: [item], labels: new Map() };
    preview.accept(group);
    if (i % 3 === 0) preview.accept(group);
    await applied.repositories.testRuns.saveImported(
      item.run,
      item.results,
      !applied.testRuns.has(item.run.id)
    );
    const actual = preview.view(store).repositories.testRuns;
    const expected = applied.repositories.testRuns;
    const all = await expected.listRailTargets(project, source, 0, 10000);
    for (const offset of [
      0,
      1,
      20,
      21,
      511,
      512,
      513,
      all.length - 1,
      all.length,
      0,
      next(all.length)
    ]) {
      const size = 1 + next(30);
      expect(await actual.listRailTargets(project, source, offset, size)).toEqual(
        all.slice(offset, offset + size)
      );
    }
    const testIds = [item.results[0]!.testRail!.testId, item.results.at(-1)!.testRail!.testId];
    expect(await actual.listHistory(project, item.run.id, testIds)).toEqual(
      await expected.listHistory(project, item.run.id, testIds)
    );
    const links = await actual.listRailMilestones(project, source);
    const persisted = await expected.listRailMilestones(project, source);
    expect(links.plans).toEqual(persisted.plans);
    expect(links.runs.sort((a, b) => a.runId - b.runId)).toEqual(
      persisted.runs.sort((a, b) => a.runId - b.runId)
    );
    expect(
      await preview
        .view(store)
        .transaction((repos) => repos.testRuns.findById(project, item.run.id))
    ).toEqual(item.run);
  }
  expect(covered.size).toBe(choices.length);
  expect(await store.repositories.testRuns.listRailTargets(project, source, 0, 10000)).toEqual(
    baseline
  );
});
