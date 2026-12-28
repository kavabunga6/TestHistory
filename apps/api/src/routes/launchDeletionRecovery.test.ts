import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryLaunchRepositories } from "../memoryLaunchRepositories.js";
import { createMemoryCaseRepositories } from "../memoryTestManagementRepositories.js";
import { createAppStore } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { cleanupLaunchArtifacts } from "./launchDeletionCleanup.js";
import { createAllureCtlLaunch } from "./uploadAllureCtl.js";
import { importFiles } from "./uploadCore.js";
import { gate, uploadHarness } from "./uploadSessionTestHelpers.js";
import { openUpload } from "./uploadOpen.js";

type Action = "close" | "archive" | "delete";
type Fault = "ok" | "rollback" | "lost";

afterEach(() => vi.restoreAllMocks());

it("rejects a deterministic launch replay until its provider deletion has been acknowledged", async () => {
  const { launch, store, send } = await setup();
  const entered = gate(),
    release = gate();
  const remove = store.artifactObjects.deleteObjects.bind(store.artifactObjects);
  vi.spyOn(store.artifactObjects, "deleteObjects").mockImplementation(async (keys) => {
    entered.open();
    await release.wait;
    return remove(keys);
  });
  const replay = () =>
    openUpload(store, {
      newLaunch: true,
      replayable: true,
      launch: { ...launch, results: [], status: "open" }
    });
  const deleting = send("delete");
  try {
    await entered.wait;
    expect(await replay()).toBe(false);
    expect(store.launches.has(launch.id)).toBe(false);
  } finally {
    release.open();
  }
  expect((await deleting).statusCode).toBe(200);
  expect(await replay()).toBe(true);
});

async function setup(store = createAppStore(), close = true) {
  const { app, launch, open, post } = await uploadHarness(store);
  const id = launch.id;
  const send = async (action: Action) =>
    app.inject({
      method: action === "delete" ? "DELETE" : "POST",
      url: `/api/v1/launches/${id}` + (action === "delete" ? "" : "/" + action)
    });
  const sessionId = await open({ path: "unused", totalChunks: 1 });
  expect((await post(sessionId, "abort")).statusCode).toBe(200);
  await importFiles(
    store,
    id,
    Array.from({ length: 3 }, (_, n) => ({
      path: n ? `file-${n}.txt` : "case-result.json",
      content: n
        ? String(n)
        : JSON.stringify({ uuid: "sample", name: "test", testCaseId: "case", status: "passed" })
    }))
  );
  if (close) expect((await send("close")).statusCode).toBe(200);
  const keys = [...store.artifacts.values()].map((a) => a.storageKey);
  expect(keys.length).toBe(3);
  async function check(live: boolean, history: number) {
    expect(store.launches.has(id)).toBe(live);
    expect(store.uploadSessions.has(sessionId)).toBe(live);
    expect(store.uploadJobs.size).toBe(Number(live));
    expect(store.testCases.get("case")?.historyVersions.length ?? 0).toBe(history);
    expect(store.artifacts.size).toBe(live ? keys.length : 0);
    for (const key of keys) {
      expect(Boolean(await store.artifactObjects.headObject(key))).toBe(live);
    }
  }
  return { app, store, id, launch, keys, send, check };
}

// Hold the first transaction after its writes, before publication. A real
// rollback discards those writes while a lost reply preserves them.
async function pausedDatabase(action: Action, fault: Fault) {
  const api = await setup(createAppStore(), action !== "close");
  const { store } = api;
  const { launches, uploadSessions, uploadJobs, testCases, artifacts } = store;
  let db = structuredClone({ launches, uploadSessions, uploadJobs, testCases, artifacts });
  const repositories = (state: typeof db) => ({
    ...store.repositories,
    ...createMemoryLaunchRepositories(state),
    ...createMemoryCaseRepositories(state)
  });
  store.driver = "postgres";
  store.repositories = repositories(db);
  const started = gate(),
    resume = gate();
  let first = true;
  store.transaction = async (work) => {
    const staged = structuredClone(db);
    const result = await work(repositories(staged));
    const mode = first ? fault : "ok";
    if (first) {
      first = false;
      started.open();
      await resume.wait;
    }
    if (mode === "rollback") throw new Error("transaction rolled back");
    db = staged;
    store.repositories = repositories(db);
    if (mode === "lost") throw new Error("COMMIT reply lost");
    return result;
  };
  return { ...api, started, resume, db: () => db };
}

