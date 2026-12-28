import {
  canDispatchIntegrationDelivery,
  type AutomationJobRepository,
  type CleanupRuleRepository,
  type DashboardPreferencesRepository,
  type IntegrationDeliveryRepository,
  type ProjectRepository,
  type TestHistoryRepositories
} from "@testhistory/domain";
import { cleanupRuleMatchesScope, page, toPersistentProject } from "./storeMappers.js";
import type { AppStore } from "./store.js";
import { createMemoryInventory } from "./memoryInventory.js";
import { createMemoryRailMigration } from "./memoryRailMigration.js";
import { createMemoryAuditRepositories } from "./memoryAuditRepositories.js";
import { createMemoryLaunchRepositories } from "./memoryLaunchRepositories.js";
import {
  createMemoryCaseAuthoring,
  createMemoryCaseRepositories,
  createMemoryPlanningRepositories
} from "./memoryTestManagementRepositories.js";

export function createMemoryDashboardPreferences(
  records: AppStore["dashboardPreferences"],
  flush?: () => void
): DashboardPreferencesRepository {
  return {
    async find(projectId, userId) {
      return structuredClone(records.get(JSON.stringify([projectId, userId])));
    },
    async compareAndSet(projectId, userId, { revision, settings, widgets }) {
      // No awaits between checking the revision and committing the snapshot.
      const key = JSON.stringify([projectId, userId]);
      const previous = records.get(key);
      if ((previous?.revision ?? 0) !== revision) return undefined;
      const saved = { projectId, userId, revision: revision + 1, settings, widgets };
      records.set(key, structuredClone(saved));
      try {
        flush?.();
      } catch (error) {
        if (previous) records.set(key, previous);
        else records.delete(key);
        throw error;
      }
      return saved;
    }
  };
}

export function createInMemoryRepositories(
  store: Omit<AppStore, "repositories" | "health" | "transaction">
): TestHistoryRepositories {
  const projects: ProjectRepository = {
    async list(query) {
      return page(Array.from(store.projects.values()).map(toPersistentProject), query);
    },
    async findById(id) {
      const project = store.projects.get(id);
      return project === undefined ? undefined : toPersistentProject(project);
    },
    async findByKey(key) {
      const project = Array.from(store.projects.values()).find((item) => item.key === key);
      return project === undefined ? undefined : toPersistentProject(project);
    },
    async save(project, options) {
      if (options?.insertOnly && store.projects.has(project.id)) return;
      store.projects.set(project.id, {
        id: project.id,
        key: project.key,
        name: project.name,
        createdAt: project.createdAt,
        ...(project.artifactRetention !== undefined
          ? { artifactRetention: project.artifactRetention }
          : {}),
        ...(project.accessSettings !== undefined ? { accessSettings: project.accessSettings } : {})
      });
    }
  };

  const cleanupRules: CleanupRuleRepository = {
    async listActive(query) {
      return Array.from(store.cleanupRules.values()).filter(
        (rule) =>
          rule.enabled &&
          (query?.target === undefined || rule.target === query.target) &&
          cleanupRuleMatchesScope(rule, query)
      );
    },
    async findById(id, query) {
      const rule = store.cleanupRules.get(id);
      if (rule === undefined || !cleanupRuleMatchesScope(rule, query)) {
        return undefined;
      }
      return rule;
    },
    async save(rule) {
      store.cleanupRules.set(rule.id, rule);
    }
  };

  const automationJobs: AutomationJobRepository = {
    async listByProject(projectId, query) {
      return page(
        Array.from(store.automationJobs.values())
          .filter((job) => job.projectId === projectId)
          .filter((job) => query?.status === undefined || job.status === query.status)
          .filter((job) => query?.testPlanId === undefined || job.testPlanId === query.testPlanId),
        query
      );
    },
    async findById(projectId, id) {
      const job = store.automationJobs.get(id);
      return job?.projectId === projectId ? job : undefined;
    },
    async save(job) {
      store.automationJobs.set(job.id, job);
    }
  };

  const integrationDeliveries: IntegrationDeliveryRepository = {
    async listByProject(projectId, query) {
      return page(
        Array.from(store.integrationDeliveries.values())
          .filter((delivery) => delivery.projectId === projectId)
          .filter((delivery) => query?.status === undefined || delivery.status === query.status)
          .filter((delivery) => query?.kind === undefined || delivery.kind === query.kind)
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
        query
      );
    },
    async findById(projectId, id) {
      const delivery = store.integrationDeliveries.get(id);
      return delivery?.projectId === projectId ? delivery : undefined;
    },
    async claimDispatchable(input) {
      const deliveries = Array.from(store.integrationDeliveries.values())
        .filter((delivery) => canDispatchIntegrationDelivery(delivery, input.claimedAt))
        .sort((left, right) => {
          const time = left.nextAttemptAt.localeCompare(right.nextAttemptAt);
          return time === 0 ? left.id.localeCompare(right.id) : time;
        })
        .slice(0, input.limit);
      for (const delivery of deliveries) {
        delivery.status = "processing";
        delivery.updatedAt = input.claimedAt;
        delivery.version += 1;
        delivery.lease = {
          workerId: input.workerId,
          token: input.leaseToken,
          expiresAt: input.leaseExpiresAt
        };
      }
      return { items: deliveries };
    },
    async insertOnce(delivery) {
      if (store.integrationDeliveries.has(delivery.id)) return false;
      store.integrationDeliveries.set(delivery.id, delivery);
      return true;
    },
    async save(delivery) {
      store.integrationDeliveries.set(delivery.id, delivery);
    }
  };

  const { testPlans, testRuns, milestones } = createMemoryPlanningRepositories(store);
  return {
    projects,
    ...createMemoryLaunchRepositories(store),
    ...createMemoryCaseRepositories(store),
    ...createMemoryAuditRepositories(store),
    cleanupRules,
    testPlans,
    testRuns,
    testInventory: createMemoryInventory(store),
    railMigration: createMemoryRailMigration(store),
    milestones,
    dashboardPreferences: createMemoryDashboardPreferences(store.dashboardPreferences),
    caseAuthoring: createMemoryCaseAuthoring(store),
    automationJobs,
    integrationDeliveries
  };
}
