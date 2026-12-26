import type {
  CaseCoverageChange,
  MilestoneRepository,
  TestCaseHistoryRepository,
  TestCaseRepository,
  TestPlanRepository,
  TestRunRepository,
  TestHistoryRepositories
} from "@testhistory/domain";
import { page, toPersistentTestCase, toPersistentTestCaseHistory } from "./storeMappers.js";
import type { AppStore } from "./store.js";
import { memoryRunImports } from "./memoryInventory.js";
import { memoryRailFields } from "./railInventory.js";

export function createMemoryCaseRepositories(store: Pick<AppStore, "testCases">) {
  const testCases: TestCaseRepository = {
    async listByProject(projectId, query) {
      return page(
        Array.from(store.testCases.values())
          .filter((testCase) => testCase.projectId === projectId)
          .map(toPersistentTestCase),
        query
      );
    },
    async findById(projectId, id) {
      const testCase = store.testCases.get(id);
      if (testCase === undefined || testCase.projectId !== projectId) {
        return undefined;
      }
      return toPersistentTestCase(testCase);
    },
    async save(testCase) {
      const existing = store.testCases.get(testCase.id);
      if (existing !== undefined && existing.projectId !== testCase.projectId) {
        throw new Error("Test case id already exists in another project.");
      }
      store.testCases.set(testCase.id, {
        ...testCase,
        historyVersions: existing?.historyVersions ?? []
      });
    }
  };

  const testCaseHistory: TestCaseHistoryRepository = {
    async listByTestCase(testCaseId, query) {
      const testCase = store.testCases.get(testCaseId);
      return page(
        (testCase?.historyVersions ?? []).map((history) =>
          toPersistentTestCaseHistory(testCaseId, testCase?.projectId ?? "", history)
        ),
        query
      );
    },
    async saveMany(history) {
      for (const item of history) {
        const testCase = store.testCases.get(item.testCaseId);
        if (testCase === undefined) {
          continue;
        }
        if (
          testCase.historyVersions.some(
            (version) =>
              version.launchId === item.launchId && version.resultUuid === item.resultUuid
          )
        ) {
          continue;
        }
        testCase.historyVersions.push({
          launchId: item.launchId,
          resultUuid: item.resultUuid,
          status: item.status,
          seenAt: item.seenAt,
          ...(item.historyId !== undefined ? { historyId: item.historyId } : {})
        });
      }
    }
  };

  return { testCases, testCaseHistory };
}

