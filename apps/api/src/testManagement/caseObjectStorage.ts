import { createHash } from "node:crypto";
import type { ArtifactStorageKey } from "@testhistory/artifacts";
import type { CaseRevision } from "@testhistory/domain";
import { interruptedWriteWindowMs } from "../artifactObjectStore.js";
import { serializeWrites } from "../serializeWrites.js";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore, PendingCaseFile, TestCaseRecord } from "../store.js";
import { caseFileId } from "./limits.js";

type FileChanges = { bodies: ReadonlyMap<string, Buffer>; removed: string[] };

export function caseObjectKey(id: string) {
  return ("case-files/" + id) as ArtifactStorageKey;
}

function queue(store: AppStore, caseId: string, entries: PendingCaseFile[]) {
  // Rotate deferred cases behind the rest so a failed batch cannot starve the queue.
  store.pendingCaseFileCleanup.delete(caseId);
  if (entries.length) store.pendingCaseFileCleanup.set(caseId, entries);
}

// The same lock covers file reservations, metadata changes and the cleanup sweep.
// Never use a snapshot entry as a storage path or delete a currently linked file.
async function cleanup(store: AppStore, caseId: string) {
  const entries = store.pendingCaseFileCleanup.get(caseId);
  if (!entries?.length) return true;
  const linked = new Set(store.testCases.get(caseId)?.caseFiles?.map((file) => file.id));
  const pending = entries.filter(({ id }) => caseFileId.test(id) && !linked.has(id));
  const firstIsolated = pending.findIndex((item) => item.retryAlone);
  const limit = firstIsolated < 0 ? 64 : Math.max(1, Math.min(firstIsolated, 64));
  const batch = pending.slice(0, limit);
  const started = Date.now();
  let deletionConfirmed = false;
  try {
    if (batch.length) {
      const receipt = await store.artifactObjects.deleteObjects(
        batch.map(({ id }) => caseObjectKey(id))
      );
      const deleted = new Set(receipt.deleted);
      const missing = new Set(receipt.missing);
      const retry = batch.filter(({ id, recheckUntil }) => {
        const key = caseObjectKey(id);
        return !deleted.has(key) && (!missing.has(key) || (recheckUntil ?? 0) > started);
      });
      queue(store, caseId, [...pending.slice(batch.length), ...retry]);
    } else queue(store, caseId, []);
    deletionConfirmed = true;
    store.flushPersistence?.();
    return !store.pendingCaseFileCleanup.has(caseId);
  } catch {
    if (deletionConfirmed) {
      // Replaying the same keys after a snapshot failure is idempotent.
      queue(store, caseId, pending);
      return false;
    }
    // A provider can reject an entire batch for one key. Rotate those keys
    // to the back and probe each separately, one request per case per sweep.
    queue(store, caseId, [
      ...pending.slice(batch.length),
      ...batch.map((item) => ({ ...item, retryAlone: true }))
    ]);
    return false;
  }
}

export async function sweepCaseFiles(store: AppStore, signal?: AbortSignal) {
  const pending = store.pendingCaseFileCleanup;
  const cases: string[] = [];
  for (const id of pending.keys()) {
    cases.push(id);
    if (cases.length === 16) break;
  }
  let deferred = 0;
  for (const id of cases) {
    if (signal?.aborted) break;
    const finished = await serializeWrites(
      pending,
      [id],
      async () => signal?.aborted || cleanup(store, id)
    );
    if (!finished) deferred++;
  }
  return deferred;
}

export function saveLocalCase(
  store: AppStore,
  record: TestCaseRecord,
  revisions: CaseRevision[],
  changes: FileChanges | undefined,
  log: WarningLogger
) {
  const caseId = record.id;
  const pending = store.pendingCaseFileCleanup;
  return serializeWrites(pending, [caseId], async () => {
    const previous = store.testCases.get(caseId);
    const prior = pending.get(caseId) ?? [];
    const uploads = [...(changes?.bodies.keys() ?? [])];
    const detached = changes?.removed ?? [];
    const attempted: PendingCaseFile[] = [];
    try {
      if (uploads.length && store.driver === "file") {
        // The snapshot can outlive an interrupted PUT. Publish all new keys
        // before writing bytes and remove them atomically with the new links.
        const recheckUntil = Date.now() + interruptedWriteWindowMs;
        queue(store, caseId, [...prior, ...uploads.map((id) => ({ id, recheckUntil }))]);
        store.flushPersistence?.();
      }
      for (const [id, body] of changes?.bodies ?? []) {
        const entry: PendingCaseFile = { id, recheckUntil: Date.now() + interruptedWriteWindowMs };
        attempted.push(entry);
        await store.artifactObjects.putObject({
          key: caseObjectKey(id),
          body,
          compression: "none",
          originalBytes: body.length,
          storedBytes: body.length,
          sha256: createHash("sha256").update(body).digest("hex")
        });
        delete entry.recheckUntil;
      }
      queue(store, caseId, [...prior, ...detached.map((id) => ({ id }))]);
      store.testCases.set(caseId, record);
      for (const item of revisions) store.caseRevisions.set(item.id, item);
      store.flushPersistence?.();
    } catch {
      for (const item of revisions) store.caseRevisions.delete(item.id);
      if (previous) store.testCases.set(caseId, previous);
      else store.testCases.delete(caseId);
      queue(store, caseId, [...prior, ...attempted]);
      if (attempted.length && !(await cleanup(store, caseId)))
        log.warn("Test case file rollback cleanup pending");
      throw new Error("Cannot save test case files");
    }
    if (detached.length && !(await cleanup(store, caseId)))
      log.warn("Detached test case file cleanup pending");
  });
}
