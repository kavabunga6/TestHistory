import type { ArtifactStorageKey } from "@testhistory/artifacts";
import type { FastifyInstance } from "fastify";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore } from "../store.js";
import { reconcileDeletedLaunch } from "./launchDeletion.js";

// Use the durable queue even on the first attempt. A failed or partial
// response leaves the full list intact, and a retry can confirm missing keys.
export function cleanupLaunchArtifacts(store: AppStore, id: string) {
  const pending = store.pendingLaunchArtifactCleanup;
  const queue = store.repositories.launches.artifactCleanup;
  return serializeWrites(pending, [id], async () => {
    try {
      if (store.launches.has(id) && (!queue || !(await reconcileDeletedLaunch(store, id)))) {
        return false;
      }
      async function drain(current: typeof queue) {
        const saved = current
          ? ((await current.unreferencedKeys(id)) as ArtifactStorageKey[] | undefined)
          : pending.get(id);
        if (!saved) return true;
        const keys = new Set(saved);
        if (!current) {
          for (const artifact of store.artifacts.values()) keys.delete(artifact.storageKey);
        }
        if (keys.size) {
          const { deleted, missing } = await store.artifactObjects.deleteObjects([...keys]);
          for (const key of deleted) keys.delete(key);
          for (const key of missing) keys.delete(key);
          if (keys.size) return false;
        }
        if (current) {
          await current.acknowledge(id);
        } else {
          pending.delete(id);
          try {
            store.flushPersistence?.();
          } catch {
            pending.set(id, saved);
            return false;
          }
        }
        return true;
      }
      if (!queue?.lock) return await drain(queue);
      // Only one API may delete a batch. Keep it visible to launch replays until
      // the provider acknowledges all keys and this transaction commits.
      return await store.transaction(async (repositories) => {
        const held = repositories.launches.artifactCleanup;
        if (!held?.lock) return false;
        return (await held.lock(id)) ? drain(held) : true;
      });
    } catch {
      return false;
    }
  });
}

export function createLaunchCleanupSweep(app: FastifyInstance, store: AppStore) {
  const limit = 16;
  let after: string | undefined;
  let running: Promise<void> | undefined;
  let stopping = false;
  async function sweep() {
    const queue = store.repositories.launches.artifactCleanup;
    const ids = queue
      ? await queue.listIds(after, limit)
      : [...store.pendingLaunchArtifactCleanup.keys()]
          .filter((id) => !after || id > after)
          .sort()
          .slice(0, limit);
    after = ids.length === limit ? ids.at(-1) : undefined;
    let deferred = 0;
    for (const id of ids) {
      if (stopping) break;
      if (!(await cleanupLaunchArtifacts(store, id))) deferred++;
    }
    if (deferred) app.log.warn({ deferred }, "Launch artifact cleanup pending, will retry");
  }
  return {
    start() {
      if (stopping) return;
      running ??= sweep()
        .catch(() => app.log.warn("Could not check launch artifact cleanup, will retry"))
        .finally(() => {
          running = undefined;
        });
    },
    stop() {
      stopping = true;
      return running;
    }
  };
}
