import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { TestRailRunImportReport as Report } from "@testhistory/contracts";
import {
  createSecurityAuditEvent,
  type TestPlan,
  type TestRun,
  type ManualResult,
  type TestHistoryRepositories
} from "@testhistory/domain";
import { historyKey } from "../memoryInventory.js";
import { withRunLock } from "../routes/testPlanningAccess.js";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore } from "../store.js";
import { RailError } from "./client.js";

type Snapshot = { run: TestRun; results: ManualResult[]; catalogNames: ReadonlySet<string> };
export type RunGroup = { plan?: TestPlan; runs: Snapshot[]; labels: ReadonlyMap<number, string> };
type Counts = Pick<Report, "plans" | "runs" | "results">;
type Conflict = { reason: "local_changes" | "source_removed"; runId?: number };
type Write = { data: Snapshot; create: boolean };

// Only these fields can be changed through the local run editor. Imported
// history items are immutable, and a new local attempt always lacks testRail.
export function runDigest(run: TestRun) {
  const values = run.cases.map((item) => [item.id, item.result, item.comment]);
  return createHash("sha256")
    .update(JSON.stringify([run.status, run.milestoneId, values]))
    .digest("hex");
}

function comparePlan(
  plan: TestPlan,
  current: TestPlan | undefined,
  counts: Counts
): Conflict | undefined {
  const source = plan.testRail!;
  if (!current) {
    counts.plans.created++;
    return;
  }
  if (
    !current.testRail ||
    current.testRail.planId !== source.planId ||
    current.testRail.sourceProjectId !== source.sourceProjectId ||
    current.testRail.importedVersion !== current.version
  )
    return { reason: "local_changes" };
  const runs = new Set(source.runIds);
  if (current.testRail.runIds?.some((id) => !runs.has(id))) return { reason: "source_removed" };
  plan.version = source.importedVersion = current.version;
  plan.createdAt = current.createdAt;
  plan.createdBy = current.createdBy;
  plan.updatedAt = current.updatedAt;
  if (isDeepStrictEqual(plan, current)) {
    counts.plans.unchanged++;
  } else {
    plan.version = source.importedVersion = current.version + 1;
    plan.updatedAt = new Date(
      Math.max(Date.now(), Date.parse(current.updatedAt) + 1)
    ).toISOString();
    counts.plans.updated++;
  }
}

type Status = { statusId?: number; status?: string };
function preserveLabel(
  item: Status | undefined,
  previous: Status | undefined,
  labels: ReadonlyMap<number, string>
) {
  if (
    item?.statusId &&
    !labels.has(item.statusId) &&
    previous?.statusId === item.statusId &&
    previous.status
  )
    item.status = previous.status;
}

async function compareRun(
  repos: TestHistoryRepositories,
  data: Snapshot,
  apply: boolean,
  counts: Counts,
  writes: Write[],
  labels: RunGroup["labels"]
): Promise<Conflict | undefined> {
  const { run, results } = data;
  const source = run.context!.testRail!;
  const { runId } = source;
  source.digest = runDigest(run);
  const current = await repos.testRuns.findById(run.projectId, run.id, apply);
  if (!current) {
    counts.runs.created++;
    counts.results.created += results.length;
    writes.push({ data, create: true });
    return;
  }
  const last = current.context?.testRail;
  if (current.milestoneId && !run.milestoneId && last?.digest === runDigest(current))
    return { reason: "source_removed", runId };
  if (
    !last ||
    last.sourceProjectId !== source.sourceProjectId ||
    last.runId !== runId ||
    current.testPlanId !== run.testPlanId ||
    last.digest !== runDigest(current)
  )
    return { reason: "local_changes", runId };
  const tests = new Map(source.tests.map((t) => [t.testId, t]));
  for (const previous of last.tests) {
    const item = tests.get(previous.testId);
    if (item?.caseId !== previous.caseId) return { reason: "source_removed", runId };
    preserveLabel(item, previous, labels);
  }
  // The catalog stage resolves these source IDs to native inventory records.
  // Replaying the same run must not erase the links or rewrite its history.
  if (last.suiteId === source.suiteId) {
    if (current.context?.suiteId) run.context!.suiteId = current.context.suiteId;
    if (current.context?.baselineId) run.context!.baselineId = current.context.baselineId;
  }
  if (current.context?.configurations && isDeepStrictEqual(last.configIds, source.configIds))
    run.context!.configurations = current.context.configurations;
  // Automation links and fallback names belong to the historical snapshot,
  // even when a case was subsequently renamed or linked in the local catalog.
  const snapshot = new Map(current.cases.map((item) => [item.id, item]));
  for (const item of run.cases) {
    const previous = snapshot.get(item.id);
    if (!previous) continue;
    if (data.catalogNames.has(item.id)) item.name = previous.name;
    if (previous.automationId) item.automationId = previous.automationId;
    else delete item.automationId;
    if (previous.automationIds) item.automationIds = previous.automationIds;
    else delete item.automationIds;
  }
  const history = await repos.testRuns.listHistory(run.projectId, run.id);
  if (history.some((item) => !item.testRail || item.files?.length))
    return { reason: "local_changes", runId };
  const stored = new Map(history.map((item) => [item.id, item]));
  if (stored.size !== history.length) return { reason: "local_changes", runId };
  let changed = !isDeepStrictEqual(run, current);
  for (const item of results) {
    const previous = stored.get(item.id);
    preserveLabel(item.testRail, previous?.testRail, labels);
    if (
      previous &&
      (previous.caseId !== item.caseId || previous.testRail?.testId !== item.testRail?.testId)
    )
      return { reason: "source_removed", runId };
    if (previous && isDeepStrictEqual(item, previous)) counts.results.unchanged++;
    else {
      counts.results[previous ? "updated" : "created"]++;
      changed = true;
    }
    stored.delete(item.id);
  }
  // An incomplete API response must never truncate previously imported history.
  if (stored.size) return { reason: "source_removed", runId };
  if (changed) {
    counts.runs.updated++;
    writes.push({ data, create: false });
  } else counts.runs.unchanged++;
}

