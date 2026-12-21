import { isDeepStrictEqual } from "node:util";
import type { TestRailAsset, TestRailExtrasReport } from "@testhistory/contracts";
import {
  selectConfigurations,
  type ConfigurationGroup,
  type RunContext,
  type TestRun
} from "@testhistory/domain";
import { withRunLock } from "../routes/testPlanningAccess.js";
import type { AppStore } from "../store.js";
import { Catalog } from "./catalogAssets.js";
import { configurations, readSuites, resultFields } from "./catalogDictionaries.js";
import { numeric, RailError, type TestRailReader } from "./client.js";
import { checkSource } from "./importBatch.js";
import { checkedText, railFieldValue, type SourceField } from "./railFields.js";

type Source = NonNullable<RunContext["testRail"]>;
type References = {
  groups: ConfigurationGroup[];
  fields: Map<string, SourceField>;
  suites: Map<number, Pick<RunContext, "suiteId" | "baselineId">>;
};

async function references(ctx: Catalog, runIds: number[]): Promise<References> {
  const { store, projectId, sourceId } = ctx;
  const refs: References = { groups: [], fields: new Map(), suites: new Map() };
  if (!runIds.length) return refs;
  if (ctx.mode === "preview") {
    // The projected catalog isn't persisted. Re-read only the small catalogs
    // called for by these runs, never enumerate project cases or attachments.
    try {
      refs.groups = [...(await configurations(ctx)).values()];
    } catch (error) {
      ctx.problem(error);
    }
    try {
      refs.fields = await resultFields(ctx);
    } catch (error) {
      ctx.problem(error);
    }
    try {
      const suites = await readSuites(ctx);
      const master = suites.find((s) => s.master);
      for (const row of suites)
        refs.suites.set(row.id, {
          suiteId: sourceId + "-SU" + (row.baseline && master ? master.id : row.id),
          ...(row.baseline ? { baselineId: sourceId + "-B" + row.id } : {})
        });
    } catch (error) {
      ctx.problem(error);
    }
  } else {
    refs.groups = (await store.repositories.testInventory.listGroups(projectId)).filter((g) =>
      g.id.startsWith(sourceId + "-G")
    );
    const repo = store.repositories.railMigration;
    const fields = await repo.listAssets(projectId, { sourceId, kind: "resultField" }, 0, 10000);
    for (const entry of fields) {
      const field = entry.data as SourceField;
      refs.fields.set(field.systemName, field);
    }
  }
  return refs;
}

async function link(ctx: Catalog, refs: References, run: TestRun, source: Source) {
  const { store, projectId, sourceId } = ctx;
  const original = run.context!;
  const context = { ...original };
  if (source.suiteId) {
    // At most ten runs per batch. Fetch only the suites these runs refer to,
    // even for projects with many thousands of baselines.
    if (ctx.mode === "apply" && !refs.suites.has(source.suiteId)) {
      const entries = await store.repositories.railMigration.findAssets(projectId, [
        sourceId + "-suite-" + source.suiteId,
        sourceId + "-baseline-" + source.suiteId
      ]);
      for (const item of entries) {
        if (item.data.suiteId !== source.suiteId || !item.ownerId)
          throw new RailError("project_mismatch");
        if (item.kind === "suite" && !item.data.baseline)
          refs.suites.set(source.suiteId, { suiteId: item.ownerId });
        if (item.kind === "baseline" && typeof item.data.parentSuiteId === "string")
          refs.suites.set(source.suiteId, {
            suiteId: item.data.parentSuiteId,
            baselineId: item.ownerId
          });
      }
    }
    const suite = refs.suites.get(source.suiteId);
    if (!suite)
      ctx.problem(new RailError("missing_suite"), { suiteId: source.suiteId, runId: source.runId });
    else if (
      (original.suiteId && original.suiteId !== suite.suiteId) ||
      (original.baselineId && original.baselineId !== suite.baselineId)
    )
      throw new RailError("local_changes");
    else Object.assign(context, suite);
  }
  if (source.configIds?.length) {
    const ids = source.configIds.map((id) => sourceId + "-V" + id);
    const configurations = selectConfigurations(refs.groups, ids);
    if (!configurations)
      ctx.problem(new RailError("missing_configuration"), { runId: source.runId });
    else if (
      original.configurations &&
      !isDeepStrictEqual(
        original.configurations.map((v) => v.id),
        ids
      )
    )
      throw new RailError("local_changes");
    else context.configurations = configurations;
  }
  const changed = !isDeepStrictEqual(original, context);
  if (changed && ctx.mode === "apply") {
    const conflict = await withRunLock(store, () =>
      store.transaction(async ({ testRuns, railMigration }) => {
        const current = await testRuns.findById(projectId, run.id, true);
        if (!current || !isDeepStrictEqual(original, current.context))
          return new RailError("local_changes");
        if (ctx.reader.signal.aborted) return new RailError("deadline");
        try {
          await railMigration.linkRun(projectId, run.id, context);
          store.flushPersistence?.();
        } catch (error) {
          if (store.driver !== "postgres") store.testRuns.set(run.id, current);
          throw error;
        }
      })
    );
    if (conflict) throw conflict;
  }
  ctx.report.processed++;
  const known = original.suiteId || original.configurations || original.baselineId;
  ctx.report.runMetadata[!changed ? "unchanged" : known ? "updated" : "created"]++;
}

