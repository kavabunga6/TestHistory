import type { ArtifactPolicy } from "@testhistory/artifacts";
import type { AppStore } from "./store.js";
export const maxMetadataFileBytes = 8 * 1024 ** 2;
export const maxMetadataBytes = 64 * 1024 ** 2;

type Capacity = {
  bytes: number;
  jobs: number;
  peakBytes: number;
  peakJobs: number;
  refused: number;
};
const empty = (): Capacity => ({ bytes: 0, jobs: 0, peakBytes: 0, peakJobs: 0, refused: 0 });
const active = new WeakMap<AppStore["uploadJobs"], Capacity>();
const parsing = new WeakMap<AppStore["uploadJobs"], number>();

export function readUploadCapacity(store: AppStore) {
  return { ...(active.get(store.uploadJobs) ?? empty()) };
}

// The job map survives request-scoped wrappers around the same store. Reserve
// decoded bytes through commit, including time spent waiting on the launch lock.
export function reserveUploadCapacity(
  store: AppStore,
  bytes: number,
  policy: ArtifactPolicy,
  metadataBytes = 0
) {
  const key = store.uploadJobs;
  const state = active.get(key) ?? empty();
  active.set(key, state);
  const parsed = parsing.get(key) ?? 0;
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    !Number.isSafeInteger(metadataBytes) ||
    metadataBytes < 0 ||
    metadataBytes > bytes ||
    parsed + metadataBytes > maxMetadataBytes ||
    state.jobs >= policy.maxUploadConcurrency ||
    bytes > policy.maxUploadSessionBytes - state.bytes
  ) {
    state.refused++;
    return undefined;
  }
  state.bytes += bytes;
  parsing.set(key, parsed + metadataBytes);
  state.jobs++;
  state.peakBytes = Math.max(state.peakBytes, state.bytes);
  state.peakJobs = Math.max(state.peakJobs, state.jobs);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.bytes -= bytes;
    parsing.set(key, (parsing.get(key) ?? 0) - metadataBytes);
    state.jobs--;
  };
}
