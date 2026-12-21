import { afterEach, expect, it, vi } from "vitest";
import type { TestRailConnection } from "@testhistory/contracts";
import type { TestRun, ManualResult } from "@testhistory/domain";
import { createAppStore } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { railBase, railSourceId, TestRailReader, type Row } from "./client.js";
import { importCatalogs, importRunCatalogs } from "./importCatalogs.js";
import { extrasReport } from "./importExtras.js";
import { ProjectPreview } from "./projectPreview.js";
import { runDigest, saveRailGroup } from "./saveRuns.js";

const project = "destination";
const stamp = "2024-01-01T10:00:00.000Z";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function fixture(deployment: "cloud" | "server" = "cloud") {
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "rail.example.test");
  const connection: TestRailConnection = {
    deployment,
    baseUrl:
      deployment === "cloud" ? "https://import.testrail.io" : "https://rail.example.test/testrail",
    email: "qa@example.test",
    apiKey: "fictional-reader-key"
  };
  const id = railSourceId(project, railBase(connection), 7);
  const store = createAppStore();
  const master: Row[] = [
    {
      id: 101,
      section_id: 11,
      suite_id: 1,
      type_id: 2,
      priority_id: 5,
      labels: [{ id: 6, title: "Flaky" }]
    }
  ];
  const baseline: Row[] = [{ id: 201, section_id: 22, suite_id: 2 }];
  const configs = [
    { id: 2, group_id: 1, name: "Edge" },
    { id: 1, group_id: 1, name: "Chrome" }
  ];
  const groups = [{ id: 1, name: "Browser", project_id: 7, configs }];
  const root = { id: 1, name: "Main", is_master: true };
  const suites = [{ id: 2, name: "v1", is_baseline: true }, root];
  const resultFields = [
    { id: 1, system_name: "custom_result_info", label: "Info", type_id: 1 },
    { id: 2, system_name: "custom_checked", label: "Checked", type_id: 5 },
    { id: 3, system_name: "custom_count", label: "Count", type_id: 2 },
    {
      id: 4,
      system_name: "custom_other",
      label: "Other project",
      type_id: 1,
      configs: [{ context: { project_ids: [9] } }]
    }
  ];
  const rows: Row = {
    "get_project/7": { id: 7, name: "Team", suite_mode: 2 },
    "get_suites/7": suites,
    "get_sections/7&suite_id=1": [
      { id: 11, parent_id: 10, name: "Signup" },
      { id: 10, name: "Web" }
    ],
    "get_sections/7&suite_id=2": [{ id: 22, name: "Snapshot" }],
    "get_cases/7&suite_id=1": master,
    "get_cases/7&suite_id=2": baseline,
    "get_configs/7": groups,
    get_case_types: [{ id: 2, name: "Manual" }],
    get_priorities: [{ id: 5, name: "High", priority: 1 }],
    get_statuses: [{ id: 8, name: "custom", label: "Deferred" }],
    get_result_fields: resultFields
  };
  vi.stubGlobal("fetch", async (url: string) => {
    const path = url.split("?/api/v2/")[1]!;
    const value = rows[path];
    if (value === undefined) return new Response(connection.apiKey, { status: 404 });
    const key = path.split("/")[0]!.slice(4).replace("results_for_run", "results");
    return Response.json(
      deployment === "cloud" && Array.isArray(value)
        ? { [key]: value, _links: { next: null } }
        : value
    );
  });
  const reader = (signal = new AbortController().signal) => new TestRailReader(connection, signal);
  function seed(caseId: number, suiteId: number, sectionId: number) {
    const key = id + "-C" + caseId;
    const item = newTestCaseRecord(project, key, { name: "C" + caseId }, stamp);
    item.manual = true;
    item.manualSteps = [{ action: "Sign in", expected: "Ready" }];
    item.testRailImport = {
      caseId,
      suiteId,
      sectionId,
      sourceProjectId: 7,
      digest: "source",
      updatedAt: stamp,
      fileDigests: []
    };
    store.testCases.set(key, item);
    return item;
  }
  seed(101, 1, 11);
  const frozen = seed(201, 2, 22);
  function run(runId: number, size = 1) {
    const owner = id + "-R" + runId;
    const tests = Array.from({ length: size }, (_, i) => ({
      caseId: i === 0 ? 201 : 300 + i,
      testId: 1000 + i
    }));
    const run: TestRun = {
      id: owner,
      name: "Run",
      projectId: project,
      createdAt: stamp,
      status: "closed",
      cases: tests.map(({ caseId }) => ({
        id: id + "-C" + caseId,
        name: "C" + caseId,
        result: "passed"
      })),
      context: { testRail: { runId, suiteId: 2, configIds: [1], sourceProjectId: 7, tests } }
    };
    run.context!.testRail!.digest = runDigest(run);
    const results: ManualResult[] = [
      {
        id: owner + "-A" + runId,
        caseId: frozen.id,
        kind: "result",
        result: "passed",
        testRail: { testId: 1000, resultId: runId }
      }
    ];
    const row: Row = {
      id: runId,
      test_id: 1000,
      custom_checked: false,
      custom_count: 0,
      custom_result_info: "Ok",
      custom_other: "Private"
    };
    rows["get_results_for_run/" + runId] = [row];
    return { run, results, row, catalogNames: new Set<string>() };
  }
  async function apply(mode: "preview" | "apply" = "apply", view = store) {
    const report = extrasReport(mode);
    const targets = await importCatalogs(view, project, reader(), 7, mode, report);
    return { report, targets };
  }
  async function enrich(offset = 0, mode: "preview" | "apply" = "apply", view = store) {
    const report = extrasReport(mode);
    const targets = await importRunCatalogs(view, project, reader(), 7, mode, report, offset);
    return { report, ...targets };
  }
  const assets = (kind: string) =>
    store.repositories.railMigration.listAssets(project, { kind }, 0, 100);
  return {
    store,
    id,
    reader,
    apply,
    enrich,
    seed,
    run,
    master,
    suites,
    configs,
    rows,
    assets,
    frozen,
    connection
  };
}