const orders = (
  [
    ["close", "delete"],
    ["archive", "delete"],
    ["delete", "archive"],
    ["delete", "close"],
    ["delete", "delete"]
  ] as const
).flatMap(([first, second]) =>
  (["ok", "rollback", "lost"] as const).map((fault) => ({ first, second, fault }))
);

describe("launch deletion publication", () => {
  it.each(orders)("orders $first ($fault) before $second", async ({ first, second, fault }) => {
    const api = await pausedDatabase(first, fault);
    const a = api.send(first);
    await api.started.wait;
    const b = api.send(second);
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      await api.check(true, first === "close" ? 0 : 1);
      expect(api.launch.status).toBe(first === "close" ? "open" : "closed");
    } finally {
      api.resume.open();
    }
    const [left, right] = await Promise.all([a, b]);
    const committed = fault !== "rollback";
    const deletedFirst = first === "delete" && committed;
    const stillOpen = first === "close" && !committed;
    expect(left.statusCode).toBe(committed ? 200 : 500);
    expect(right.statusCode).toBe(deletedFirst ? 404 : stillOpen ? 409 : 200);
    const live = !deletedFirst && (second !== "delete" || stillOpen);
    await api.check(live, live && !stillOpen ? 1 : 0);
    expect(api.db().launches.get(api.id)?.status).toBe(api.store.launches.get(api.id)?.status);
    if (stillOpen) expect((await api.send("close")).statusCode).toBe(200);
    if (live) expect((await api.send("delete")).statusCode).toBe(200);
    for (const next of ["delete", "archive", "close"] as const) {
      expect((await api.send(next)).statusCode).toBe(404);
      await api.check(false, 0);
    }
  });

  it("does not upsert a launch already deleted through another connection", async () => {
    const api = await pausedDatabase("archive", "ok");
    api.db().launches.delete(api.id);
    api.resume.open();
    for (const action of ["archive", "close", "delete"] as const) {
      expect((await api.send(action)).statusCode).toBe(404);
      expect(api.db().launches.has(api.id)).toBe(false);
    }
    expect(api.store.launches.has(api.id)).toBe(false);
  });

  it.each(["commit", "lost", "offline"] as const)(
    "uses persisted counts and retries unconfirmed deletion after %s",
    async (fault) => {
      const { id, store, send, keys } = await setup();
      const db = new Map(store.launches);
      const { launches } = createMemoryLaunchRepositories({ ...store, launches: db });
      const counts = {
        launches: 1,
        artifacts: 3,
        historyVersions: 1,
        uploadJobs: 1,
        uploadSessions: 1
      };
      let offline = false;
      const acknowledge = vi.fn(async () => {});
      const erase = vi.spyOn(store.artifactObjects, "deleteObjects");
      store.driver = "postgres";
      store.artifacts.delete([...store.artifacts.keys()][0]!);
      store.repositories.launches = {
        ...launches,
        async findById(id) {
          if (offline) throw new Error("offline");
          return launches.findById(id);
        },
        async deleteById(id) {
          db.delete(id);
          return counts;
        },
        artifactCleanup: {
          async listIds() {
            return [id];
          },
          async unreferencedKeys() {
            return keys;
          },
          acknowledge
        }
      };
      store.transaction = async (work) => {
        const result = await work(store.repositories);
        if (fault === "commit") return result;
        offline = fault === "offline";
        throw new Error("COMMIT reply lost");
      };
      const reply = await send("delete");
      expect(db.has(id)).toBe(false);
      if (offline) {
        expect(reply.statusCode).toBe(500);
        expect(await cleanupLaunchArtifacts(store, id)).toBe(false);
        expect(store.launches.has(id)).toBe(true);
        expect(erase).not.toHaveBeenCalled();
        expect(acknowledge).not.toHaveBeenCalled();
        offline = false;
        expect(await cleanupLaunchArtifacts(store, id)).toBe(true);
      } else {
        expect(reply.statusCode).toBe(200);
        expect(reply.json().removed).toEqual(counts);
      }
      expect(store.launches.has(id)).toBe(false);
      expect(store.artifacts.size).toBe(0);
      expect(store.testCases.get("case")?.historyVersions).toEqual([]);
      expect(erase).toHaveBeenCalledWith(keys);
      expect(acknowledge).toHaveBeenCalledExactlyOnceWith(id);
    }
  );

  it("leaves an object in use by another launch untouched", async () => {
    const api = await setup();
    const other = createAllureCtlLaunch(api.store, api.launch.projectId, {});
    const shared = [...api.store.artifacts.values()][0]!;
    api.store.artifacts.set("shared", { ...shared, id: "shared", launchId: other.id });
    expect((await api.send("delete")).statusCode).toBe(200);
    expect(await api.store.artifactObjects.headObject(shared.storageKey)).toBeDefined();
    expect(api.store.pendingLaunchArtifactCleanup.size).toBe(0);
  });

  it("starts without waiting for object cleanup and joins the active sweep on shutdown", async () => {
    const api = await setup();
    const { store, keys } = api;
    await api.app.close();
    store.artifacts.clear();
    store.pendingLaunchArtifactCleanup.set("prior-launch", keys);
    const started = gate(),
      resume = gate();
    const remove = store.artifactObjects.deleteObjects;
    vi.spyOn(store.artifactObjects, "deleteObjects").mockImplementationOnce(async (keys) => {
      started.open();
      await resume.wait;
      return remove(keys);
    });
    const restart = uploadHarness(store);
    await started.wait;
    let closed = false;
    try {
      const active = await restart;
      const closing = active.app.close().then(() => {
        closed = true;
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(closed).toBe(false);
      resume.open();
      await closing;
      expect(store.pendingLaunchArtifactCleanup.size).toBe(0);
    } finally {
      resume.open();
    }
  });

  it.each(["incomplete", "exception", "ack"] as const)(
    "recovers %s cleanup after a file restart and rolls back failed snapshots",
    async (fault) => {
      const directory = await mkdtemp(join(tmpdir(), "launch-delete-"));
      const file = join(directory, "state.json");
      const store = createFileBackedAppStore(file, { autosaveMs: 60_000 });
      try {
        const api = await setup(store);
        const remove = store.artifactObjects.deleteObjects;
        const cleanup = vi.spyOn(store.artifactObjects, "deleteObjects");
        const flush = vi.spyOn(store, "flushPersistence");
        for (const action of ["archive", "delete"] as const) {
          flush.mockImplementationOnce(() => {
            throw new Error("private-path");
          });
          const response = await api.send(action);
          expect(response.statusCode).toBe(500);
          expect(response.body).not.toContain("private-path");
          expect(api.launch.status).toBe("closed");
          expect(cleanup).not.toHaveBeenCalled();
          expect(store.pendingLaunchArtifactCleanup.size).toBe(0);
          await api.check(true, 1);
        }
        let visibleDuringCleanup = true;
        cleanup.mockImplementationOnce(async (keys) => {
          visibleDuringCleanup = store.launches.has(api.id);
          if (fault === "ack") {
            flush.mockImplementationOnce(() => {
              throw new Error("ack");
            });
            return remove(keys);
          }
          const receipt = await remove(keys.slice(0, 1));
          if (fault === "exception") throw new Error("private-key");
          return receipt;
        });
        const response = await api.send("delete");
        expect(response.statusCode).toBe(200);
        expect(visibleDuringCleanup).toBe(false);
        expect(response.body).not.toContain("private-key");
        expect(response.body).not.toContain(api.keys[0]!);
        expect(store.pendingLaunchArtifactCleanup.get(api.id)).toEqual(api.keys);
        await api.app.close();
        await store.closePersistence?.();
        const restored = createFileBackedAppStore(file);
        try {
          expect(restored.launches.has(api.id)).toBe(false);
          expect(restored.pendingLaunchArtifactCleanup.get(api.id)).toEqual(api.keys);
          expect(restored.testCases.get("case")?.historyVersions).toEqual([]);
          const resumed = await uploadHarness(restored);
          await vi.waitFor(() => expect(restored.pendingLaunchArtifactCleanup.size).toBe(0));
          for (const key of api.keys)
            expect(await restored.artifactObjects.headObject(key)).toBeUndefined();
          await resumed.app.close();
        } finally {
          await restored.closePersistence?.();
        }
      } finally {
        await store.closePersistence?.();
        await rm(directory, { recursive: true, force: true });
      }
    }
  );
});