function undoWrites(store: AppStore, plan: TestPlan | undefined, writes: Write[]) {
  const restore: (() => void)[] = [];
  function capture<T>(map: Map<string, T>, key: string) {
    const previous = map.get(key);
    restore.push(() => {
      if (previous === undefined) map.delete(key);
      else map.set(key, previous);
    });
  }
  if (plan) capture(store.testPlans, plan.id);
  for (const {
    data: { run }
  } of writes) {
    capture(store.testRuns, run.id);
    for (const item of run.cases)
      capture(store.manualResults, historyKey(run.projectId, run.id, item.id));
  }
  return () => {
    for (const revert of restore) revert();
  };
}

export async function saveRailGroup(
  store: AppStore,
  group: RunGroup,
  mode: Report["mode"],
  actorId: string,
  signal: AbortSignal
): Promise<Counts | Conflict> {
  const apply = mode === "apply";
  const { plan } = group;
  const resource = plan ?? group.runs[0]!.run;
  const projectId = resource.projectId;
  const execute = () =>
    withRunLock(store, async () => {
      if (signal.aborted) throw new RailError("deadline");
      const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
      const tally: Counts = { plans: counts(), runs: counts(), results: counts() };
      const writes: Write[] = [];
      const result = await store.transaction(async (repos) => {
        const current = plan
          ? await repos.testPlans.findById(projectId, plan.id, apply)
          : undefined;
        const conflict = plan && comparePlan(plan, current, tally);
        if (conflict) return conflict;
        const milestones = new Map<number, string>();
        const sourceId = resource.id.slice(0, resource.id.lastIndexOf("-"));
        for (const data of group.runs) {
          const source = data.run.context!.testRail!;
          const id = source.milestoneId ?? plan?.testRail?.milestoneId;
          if (id) {
            if (!milestones.has(id)) {
              const local = await repos.milestones.findById(projectId, sourceId + "-M" + id);
              milestones.set(
                id,
                local?.testRail?.sourceProjectId === source.sourceProjectId &&
                  local.testRail.milestoneId === id
                  ? local.id
                  : ""
              );
            }
            const local = milestones.get(id);
            if (local) data.run.milestoneId = local;
          }
          const blocked = await compareRun(repos, data, apply, tally, writes, group.labels);
          if (blocked) return blocked;
        }
        const savePlan = plan && !tally.plans.unchanged ? plan : undefined;
        if (!apply || (!savePlan && !writes.length)) return;
        if (signal.aborted) throw new RailError("deadline");
        const type = plan ? "test-plan" : "test-run";
        const created = plan ? tally.plans.created : tally.runs.created;
        const event = createSecurityAuditEvent({
          projectId,
          type: `${type}.${created ? "created" : "updated"}`,
          outcome: "allowed",
          occurredAt: new Date().toISOString(),
          actor: { type: "actor", actorId },
          resource: { type, id: resource.id, name: resource.name },
          metadata: {
            source: "testrail",
            runs: writes.length,
            results: tally.results.created + tally.results.updated
          }
        });
        const undo = store.driver !== "postgres" ? undoWrites(store, savePlan, writes) : undefined;
        try {
          if (savePlan) await repos.testPlans.save(savePlan, current?.version ?? null);
          for (const { data, create } of writes)
            await repos.testRuns.saveImported(data.run, data.results, create);
          await repos.securityAudit.append({
            ...event,
            createdAt: event.occurredAt,
            updatedAt: event.occurredAt,
            version: 1
          });
          store.flushPersistence?.();
        } catch (error) {
          if (undo) {
            undo();
            const index = store.securityAuditEvents.findIndex((item) => item.id === event.id);
            if (index >= 0) store.securityAuditEvents.splice(index, 1);
          }
          throw error;
        }
        return { event, savePlan };
      });
      if (result && "reason" in result) return result;
      if (result && store.driver === "postgres") {
        if (result.savePlan) store.testPlans.set(result.savePlan.id, result.savePlan);
        store.securityAuditEvents.push(result.event);
      }
      return tally;
    });
  return plan ? serializeWrites(store.testPlans, [plan.id], execute) : execute();
}