for (const deployment of ["cloud", "server"] as const) {
  it(
    "previews, links and replays " + deployment + " suites, configs and historical custom results",
    async () => {
      const f = fixture(deployment);
      const snapshot = f.run(5);
      const group = { runs: [snapshot], labels: new Map<number, string>() };
      const projection = new ProjectPreview(() => {});
      for (const entry of f.store.testCases.values()) projection.cases.set(entry.id, entry);
      f.store.testCases.clear();
      projection.accept(group);
      const view = projection.view(f.store);
      const preview = await f.apply("preview", view);
      expect(preview.targets).toEqual({ caseIds: [101, 201], sectionIds: [10, 11, 22] });
      expect(preview.report).toMatchObject({
        status: "complete",
        suites: { created: 2 },
        baselines: { created: 1 },
        configurations: { created: 1 },
        resultFields: { created: 3 }
      });
      expect((await f.enrich(0, "preview", view)).report).toMatchObject({
        runMetadata: { created: 1 },
        resultValues: { created: 1 }
      });
      expect(
        f.store.railAssets.size +
          f.store.suiteBaselines.size +
          f.store.configurationGroups.size +
          f.store.testSuites.size
      ).toBe(0);
      for (const row of projection.cases.values()) f.store.testCases.set(row.id, row);
      const { testRuns, testInventory } = f.store.repositories;
      await testRuns.saveImported(snapshot.run, snapshot.results, true);
      expect((await f.apply()).report).toMatchObject({ ...preview.report, mode: "apply" });
      const baseline = await testInventory.findBaseline(project, f.id + "-B2");
      expect(baseline).toMatchObject({
        suiteId: f.id + "-SU1",
        cases: [{ id: f.id + "-C201", manualSteps: f.frozen.manualSteps }]
      });
      expect(await f.assets("section")).toContainEqual(
        expect.objectContaining({
          sourceKey: "11",
          data: expect.objectContaining({ path: "Main/Web/Signup" })
        })
      );
      expect(await f.assets("caseMetadata")).toContainEqual(
        expect.objectContaining({
          ownerId: f.id + "-C101",
          data: expect.objectContaining({
            priorityId: 5,
            typeId: 2,
            sectionId: 11,
            labels: [{ id: 6, title: "Flaky" }]
          })
        })
      );
      expect((await f.enrich()).report).toMatchObject({
        status: "complete",
        runMetadata: { created: 1 },
        resultValues: { created: 1 }
      });
      const run = await testRuns.findById(project, snapshot.run.id);
      expect(run?.context).toMatchObject({
        suiteId: f.id + "-SU1",
        baselineId: f.id + "-B2",
        configurations: [{ id: f.id + "-V1", name: "Chrome", groupId: f.id + "-G1" }]
      });
      const [entry] = await f.assets("resultValues");
      expect(entry?.ownerId).toBe(snapshot.results[0]!.id);
      expect(entry?.data.values).toEqual([
        { fieldId: 2, systemName: "custom_checked", value: false, display: "Нет" },
        { fieldId: 3, systemName: "custom_count", value: 0, display: "0" },
        { fieldId: 1, systemName: "custom_result_info", value: "Ok" }
      ]);
      expect(JSON.stringify([...f.store.railAssets.values()])).not.toContain("Private");
      const count = f.store.railAssets.size;
      f.suites.reverse();
      f.configs.reverse();
      expect((await f.apply()).report).toMatchObject({
        status: "complete",
        suites: { unchanged: 2 },
        baselines: { unchanged: 1 },
        configurations: { unchanged: 1 }
      });
      expect(
        await saveRailGroup(f.store, group, "apply", "actor", f.reader().signal)
      ).toMatchObject({ runs: { unchanged: 1 }, results: { unchanged: 1 } });
      expect((await f.enrich()).report).toMatchObject({
        status: "complete",
        runMetadata: { unchanged: 1 },
        resultValues: { unchanged: 1 }
      });
      expect(f.store.railAssets.size).toBe(count);
      f.frozen.manualSteps![0]!.action = "Local change";
      f.frozen.updatedAt = "2024-10-01T00:00:00.000Z";
      expect((await f.apply()).report.conflicts).toBe(1);
      expect(
        (await testInventory.findBaseline(project, f.id + "-B2"))?.cases[0]?.manualSteps?.[0]
          ?.action
      ).toBe("Sign in");
    }
  );
}

