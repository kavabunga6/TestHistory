import type {
  ManualResult,
  RailFile,
  TestInventoryRepository,
  TestRunRepository
} from "@testhistory/domain";
import type { ArtifactStorageKey } from "@testhistory/artifacts";
import { createHash } from "node:crypto";
import { matchesRailFile, validateRailUsers } from "./railInventory.js";
import type { AppStore } from "./store.js";

export { railFileId } from "./railInventory.js";
export const historyKey = (...parts: string[]) => JSON.stringify(parts);
export const manualResultFileKey = (scope: string) =>
  ("manual-results/" + createHash("sha256").update(scope).digest("hex")) as ArtifactStorageKey;

// Keep the previous bytes readable until the snapshot referencing the new digest commits.
export function railFileKey(file: RailFile): ArtifactStorageKey {
  const scope = historyKey(file.projectId, file.runId, file.id, file.sha256);
  return ("testrail-results/" +
    createHash("sha256").update(scope).digest("hex")) as ArtifactStorageKey;
}

export function memoryRunImports(
  store: Pick<AppStore, "manualResults" | "testRuns" | "testPlans">
): Pick<
  TestRunRepository,
  "listHistory" | "saveImported" | "listRailTargets" | "listRailMilestones" | "linkRailMilestone"
> {
  return {
    async listRailTargets(projectId, sourceId, offset, limit) {
      const targets = [];
      const runs = [...store.testRuns.values()]
        .filter((r) => r.projectId === projectId && r.id.startsWith(sourceId + "-R"))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (const run of runs) {
        const source = run.context?.testRail;
        if (!source || run.id !== sourceId + "-R" + source.runId) continue;
        if (offset >= source.tests.length) {
          offset -= source.tests.length;
          continue;
        }
        for (const { testId, caseId } of source.tests.slice(
          offset,
          offset + limit - targets.length
        )) {
          targets.push({ runId: source.runId, testId, caseId });
        }
        offset = 0;
        if (targets.length === limit) break;
      }
      return targets;
    },
    async listRailMilestones(projectId, sourceId) {
      const plans = [],
        runs = [];
      for (const plan of store.testPlans.values()) {
        if (
          plan.projectId === projectId &&
          plan.testRail?.milestoneId &&
          plan.id === sourceId + "-P" + plan.testRail.planId
        )
          plans.push({ planId: plan.testRail.planId, milestoneId: plan.testRail.milestoneId });
      }
      for (const run of store.testRuns.values()) {
        const src = run.context?.testRail;
        if (!src || run.projectId !== projectId || run.id !== sourceId + "-R" + src.runId) continue;
        const plan = src.planId ? store.testPlans.get(sourceId + "-P" + src.planId) : undefined;
        const milestoneId = src.milestoneId ?? plan?.testRail?.milestoneId;
        if (milestoneId)
          runs.push({
            runId: src.runId,
            milestoneId,
            ...(run.milestoneId ? { currentId: run.milestoneId } : {})
          });
      }
      return { plans, runs };
    },
    async linkRailMilestone(projectId, runId, milestoneId, digest) {
      const current = store.testRuns.get(runId);
      if (current?.projectId !== projectId || current.milestoneId || !current.context?.testRail)
        throw new Error("Cannot link TestRail milestone");
      store.testRuns.set(runId, {
        ...current,
        milestoneId,
        context: { ...current.context, testRail: { ...current.context.testRail, digest } }
      });
    },
    async listHistory(projectId, runId, testIds) {
      const run = store.testRuns.get(runId);
      if (run?.projectId !== projectId) return [];
      const ids = testIds && new Set(testIds);
      const items = run.cases
        .flatMap((item) => store.manualResults.get(historyKey(projectId, runId, item.id)) ?? [])
        .filter((item) => !ids || (item.testRail && ids.has(item.testRail.testId)));
      return items.sort(
        (a, b) =>
          (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
          (a.testRail?.resultId ?? 0) - (b.testRail?.resultId ?? 0)
      );
    },
    async saveImported(run, results, create) {
      const current = store.testRuns.get(run.id);
      if (
        !run.context?.testRail ||
        create !== !current ||
        (current && (current.projectId !== run.projectId || !current.context?.testRail))
      )
        throw new Error("Run identity conflict");
      const grouped = new Map<string, ManualResult[]>();
      for (const row of run.cases) grouped.set(row.id, []);
      for (const entry of results) {
        const items = grouped.get(entry.caseId);
        if (!items || !entry.testRail || entry.files?.length)
          throw new Error("Invalid imported result");
        items.push(entry);
      }
      for (const [caseId, items] of grouped) {
        const key = historyKey(run.projectId, run.id, caseId);
        if (items.length) store.manualResults.set(key, items);
        else store.manualResults.delete(key);
      }
      store.testRuns.set(run.id, run);
    }
  };
}

export function createMemoryInventory(
  store: Omit<AppStore, "repositories" | "health" | "transaction">
): TestInventoryRepository {
  const key = historyKey;
  const list = <T extends { projectId: string }>(map: Map<string, T>, projectId: string) =>
    [...map.values()].filter((item) => item.projectId === projectId);
  const put = <T extends { projectId: string; id: string }>(map: Map<string, T>, item: T) => {
    const id = key(item.projectId, item.id);
    if (map.has(id)) throw new Error("Duplicate inventory entry");
    map.set(id, structuredClone(item));
  };
  return {
    async listRailUsers(projectId) {
      return structuredClone(list(store.railUsers, projectId)).sort((a, b) =>
        a.id.localeCompare(b.id)
      );
    },
    async saveRailUsers(items) {
      validateRailUsers(items);
      for (const user of items) {
        const previous = store.railUsers.get(user.id);
        if (
          previous &&
          (previous.projectId !== user.projectId ||
            previous.sourceProjectId !== user.sourceProjectId ||
            previous.userId !== user.userId)
        )
          throw new Error("TestRail user identity conflict");
      }
      for (const user of structuredClone(items)) store.railUsers.set(user.id, user);
    },
    async listRailFiles(projectId, runId, resultIds) {
      if (resultIds && !Array.isArray(resultIds)) {
        if (store.testRuns.get(runId)?.projectId !== projectId) return [];
        return resultIds.ids.flatMap((id) => {
          const item = store.railFiles.get(id);
          return item?.projectId === projectId && item.runId === runId
            ? [structuredClone(item)]
            : [];
        });
      }
      if (resultIds?.length === 0 || store.testRuns.get(runId)?.projectId !== projectId) return [];
      const filter = resultIds ? new Set(resultIds) : undefined;
      const files: RailFile[] = [];
      for (const file of store.railFiles.values()) {
        if (
          file.runId === runId &&
          file.projectId === projectId &&
          (!filter || filter.has(file.resultId))
        ) {
          files.push(structuredClone(file));
        }
      }
      return files.sort((a, b) => a.id.localeCompare(b.id));
    },
    async saveRailFile(file, bytes) {
      const { projectId, runId, testId, resultId } = file;
      const previous = store.railFiles.get(file.id);
      if (
        previous &&
        (previous.projectId !== projectId ||
          previous.runId !== runId ||
          previous.attachmentId !== file.attachmentId ||
          previous.resultId !== resultId ||
          previous.testId !== testId)
      )
        throw new Error("TestRail attachment identity conflict");
      const run = store.testRuns.get(runId);
      const position =
        run?.context?.testRail?.tests.findIndex((test) => test.testId === testId) ?? -1;
      const linked = run?.cases[position];
      const history = linked && store.manualResults.get(key(projectId, runId, linked.id));
      if (
        run?.projectId !== projectId ||
        !history?.some((h) => h.testRail?.testId === testId && h.testRail.resultId === resultId)
      )
        throw new Error("Missing TestRail result");
      if (!matchesRailFile(file, bytes)) throw new Error("Invalid TestRail attachment");
      const saved = structuredClone(file);
      await store.artifactObjects.putObject({
        key: railFileKey(saved),
        body: Buffer.from(bytes),
        compression: "none",
        originalBytes: saved.size,
        storedBytes: saved.size,
        sha256: saved.sha256
      });
      store.railFiles.set(saved.id, saved);
    },
    async listGroups(projectId) {
      return structuredClone(list(store.configurationGroups, projectId));
    },
    async addGroup(value) {
      put(store.configurationGroups, value);
    },
    async listSuites(projectId) {
      return structuredClone(list(store.testSuites, projectId));
    },
    async findSuite(projectId, id) {
      return structuredClone(store.testSuites.get(key(projectId, id)));
    },
    async addSuite(value) {
      put(store.testSuites, value);
    },
    async listBaselines(projectId, suiteId) {
      return list(store.suiteBaselines, projectId)
        .filter((b) => b.suiteId === suiteId)
        .map(({ id, projectId, name, suiteId, createdAt }) => ({
          id,
          projectId,
          name,
          suiteId,
          createdAt
        }));
    },
    async findBaseline(projectId, id) {
      return structuredClone(store.suiteBaselines.get(key(projectId, id)));
    },
    async addBaseline(value) {
      if (!store.testSuites.has(key(value.projectId, value.suiteId)))
        throw new Error("Missing suite");
      put(store.suiteBaselines, value);
    },
    async listResults(projectId, runId, caseId, limit, offset) {
      const all = store.manualResults.get(key(projectId, runId, caseId)) ?? [];
      const end = Math.max(0, all.length - offset);
      return structuredClone(all.slice(Math.max(0, end - limit), end).reverse());
    },
    async appendResults(projectId, runId, items, bodies) {
      const run = store.testRuns.get(runId);
      if (
        run?.projectId !== projectId ||
        items.some((item) => !run.cases.some((c) => c.id === item.caseId))
      )
        throw new Error("Missing run case");
      const written = new Map<string, string>();
      try {
        for (const [id, base64] of bodies) {
          const scope = key(projectId, runId, id);
          if (store.manualResultFiles.has(scope)) throw new Error("Duplicate result file");
          const body = Buffer.from(base64, "base64");
          const sha256 = createHash("sha256").update(body).digest("hex");
          written.set(scope, sha256);
          await store.artifactObjects.putObject({
            key: manualResultFileKey(scope),
            body,
            compression: "none",
            originalBytes: body.length,
            storedBytes: body.length,
            sha256
          });
        }
      } catch (error) {
        await store.artifactObjects.deleteObjects([...written.keys()].map(manualResultFileKey));
        throw error;
      }
      for (const item of items) {
        const k = key(projectId, runId, item.caseId);
        const all = store.manualResults.get(k) ?? [];
        all.push(structuredClone(item));
        store.manualResults.set(k, all);
      }
      for (const [scope, sha256] of written) store.manualResultFiles.set(scope, sha256);
    },
    async readFile(projectId, runId, id) {
      const imported = store.railFiles.get(id);
      if (imported) {
        if (
          imported.projectId !== projectId ||
          imported.runId !== runId ||
          store.testRuns.get(runId)?.projectId !== projectId
        )
          return undefined;
        const object = await store.artifactObjects.getObject(railFileKey(imported));
        return object && matchesRailFile(imported, object.body)
          ? object.body.toString("base64")
          : undefined;
      }
      const scope = key(projectId, runId, id);
      const digest = store.manualResultFiles.get(scope);
      if (!digest) return undefined;
      const object = await store.artifactObjects.getObject(manualResultFileKey(scope));
      if (!object || createHash("sha256").update(object.body).digest("hex") !== digest)
        return undefined;
      return Buffer.from(object.body).toString("base64");
    }
  };
}
