import { createHash } from "node:crypto";
import type { ArtifactStorageKey } from "@testhistory/artifacts";
import type { TestRailAsset } from "@testhistory/contracts";
import type { RailMigrationRepository } from "@testhistory/domain";
import { historyKey as key } from "./memoryInventory.js";
import {
  matchesBlob,
  validateAssetWrite,
  validateInventoryId,
  validateJobWrite,
  validateLeaseQuery
} from "./railMigrationStorage.js";
import type { AppStore } from "./store.js";

export function railAssetKey(item: TestRailAsset): ArtifactStorageKey {
  // A crash before flushing the new metadata must not invalidate the old snapshot.
  const scope = key(item.projectId, item.id, item.digest);
  return ("testrail-archive/" +
    createHash("sha256").update(scope).digest("hex")) as ArtifactStorageKey;
}

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function createMemoryRailMigration(
  store: Omit<AppStore, "repositories" | "health" | "transaction">,
  flush?: () => void
): RailMigrationRepository {
  const { railJobs: jobs, railAssets: assets } = store;
  function checkIdentity(item: TestRailAsset) {
    const current = assets.get(key(item.projectId, item.id));
    if (
      current &&
      (current.sourceId !== item.sourceId ||
        current.kind !== item.kind ||
        current.ownerId !== item.ownerId ||
        current.sourceKey !== item.sourceKey ||
        (current.size === undefined) !== (item.size === undefined))
    )
      throw new Error("TestRail asset identity conflict");
  }
  return {
    async listJobs(projectId, limit) {
      return structuredClone(
        [...jobs.values()]
          .filter(({ job }) => job.projectId === projectId)
          .sort(
            (a, b) =>
              Date.parse(b.job.updatedAt) - Date.parse(a.job.updatedAt) || byId(a.job, b.job)
          )
          .slice(0, limit)
      );
    },
    async listExpiredJobs(before, limit) {
      const cutoff = validateLeaseQuery(before, limit);
      if (!limit) return [];
      const due = [];
      for (const record of jobs.values()) {
        if (record.job.status !== "running") continue;
        const deadline = record.leaseUntil ? Date.parse(record.leaseUntil) : -Infinity;
        if (deadline <= cutoff) due.push({ record, deadline });
      }
      due.sort(
        (a, b) =>
          a.deadline - b.deadline ||
          byId(a.record.job, b.record.job) ||
          a.record.job.projectId.localeCompare(b.record.job.projectId)
      );
      return structuredClone(due.slice(0, limit).map(({ record }) => record));
    },
    async findJob(projectId, id) {
      return structuredClone(jobs.get(key(projectId, id)));
    },
    async saveJob(value, expected) {
      validateJobWrite(value, expected);
      const { job } = value;
      const id = key(job.projectId, job.id);
      const previous = jobs.get(id);
      if (
        (previous?.version ?? null) !== expected ||
        (previous && previous.sourceId !== value.sourceId)
      )
        throw new Error("Job version conflict");
      if (job.status === "running") {
        for (const current of jobs.values()) {
          if (
            current !== previous &&
            current.job.projectId === job.projectId &&
            current.job.status === "running"
          )
            throw new Error("Job version conflict");
        }
      }
      // Comparing, updating and flushing must not yield to another worker.
      jobs.set(id, structuredClone(value));
      try {
        flush?.();
      } catch (error) {
        if (previous) jobs.set(id, previous);
        else jobs.delete(id);
        throw error;
      }
    },
    async listAssets(projectId, { sourceId, kind, ownerId }, offset, limit) {
      const rows = [...assets.values()].filter(
        (item) =>
          item.projectId === projectId &&
          (sourceId === undefined || item.sourceId === sourceId) &&
          (kind === undefined || item.kind === kind) &&
          (ownerId === undefined || item.ownerId === ownerId)
      );
      return structuredClone(rows.sort(byId).slice(offset, offset + limit));
    },
    async findAsset(projectId, id) {
      return structuredClone(assets.get(key(projectId, id)));
    },
    async findAssets(projectId, ids) {
      return structuredClone(
        [...new Set(ids)].sort().flatMap((id) => {
          const item = assets.get(key(projectId, id));
          return item ? [item] : [];
        })
      );
    },
    async saveAssets(items) {
      validateAssetWrite(items);
      for (const item of items) checkIdentity(item);
      for (const item of structuredClone(items)) assets.set(key(item.projectId, item.id), item);
    },
    async saveBlob(value, bytes) {
      validateAssetWrite([value], bytes);
      checkIdentity(value);
      const item = structuredClone(value);
      await store.artifactObjects.putObject({
        key: railAssetKey(item),
        body: Buffer.from(bytes),
        compression: "none",
        originalBytes: bytes.byteLength,
        storedBytes: bytes.byteLength,
        sha256: item.digest
      });
      checkIdentity(item);
      const id = key(item.projectId, item.id);
      const previous = assets.get(id);
      assets.set(id, item);
      try {
        flush?.();
      } catch (error) {
        if (previous) assets.set(id, previous);
        else assets.delete(id);
        throw error;
      }
    },
    async readBlob(projectId, id) {
      const item = assets.get(key(projectId, id));
      if (item?.size === undefined) return undefined;
      const stored = await store.artifactObjects.getObject(railAssetKey(item));
      return stored && matchesBlob(item, stored.body) ? stored.body : undefined;
    },
    async upsertSuite(item) {
      validateInventoryId(item.id);
      store.testSuites.set(key(item.projectId, item.id), structuredClone(item));
    },
    async upsertGroup(item) {
      validateInventoryId(item.id);
      store.configurationGroups.set(key(item.projectId, item.id), structuredClone(item));
    },
    async upsertBaseline(item) {
      validateInventoryId(item.id);
      if (!store.testSuites.has(key(item.projectId, item.suiteId)))
        throw new Error("Missing suite");
      store.suiteBaselines.set(key(item.projectId, item.id), structuredClone(item));
    },
    async linkRun(projectId, id, context) {
      const run = store.testRuns.get(id);
      const source = run?.context?.testRail;
      if (
        !run ||
        run.projectId !== projectId ||
        !source ||
        source.runId !== context.testRail?.runId ||
        source.sourceProjectId !== context.testRail?.sourceProjectId
      )
        throw new Error("TestRail run identity conflict");
      store.testRuns.set(id, { ...run, context: structuredClone(context) });
    }
  };
}
