import type {
  ManualResult,
  TestHistoryRepositories,
  TestPlan,
  TestRun,
  TestRunRepository
} from "@testhistory/domain";
import type { AppStore, TestCaseRecord } from "../store.js";
import type { RunGroup } from "./saveRuns.js";

type Target = Awaited<ReturnType<TestRunRepository["listRailTargets"]>>[number];
type ProjectedRun = { run: TestRun; history: Map<number, ManualResult[]> };

// Both repository implementations order by the complete run key (R10 before R2),
// then by position within the run. Replace a changed run wholesale. A test added
// near the start of one run must shift subsequent page boundaries exactly once.
async function* mergedTargets(
  base: TestRunRepository,
  runs: Map<string, ProjectedRun>,
  projectId: string,
  sourceId: string
): AsyncGenerator<Target> {
  const planned = [...runs.values()]
    .map(({ run }) => run)
    .filter(
      (run) =>
        run.projectId === projectId && run.id === sourceId + "-R" + run.context?.testRail?.runId
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let index = 0;
  function* emit(run: TestRun) {
    const { runId, tests } = run.context!.testRail!;
    for (const { testId, caseId } of tests) yield { runId, testId, caseId };
  }
  const pageSize = 512;
  for (let offset = 0; ; offset += pageSize) {
    const page = await base.listRailTargets(projectId, sourceId, offset, pageSize);
    for (const target of page) {
      const id = sourceId + "-R" + target.runId;
      while (index < planned.length && planned[index]!.id < id) yield* emit(planned[index++]!);
      if (planned[index]?.id !== id) yield target;
    }
    if (page.length < pageSize) break;
  }
  while (index < planned.length) yield* emit(planned[index++]!);
}

type Window = {
  base: TestRunRepository;
  projectId: string;
  sourceId: string;
  offset: number;
  rows: Target[];
  stream: AsyncGenerator<Target>;
};

// Preview mode always runs the ordinary comparisons. These overlays supply
// their reads, including transactional reads, without making persistence calls
// for the projected data or cloning unrelated projects and file contents.
export class ProjectPreview {
  readonly cases = new Map<string, TestCaseRecord>();
  private readonly plans = new Map<string, TestPlan>();
  private readonly runs = new Map<string, ProjectedRun>();
  private window: Window | undefined;
  constructor(private readonly account: (value: unknown) => void) {}

  readonly accept = (group: RunGroup) => {
    // A group is the same atomic unit as saveRailGroup. Check all retained
    // values before making even its first plan or run visible.
    if (group.plan) this.account(group.plan);
    for (const { run, results } of group.runs) {
      this.account(run);
      this.account(results);
    }
    if (group.plan) this.plans.set(group.plan.id, group.plan);
    for (const { run, results } of group.runs) {
      const history = new Map<number, ManualResult[]>();
      for (const row of results) {
        const id = row.testRail!.testId;
        const entries = history.get(id) ?? [];
        entries.push(row);
        history.set(id, entries);
      }
      this.runs.set(run.id, { run, history });
    }
    this.window = undefined;
  };

  private async targets(
    base: TestRunRepository,
    projectId: string,
    sourceId: string,
    offset: number,
    limit: number
  ) {
    if (!this.runs.size) return base.listRailTargets(projectId, sourceId, offset, limit);
    // The detail importer reads one item ahead and can stop early at its
    // attachment byte limit. Reuse this overlap, never cache the whole source.
    let cursor = this.window;
    if (
      !cursor ||
      cursor.base !== base ||
      cursor.projectId !== projectId ||
      cursor.sourceId !== sourceId ||
      offset < cursor.offset
    ) {
      cursor = {
        base,
        projectId,
        sourceId,
        offset: 0,
        rows: [],
        stream: mergedTargets(base, this.runs, projectId, sourceId)
      };
      this.window = cursor;
    }
    const drop = Math.min(offset - cursor.offset, cursor.rows.length);
    cursor.rows.splice(0, drop);
    cursor.offset += drop;
    while (cursor.rows.length < limit) {
      const next = await cursor.stream.next();
      if (next.done) break;
      if (cursor.offset < offset) cursor.offset++;
      else cursor.rows.push(next.value);
    }
    return cursor.rows.slice(0, limit);
  }

  private async links(base: TestRunRepository, projectId: string, sourceId: string) {
    const stored = await base.listRailMilestones(projectId, sourceId);
    if (!this.runs.size) return stored;
    const plans = new Map(stored.plans.map((link) => [link.planId, link]));
    const runs = new Map(stored.runs.map((link) => [link.runId, link]));
    for (const plan of this.plans.values()) {
      const ref = plan.testRail;
      if (!ref || plan.projectId !== projectId || plan.id !== sourceId + "-P" + ref.planId)
        continue;
      if (ref.milestoneId)
        plans.set(ref.planId, { planId: ref.planId, milestoneId: ref.milestoneId });
      else plans.delete(ref.planId);
    }
    for (const { run } of this.runs.values()) {
      const ref = run.context?.testRail;
      if (!ref || run.projectId !== projectId || run.id !== sourceId + "-R" + ref.runId) continue;
      const milestoneId =
        ref.milestoneId ?? (ref.planId ? plans.get(ref.planId)?.milestoneId : undefined);
      if (milestoneId)
        runs.set(ref.runId, {
          runId: ref.runId,
          milestoneId,
          ...(run.milestoneId ? { currentId: run.milestoneId } : {})
        });
      else runs.delete(ref.runId);
    }
    return { plans: [...plans.values()], runs: [...runs.values()] };
  }

  private overlay(repos: TestHistoryRepositories): TestHistoryRepositories {
    const { testPlans, testRuns } = repos;
    return {
      ...repos,
      testPlans: {
        ...testPlans,
        findById: async (projectId, id, lock) => {
          const plan = this.plans.get(id);
          return plan?.projectId === projectId ? plan : testPlans.findById(projectId, id, lock);
        }
      },
      testRuns: {
        ...testRuns,
        findById: async (projectId, id, lock) => {
          const run = this.runs.get(id)?.run;
          return run?.projectId === projectId ? run : testRuns.findById(projectId, id, lock);
        },
        listHistory: async (projectId, id, tests) => {
          const item = this.runs.get(id);
          if (item?.run.projectId !== projectId) return testRuns.listHistory(projectId, id, tests);
          // Keep the original comments and actual step text: old servers can
          // identify attachments only through relative links in that text.
          const selected = tests ? [...new Set(tests)] : [...item.history.keys()];
          return selected
            .flatMap((testId) => item.history.get(testId) ?? [])
            .sort(
              (a, b) =>
                (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
                a.testRail!.resultId - b.testRail!.resultId
            );
        },
        listRailMilestones: (projectId, sourceId) => this.links(testRuns, projectId, sourceId),
        listRailTargets: (projectId, sourceId, offset, limit) =>
          this.targets(testRuns, projectId, sourceId, offset, limit)
      }
    };
  }

  view(store: AppStore): AppStore {
    // All four importers resolve individual case IDs; never enumerate or
    // modify the destination's case catalog to construct this read view.
    const testCases = new Map<string, TestCaseRecord>();
    testCases.get = (id) => this.cases.get(id) ?? store.testCases.get(id);
    testCases.has = (id) => this.cases.has(id) || store.testCases.has(id);
    return {
      ...store,
      testCases,
      unconfirmedCaseProjects: new Map(),
      repositories: this.overlay(store.repositories),
      transaction: (work) => store.transaction((repos) => work(this.overlay(repos)))
    };
  }
}
