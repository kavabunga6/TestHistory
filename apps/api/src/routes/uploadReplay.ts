import { createHash, randomUUID } from "node:crypto";
import type { Launch as DomainLaunch } from "@testhistory/domain";
import type { AppStore, Launch, UploadSession } from "../store.js";
import { hydrateLaunch } from "../storeMappers.js";
import { loadCommittedData } from "./uploadRefresh.js";
import { runUploadSession } from "./uploadSessionLifecycle.js";

// A random client key identifies one operation. Scope it to the authorized parent.
// Only the derived ID is persisted. Replays never replace existing rows or payloads.
export function uploadIdentity(
  kind: "launch" | "session",
  parent: string,
  key: string | string[] | undefined
) {
  if (key === undefined) return randomUUID();
  if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{16,128}$/.test(key)) return;
  const hex = createHash("sha256")
    .update(JSON.stringify([kind, parent, key]))
    .digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "8" + hex.slice(13, 16),
    "a" + hex.slice(17, 20),
    hex.slice(20, 32)
  ].join("-");
}

export async function replayLaunch(store: AppStore, expected: Launch) {
  let current = store.launches.get(expected.id) as Launch | undefined;
  if (!current && store.driver === "postgres") {
    const saved = await store.repositories.launches.findById(expected.id);
    if (!saved || saved.projectId !== expected.projectId) return;
    const { results, artifacts } = await loadCommittedData(store.repositories, expected.id);
    current = store.launches.get(expected.id) as Launch | undefined;
    if (!current) {
      current = { ...hydrateLaunch(saved), results };
      for (const item of artifacts) store.artifacts.set(item.id, item);
      store.launches.set(expected.id, current as DomainLaunch);
    }
  }
  return current &&
    current.projectId === expected.projectId &&
    current.name === expected.name &&
    current.branch === expected.branch &&
    current.commitSha === expected.commitSha &&
    current.buildNumber === expected.buildNumber
    ? current
    : undefined;
}

export async function replaySession(store: AppStore, expected: UploadSession) {
  const saved = (
    await runUploadSession(
      store,
      expected.id,
      undefined,
      (current) => current.launchId === expected.launchId
    )
  )?.session;
  if (!saved || saved.launchId !== expected.launchId || saved.files.size !== expected.files.size)
    return;
  for (const file of expected.files.values()) {
    const current = saved.files.get(file.path);
    if (
      !current ||
      current.path !== file.path ||
      current.totalChunks !== file.totalChunks ||
      current.totalBytes !== file.totalBytes
    )
      return;
  }
  return saved;
}
