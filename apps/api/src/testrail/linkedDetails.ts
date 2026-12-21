import type { ManualResult, TestInventoryRepository, TestPlan, TestRun } from "@testhistory/domain";
import type { AppStore } from "../store.js";

// Names and file links are projections. Do not copy them into the immutable
// source snapshot compared by the run importer, or expose directory emails.
function source(id: string) {
  return id.slice(0, id.lastIndexOf("-"));
}
async function names(repo: TestInventoryRepository, projectId: string) {
  const users = new Map((await repo.listRailUsers(projectId)).map((u) => [u.id, u.name]));
  return (prefix: string, id: number | string | undefined) => {
    const value = typeof id === "string" ? /^TestRail #(\d+)$/.exec(id)?.[1] : id;
    return value ? users.get(prefix + "-U" + value) : undefined;
  };
}

export async function linkedPlans(store: AppStore, projectId: string, plans: TestPlan[]) {
  if (!plans.some((p) => p.testRail)) return plans;
  const [name, milestones] = await Promise.all([
    names(store.repositories.testInventory, projectId),
    store.repositories.milestones.listByProject(projectId)
  ]);
  const known = new Set(milestones.filter((m) => m.testRail).map((m) => m.id));
  return plans.map((plan) => {
    if (!plan.testRail) return plan;
    const prefix = source(plan.id);
    const createdByName = name(prefix, plan.createdBy);
    const localMilestoneId = prefix + "-M" + plan.testRail.milestoneId;
    return {
      ...plan,
      testRail: {
        ...plan.testRail,
        ...(createdByName ? { createdByName } : {}),
        ...(known.has(localMilestoneId) ? { localMilestoneId } : {})
      }
    };
  });
}
export async function linkedRuns(
  repo: TestInventoryRepository,
  projectId: string,
  runs: TestRun[]
) {
  if (!runs.some((r) => r.context?.testRail)) return runs;
  const name = await names(repo, projectId);
  return runs.map((run) => {
    const ref = run.context?.testRail;
    if (!ref) return run;
    const prefix = source(run.id);
    const createdByName = name(prefix, ref.createdBy);
    const tests = ref.tests.map((test) => {
      const assignedToName = name(prefix, test.assignedTo);
      return assignedToName ? { ...test, assignedToName } : test;
    });
    return {
      ...run,
      context: {
        ...run.context,
        testRail: { ...ref, tests, ...(createdByName ? { createdByName } : {}) }
      }
    };
  });
}
export async function linkedResults(
  repo: TestInventoryRepository,
  projectId: string,
  runId: string,
  items: ManualResult[]
) {
  const ids = items.flatMap((item) => (item.testRail ? [item.testRail.resultId] : []));
  if (!ids.length) return items;
  const [name, files] = await Promise.all([
    names(repo, projectId),
    repo.listRailFiles(projectId, runId, ids)
  ]);
  const prefix = source(runId);
  const links = new Map<number, typeof files>();
  for (const file of files) {
    const group = links.get(file.resultId) ?? [];
    group.push(file);
    links.set(file.resultId, group);
  }
  return items.map((item) => {
    const ref = item.testRail;
    if (!ref) return item;
    const createdByName = name(prefix, item.actorId);
    const assignedToName = name(prefix, ref.assignedTo);
    const attached = (links.get(ref.resultId) ?? [])
      .filter((file) => file.testId === ref.testId)
      .map(({ id, name, size, attachmentId }) => ({ id, name, size, attachmentId }));
    return {
      ...item,
      testRail: {
        ...ref,
        ...(createdByName ? { createdByName } : {}),
        ...(assignedToName ? { assignedToName } : {})
      },
      ...(attached.length ? { files: [...(item.files ?? []), ...attached] } : {})
    };
  });
}
