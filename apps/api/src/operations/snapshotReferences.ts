import { manualResultFileKey, railFileKey } from "../memoryInventory.js";
import { railAssetKey } from "../memoryRailMigration.js";
import type { AppStore, UploadSession } from "../store.js";
import { reviveMaps, SNAPSHOT_VERSION } from "../storeFilePersistence.js";
import { caseObjectKey } from "../testManagement/caseObjectStorage.js";
import { isAllureCtlSession } from "../uploadSessionKind.js";

// Use only fixed diagnostics. Snapshot keys, paths, metadata and parser errors can contain private data.
export function check(ok: unknown, code: string): asserts ok {
  if (!ok) throw new Error(code);
}

export type ExpectedObject = {
  sha256?: string;
  originalBytes?: number;
  storedBytes?: number;
  compression?: string;
};

function needsChunks(session: UploadSession, store: AppStore) {
  if (isAllureCtlSession(session)) return false;
  if (session.status === "open" || session.status === "completing") return true;
  if (session.status !== "completed") return false;
  const job = session.completedJobId ? store.uploadJobs.get(session.completedJobId) : undefined;
  return !job || job.status === "queued" || job.status === "processing";
}

export function snapshotReferences(raw: Buffer) {
  const snapshot = JSON.parse(raw.toString("utf8"), reviveMaps);
  check(
    snapshot?.version === SNAPSHOT_VERSION && Number.isFinite(Date.parse(snapshot.savedAt)),
    "INVALID_SNAPSHOT"
  );
  const store = snapshot.maps as AppStore;
  check(
    store &&
      snapshot.arrays &&
      !Array.isArray(snapshot.arrays) &&
      typeof snapshot.arrays === "object" &&
      Object.values(snapshot.arrays).every(Array.isArray) &&
      Object.values(store).every((value) => value instanceof Map),
    "INVALID_STORE_COLLECTIONS"
  );
  for (const map of [
    store.users,
    store.projects,
    store.launches,
    store.testCases,
    store.artifacts,
    store.uploadSessions,
    store.uploadJobs
  ]) {
    check(map instanceof Map, "MISSING_STORE_COLLECTION");
  }

  const references = new Map<string, ExpectedObject>();
  function add(key: string | undefined, metadata: ExpectedObject) {
    check(typeof key === "string" && key.length > 0, "INVALID_OBJECT_REFERENCE");
    check(!references.has(key), "DUPLICATE_OBJECT_REFERENCE");
    references.set(key, metadata);
  }
  for (const item of store.artifacts.values()) {
    add(item.storageKey, {
      sha256: item.sha256,
      originalBytes: item.originalBytes,
      storedBytes: item.storedBytes,
      compression: item.compression
    });
  }
  for (const record of store.testCases.values()) {
    for (const file of record.caseFiles ?? [])
      add(caseObjectKey(file.id), { originalBytes: file.size, compression: "none" });
  }
  for (const [scope, sha256] of store.manualResultFiles ?? [])
    add(manualResultFileKey(scope), { sha256, compression: "none" });
  for (const file of store.railFiles?.values() ?? [])
    add(railFileKey(file), { sha256: file.sha256, originalBytes: file.size, compression: "none" });
  for (const asset of store.railAssets?.values() ?? []) {
    if (asset.size !== undefined)
      add(railAssetKey(asset), {
        sha256: asset.digest,
        originalBytes: asset.size,
        compression: "none"
      });
  }
  for (const session of store.uploadSessions.values()) {
    if (!needsChunks(session, store)) continue;
    let bytes = 0,
      count = 0;
    for (const file of session.files.values()) {
      let size = 0;
      for (const [index, chunk] of file.chunks) {
        check(
          Number.isSafeInteger(index) &&
            index >= 0 &&
            index < file.totalChunks &&
            chunk.storage === "object",
          "INVALID_CHUNK"
        );
        add(chunk.storageKey, {
          sha256: chunk.sha256,
          originalBytes: chunk.bytes,
          compression: "none"
        });
        size += chunk.bytes;
      }
      check(
        file.chunks.size === file.receivedChunks && size === file.receivedBytes,
        "INVALID_CHUNK_TOTAL"
      );
      count += file.chunks.size;
      bytes += size;
    }
    check(
      count === session.receivedChunks && bytes === session.receivedBytes,
      "INVALID_SESSION_TOTAL"
    );
  }
  return references;
}