export function createMemoryCaseAuthoring(
  store: Pick<
    AppStore,
    "testCases" | "railFields" | "caseRevisions" | "caseFolderSets" | "caseLibrary"
  >
): TestHistoryRepositories["caseAuthoring"] {
  return {
    ...memoryRailFields(store.railFields),
    async listFolderSets(projectId) {
      return [...store.caseFolderSets.values()].filter((item) => item.projectId === projectId);
    },
    async saveFolderSet(projectId, sourceId, paths) {
      store.caseFolderSets.set(JSON.stringify([projectId, sourceId]), {
        projectId,
        sourceId,
        paths
      });
    },
    async listLibrary(projectId) {
      return structuredClone(
        [...store.caseLibrary.values()]
          .filter((item) => item.projectId === projectId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      );
    },
    async saveLibrary(item, expectedUpdatedAt) {
      const current = store.caseLibrary.get(item.id);
      if (
        (current && current.projectId !== item.projectId) ||
        (expectedUpdatedAt !== undefined && (current?.updatedAt ?? null) !== expectedUpdatedAt)
      )
        throw new Error("Library version conflict");
      store.caseLibrary.set(item.id, structuredClone(item));
    },
    async hasRevisions(projectId, caseId) {
      for (const item of store.caseRevisions.values()) {
        if (item.projectId === projectId && item.testCaseId === caseId) return true;
      }
      return false;
    },
    async listCoverageChanges(projectId, since, fields = []) {
      const latest = new Map<string, CaseCoverageChange>();
      for (const {
        projectId: scope,
        testCaseId,
        createdAt,
        snapshot
      } of store.caseRevisions.values()) {
        if (scope !== projectId) continue;
        const record = store.testCases.get(testCaseId);
        if (!record?.manual || record.projectId !== projectId) continue;
        const date = createdAt < since ? since : createdAt.slice(0, 10);
        latest.set(date + testCaseId, {
          testCaseId,
          date,
          ...(fields.length
            ? {
                metadata: Object.fromEntries(
                  fields
                    .filter((key) => Object.hasOwn(snapshot, key))
                    .map((key) => [key, snapshot[key]])
                )
              }
            : {}),
          current:
            snapshot.workflowStatus !== "archived" && snapshot.workflowStatus !== "deprecated",
          linked: Array.isArray(snapshot.automationIds)
            ? snapshot.automationIds.length > 0
            : Boolean(snapshot.automationId)
        });
      }
      return [...latest.values()].sort((a, b) => a.date.localeCompare(b.date));
    },
    async listRevisions(projectId, caseId) {
      return [...store.caseRevisions.values()]
        .filter((item) => item.projectId === projectId && item.testCaseId === caseId)
        .reverse()
        .map(({ snapshot: _snapshot, ...meta }) => meta);
    },
    async getRevision(projectId, caseId, id) {
      const item = store.caseRevisions.get(id);
      return item?.projectId === projectId && item.testCaseId === caseId ? item : undefined;
    },
    async appendRevisions(items) {
      for (const item of items) store.caseRevisions.set(item.id, item);
    }
  };
}

export function createMemoryPlanningRepositories(
  store: Pick<AppStore, "testPlans" | "testRuns" | "manualResults" | "milestones">
) {
  const testPlans: TestPlanRepository = {
    async listByProject(projectId, query) {
      return page(
        Array.from(store.testPlans.values())
          .filter((plan) => plan.projectId === projectId)
          .filter((plan) => query?.status === undefined || plan.status === query.status),
        query
      );
    },
    async findById(projectId, id) {
      const plan = store.testPlans.get(id);
      return plan?.projectId === projectId ? plan : undefined;
    },
    async save(plan, expectedVersion) {
      const current = store.testPlans.get(plan.id);
      if (expectedVersion !== undefined && (current?.version ?? null) !== expectedVersion)
        throw new Error("Plan version conflict");
      store.testPlans.set(plan.id, plan);
    }
  };

  const testRuns: TestRunRepository = {
    ...memoryRunImports(store),
    async listByProject(projectId, milestoneId) {
      return Array.from(store.testRuns.values())
        .filter((run) => run.projectId === projectId)
        .filter((run) => milestoneId === undefined || run.milestoneId === milestoneId)
        .sort(newestFirst);
    },
    async findById(projectId, id) {
      const run = store.testRuns.get(id);
      return run?.projectId === projectId ? run : undefined;
    },
    async create(run) {
      store.testRuns.set(run.id, run);
    },
    async update(run) {
      store.testRuns.set(run.id, run);
    }
  };

  const milestones: MilestoneRepository = {
    async listByProject(projectId) {
      return Array.from(store.milestones.values())
        .filter((milestone) => milestone.projectId === projectId)
        .sort(newestFirst);
    },
    async findById(projectId, id) {
      const milestone = store.milestones.get(id);
      return milestone?.projectId === projectId ? milestone : undefined;
    },
    async save(milestone) {
      const current = store.milestones.get(milestone.id);
      if (
        current &&
        (current.projectId !== milestone.projectId ||
          current.testRail?.sourceProjectId !== milestone.testRail?.sourceProjectId ||
          current.testRail?.milestoneId !== milestone.testRail?.milestoneId)
      )
        throw new Error("Milestone identity conflict");
      store.milestones.set(milestone.id, milestone);
    }
  };

  return { testPlans, testRuns, milestones };
}

function newestFirst(a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) {
  return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
}