function fieldValue(ctx: Catalog, field: SourceField, value: unknown) {
  // Native step histories already store step_results. For other types keep the
  // typed source value, including false, zero and original option IDs.
  if (value == null || field.typeId === 11) return;
  if (typeof value === "string") checkedText(ctx.reader, value, 50000, "invalid_field_value");
  if (field.typeId === 1 || field.typeId === 3 || field.typeId === 4 || field.typeId === 8) {
    if (typeof value !== "string") throw new RailError("invalid_field_value");
    return { fieldId: field.fieldId, systemName: field.systemName, value };
  }
  const display = railFieldValue(ctx.reader, field, value);
  return {
    fieldId: field.fieldId,
    systemName: field.systemName,
    value,
    ...(display === undefined ? {} : { display })
  };
}

async function values(ctx: Catalog, refs: References, run: TestRun, source: Source) {
  if (!refs.fields.size) return;
  const history = await ctx.store.repositories.testRuns.listHistory(ctx.projectId, run.id);
  const local = new Map(
    history.filter((entry) => entry.testRail).map((entry) => [entry.testRail!.resultId, entry])
  );
  if (!local.size) return;
  const tests = new Map(source.tests.map((t) => [t.testId, t.caseId]));
  const pending: TestRailAsset[] = [];
  const seen = new Set<number>();
  let bytes = 0;
  const { runId } = source;
  for await (const row of ctx.reader.list("get_results_for_run/" + runId, "results")) {
    ctx.active();
    try {
      checkSource(row, ctx.sourceProjectId);
      const resultId = numeric(row.id);
      const event = local.get(resultId);
      if (!event) continue;
      const testId = numeric(row.test_id);
      const caseId = tests.get(testId);
      if (
        (row.run_id != null && row.run_id !== runId) ||
        !caseId ||
        (row.case_id != null && row.case_id !== caseId) ||
        event.testRail?.testId !== testId ||
        event.id !== run.id + "-A" + resultId ||
        event.caseId !== ctx.sourceId + "-C" + caseId
      )
        throw new RailError("project_mismatch");
      if (seen.has(resultId)) throw new RailError("duplicate");
      seen.add(resultId);
      const values = [];
      for (const key of Object.keys(row).sort()) {
        const field = refs.fields.get(key);
        if (!field) continue;
        const entry = fieldValue(ctx, field, row[key]);
        if (entry) values.push(entry);
      }
      if (!values.length) continue;
      const asset = ctx.asset(
        "resultValues",
        resultId,
        { runId, testId, caseId, resultId, values },
        event.id
      );
      bytes += Buffer.byteLength(JSON.stringify(asset));
      pending.push(asset);
      if (pending.length >= 250 || bytes >= 4 * 1024 * 1024) {
        await ctx.save(ctx.report.resultValues, pending);
        pending.length = 0;
        bytes = 0;
      }
    } catch (error) {
      ctx.problem(error, {
        runId,
        ...(Number.isSafeInteger(row.id) ? { resultId: Number(row.id) } : {})
      });
    }
  }
  await ctx.save(ctx.report.resultValues, pending);
}

// listRailTargets is ordered by complete run ID, then test position. Finish
// each run once even when the last run spans more tests than the read window.
export async function importRunCatalogs(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  sourceProjectId: number,
  mode: "preview" | "apply",
  report: TestRailExtrasReport,
  offset: number
): Promise<{ nextOffset?: number; runIds: number[]; planIds: number[] }> {
  const ctx = new Catalog(store, projectId, reader, sourceProjectId, mode, report);
  const { testRuns, testPlans } = store.repositories;
  const page = await testRuns.listRailTargets(projectId, ctx.sourceId, offset, 512);
  const candidates = [...new Set(page.map((item) => item.runId))].slice(0, 10);
  const refs = await references(ctx, candidates);
  const plans = new Set<number>();
  const runIds: number[] = [];
  let next = offset;
  for (const runId of candidates) {
    ctx.active();
    const id = ctx.sourceId + "-R" + runId;
    const run = await testRuns.findById(projectId, id);
    const source = run?.context?.testRail;
    if (
      !run ||
      run.id !== id ||
      run.projectId !== projectId ||
      source?.sourceProjectId !== sourceProjectId ||
      source.runId !== runId ||
      !source.tests.length
    )
      throw new RailError("project_mismatch");
    next += source.tests.length;
    runIds.push(runId);
    if (source.planId && run.testPlanId === ctx.sourceId + "-P" + source.planId) {
      const plan = await testPlans.findById(projectId, run.testPlanId);
      if (
        plan?.testRail?.sourceProjectId === sourceProjectId &&
        plan.testRail.planId === source.planId &&
        plan.testRail.runIds?.[0] === runId
      )
        plans.add(source.planId);
    }
    try {
      await link(ctx, refs, run, source);
    } catch (error) {
      ctx.problem(error, { runId });
    }
    try {
      await values(ctx, refs, run, source);
    } catch (error) {
      ctx.problem(error, { runId });
    }
  }
  const more =
    next - offset < page.length ||
    (page.length === 512 &&
      (await testRuns.listRailTargets(projectId, ctx.sourceId, next, 1)).length);
  return { runIds, planIds: [...plans], ...(more ? { nextOffset: next } : {}) };
}