it("preserves stable source IDs through generated preview, append, reorder and partial response sequences", async () => {
  for (const seed of [0, 1, 7, 0x7fffffff]) {
    const f = fixture(seed % 2 === 0 ? "cloud" : "server");
    let state = seed;
    const expected = new Set([f.id + "-C101"]);
    await f.apply();
    for (let i = 0; i < 16; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const operation = state % 4;
      const key = 500 + i;
      const saved = f.master.slice();
      if (operation === 0 || operation === 1) {
        f.seed(key, 1, 11);
        f.master.push({ id: key, section_id: 11, suite_id: 1 });
      } else if (operation === 2) f.master.reverse();
      else f.master.pop();
      const before = structuredClone(f.store.railAssets);
      const { report } = await f.apply(operation === 0 ? "preview" : "apply");
      if (operation === 0) expect(f.store.railAssets).toEqual(before);
      if (operation === 1) expected.add(f.id + "-C" + key);
      if (operation === 3)
        expect(report.issues).toContainEqual({ reason: "source_removed", suiteId: 1 });
      if (operation === 0 || operation === 3) f.master.splice(0, f.master.length, ...saved);
      const suite = await f.store.repositories.testInventory.findSuite(project, f.id + "-SU1");
      expect(new Set(suite?.caseIds)).toEqual(expected);
      expect(suite?.caseIds).toHaveLength(expected.size);
      expect(await f.assets("caseMetadata")).toHaveLength(expected.size + 1);
    }
  }
});

it("resumes on run boundaries, including a run larger than a page and a shared plan", async () => {
  const f = fixture();
  const ids = Array.from({ length: 14 }, (_, index) => 100 + index);
  const plan = f.id + "-P9";
  f.store.testPlans.set(plan, {
    projectId: project,
    id: plan,
    name: "Plan",
    selector: {},
    status: "active",
    createdAt: stamp,
    updatedAt: stamp,
    version: 1,
    createdBy: "qa",
    testRail: { sourceProjectId: 7, planId: 9, importedVersion: 1, runIds: ids }
  });
  for (const id of ids) {
    const { run, results } = f.run(id, id === 100 ? 513 : 1);
    run.testPlanId = plan;
    run.context!.testRail!.planId = 9;
    await f.store.repositories.testRuns.saveImported(run, results, true);
  }
  await f.apply();
  const seen: number[] = [];
  const plans: number[] = [];
  let offset = 0;
  do {
    const page = await f.enrich(offset);
    expect(page.report.status).toBe("complete");
    seen.push(...page.runIds);
    plans.push(...page.planIds);
    offset = page.nextOffset ?? 0;
  } while (offset);
  expect(seen).toEqual(ids);
  expect(plans).toEqual([9]);
  expect(await f.assets("resultValues")).toHaveLength(ids.length);
});

it("isolates malformed source identities and never archives echoed credentials", async () => {
  const f = fixture();
  const { run, results, row } = f.run(3);
  await f.store.repositories.testRuns.saveImported(run, results, true);
  f.master.push(
    { id: 0, section_id: 11 },
    { id: 203, project_id: 8, section_id: 11 },
    { id: 204, section_id: 11 }
  );
  f.configs[0]!.name = f.connection.apiKey;
  const { report } = await f.apply();
  expect(report).toMatchObject({ status: "partial", failed: 3, skipped: 1 });
  expect(f.store.configurationGroups.size).toBe(0);
  row.custom_result_info = f.connection.apiKey;
  expect((await f.enrich()).report.failed).toBe(2);
  row.custom_result_info = "Safe";
  row.test_id = 3000;
  expect((await f.enrich()).report.issues).toContainEqual({
    reason: "project_mismatch",
    kind: "error",
    runId: 3,
    resultId: 3
  });
  expect(await f.assets("resultValues")).toHaveLength(0);
  expect(JSON.stringify([report, ...f.store.railAssets.values()])).not.toContain(
    f.connection.apiKey
  );
});

it("restores both native and archive records if a file-backed flush fails", async () => {
  const f = fixture();
  f.store.flushPersistence = () => {
    if (f.store.testSuites.size) throw new Error("storage");
  };
  await expect(f.apply()).rejects.toThrow("storage");
  expect(f.store.testSuites.size).toBe(0);
  expect(await f.assets("suite")).toHaveLength(0);
  delete f.store.flushPersistence;
  expect((await f.apply()).report.suites.created).toBe(2);
});

it("reports expected conflicts outside transactions that sanitize thrown errors", async () => {
  const f = fixture();
  await f.apply();
  const { run, results } = f.run(9);
  await f.store.repositories.testRuns.saveImported(run, results, true);
  const original = f.store.transaction;
  f.store.transaction = (work) =>
    original((repos) =>
      work({ ...repos, testRuns: { ...repos.testRuns, findById: async () => undefined } })
    ).catch(() => {
      throw new Error("PostgreSQL transaction failed");
    });
  f.master.length = 0;
  const { report } = await f.apply();
  expect(report.issues).toContainEqual({ reason: "source_removed", suiteId: 1 });
  expect(report.baselines.unchanged).toBe(1);
  expect((await f.enrich()).report.issues).toContainEqual({ reason: "local_changes", runId: 9 });
  expect(
    (await f.store.repositories.testRuns.findById(project, run.id))?.context?.suiteId
  ).toBeUndefined();
});

it("checkpoints a multi-suite import and resumes after interruption without replaying dictionaries", async () => {
  const f = fixture();
  for (let id = 3; id <= 7; id++) {
    f.suites.push({ id, name: "Version " + id, is_baseline: true });
    f.rows["get_sections/7&suite_id=" + id] = [{ id: id * 10, name: "Screen" }];
    f.rows["get_cases/7&suite_id=" + id] = [{ id: id * 100, section_id: id * 10 }];
    f.seed(id * 100, id, id * 10);
  }
  const { targets, report } = await f.apply();
  expect(report.suites.created).toBe(5);
  expect(targets.nextIndex).toBe(5);
  expect(targets.master).toBe(f.id + "-SU1");
  if (!targets.nextIndex || !targets.master) throw new Error("Missing checkpoint");
  const cursor = {
    index: targets.nextIndex,
    master: targets.master,
    caseIds: targets.caseIds,
    sectionIds: targets.sectionIds
  };
  const saved = structuredClone(f.store.railAssets);
  const resume = extrasReport("apply");
  await expect(
    importCatalogs(f.store, project, f.reader(AbortSignal.abort()), 7, "apply", resume, cursor)
  ).rejects.toMatchObject({ reason: "deadline" });
  expect(f.store.railAssets).toEqual(saved);
  f.suites.reverse();
  delete f.rows.get_result_fields;
  const end = await importCatalogs(f.store, project, f.reader(), 7, "apply", resume, cursor);
  expect(end).toEqual({
    caseIds: [101, 201, 300, 400, 500, 600, 700],
    sectionIds: [10, 11, 22, 30, 40, 50, 60, 70]
  });
  expect(resume).toMatchObject({
    status: "complete",
    suites: { created: 2, unchanged: 0 },
    configurations: { unchanged: 0 }
  });
  expect(
    await f.store.repositories.testInventory.listBaselines(project, f.id + "-SU1")
  ).toHaveLength(6);
});

it("records deleted cases in catalog notices without adding them to the import targets", async () => {
  const f = fixture();
  f.master.push({ id: 102, section_id: 11, is_deleted: true });
  for (const mode of ["preview", "apply"] as const) {
    const { report, targets } = await f.apply(mode);
    expect(report).toMatchObject({
      status: "complete",
      skipped: 1,
      issues: [{ reason: "deleted", caseId: 102 }]
    });
    expect(targets.caseIds).toEqual([101, 201]);
  }
});

it("counts every skipped source record when the per-batch issue list fills up", async () => {
  const f = fixture();
  for (let id = 0; id < 128; id++) f.master.push({ id: 9000 + id, section_id: 11 });
  const { report } = await f.apply();
  expect(report).toMatchObject({ status: "partial", skipped: 128, omitted: 28 });
  expect(report.issues).toHaveLength(100);
});
