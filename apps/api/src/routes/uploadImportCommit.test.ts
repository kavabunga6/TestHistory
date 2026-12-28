import { setImmediate } from "node:timers/promises";
import { prepareArtifact } from "@testhistory/artifacts";
import type { TestHistoryPersistence } from "@testhistory/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryLaunchRepositories } from "../memoryLaunchRepositories.js";
import { hydratePostgresAppStore } from "../postgresAppStore.js";
import { serializeWrites } from "../serializeWrites.js";
import { createAppStore, type Launch } from "../store.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { assembleFile } from "./uploadChunked.js";
import { importFiles } from "./uploadCore.js";
import { gate, uploadHarness } from "./uploadSessionTestHelpers.js";

type Fault = "artifacts" | "session" | "rollback" | "lostReply";

// Keep the runtime cache and the transactional store separate. Each request
// sees committed rows only, and the same rows can hydrate a fresh API process.
async function fixture() {
  const db = createAppStore();
  ensureAllureCtlProject(db, "test-upload-session");
  const { id } = createAllureCtlLaunch(db, "test-upload-session", {});
  const controls: { fault?: Fault; beforeCommit?: () => Promise<void> } = {};
  const persistence: TestHistoryPersistence = {
    repositories: db.repositories,
    health: db.health,
    transaction: (work) =>
      serializeWrites(db, ["transaction"], async () => {
        const draft = structuredClone({
          launches: db.launches,
          artifacts: db.artifacts,
          uploadSessions: db.uploadSessions,
          uploadJobs: db.uploadJobs,
          projects: db.projects
        });
        const repositories = createMemoryLaunchRepositories(draft);
        let importing = false;
        const value = await work({
          ...db.repositories,
          ...repositories,
          projects: {
            ...db.repositories.projects,
            async save(project) {
              draft.projects.set(project.id, project);
            }
          },
          artifacts: {
            ...repositories.artifacts,
            async saveMany(records) {
              importing = true;
              await repositories.artifacts.saveMany(records);
              if (controls.fault === "artifacts") throw new Error("forced metadata failure");
            }
          },
          uploadSessions: {
            ...repositories.uploadSessions,
            async save(session) {
              await repositories.uploadSessions.save(session);
              if (controls.fault === "session") throw new Error("forced session failure");
            }
          }
        });
        if (importing) {
          await controls.beforeCommit?.();
          if (controls.fault === "rollback") throw new Error("rolled back");
        }
        for (const [name, values] of Object.entries(draft)) {
          const target: Map<string, unknown> = db[name as keyof typeof draft];
          target.clear();
          for (const [key, item] of values) target.set(key, item);
        }
        if (importing && controls.fault === "lostReply") throw new Error("COMMIT reply lost");
        return value;
      })
  };
  const restart = async () => {
    const restored = await hydratePostgresAppStore(persistence);
    restored.artifactObjects = db.artifactObjects;
    return restored;
  };
  const api = await uploadHarness(await restart());
  const queue = async (files: ReturnType<typeof batch>) => {
    const sessionId = await api.open({
      files: files.map(({ path }) => ({ path, totalChunks: 2 }))
    });
    for (const file of files) {
      expect((await api.put(sessionId, 0, file.content.slice(0, 3), file.path)).statusCode).toBe(
        200
      );
      expect((await api.put(sessionId, 1, file.content.slice(3), file.path)).statusCode).toBe(200);
    }
    expect((await api.post(sessionId, "complete")).statusCode).toBe(202);
    return { sessionId, jobId: api.state(sessionId).completedJobId! };
  };
  return { ...api, id, db, restart, queue, controls };
}

function batch(uuid: string, text = "shared") {
  return [
    {
      path: uuid + "-result.json",
      content: JSON.stringify({
        uuid,
        name: "test",
        status: "passed",
        attachments: [{ name: "log", type: "text/plain", source: "log-attachment.txt" }]
      })
    },
    { path: "log-attachment.txt", content: text }
  ];
}

afterEach(() => vi.restoreAllMocks());

describe("committing upload imports", () => {
  it("keeps the queued input and no ghost rows after rollback, then imports exactly once after restart", async () => {
    const { id, store, controls, queue, post, restart } = await fixture();
    const files = batch("rollback");
    const { jobId, sessionId } = await queue(files);
    controls.fault = "artifacts";
    const failed = await post(jobId, "process");
    expect(failed.statusCode).toBe(409);
    expect(failed.json()).toMatchObject({ retryable: true, job: { status: "queued" } });
    delete controls.fault;
    const restarted = await restart();
    for (const state of [store, restarted]) {
      expect(state.launches.get(id)?.results).toEqual([]);
      expect(state.artifacts.size).toBe(0);
      expect(state.uploadJobs.get(jobId)).toMatchObject({ status: "queued", importedResults: 0 });
      const session = state.uploadSessions.get(sessionId)!;
      expect(session.cleanup).toBeUndefined();
      for (const file of files) {
        const bytes = await assembleFile(session.files.get(file.path)!, state.artifactObjects);
        expect(bytes.toString()).toBe(file.content);
        const key = prepareArtifact({ launchId: id, ...file }).storageKey;
        expect(await state.artifactObjects.headObject(key)).toBeUndefined();
      }
    }
    const resumed = await uploadHarness(restarted);
    const reply = await resumed.post(jobId, "process");
    expect(reply.statusCode).toBe(200);
    expect(reply.json().job).toMatchObject({
      importedResults: 1,
      duplicateResults: 0,
      storedArtifacts: 2
    });
    expect((await post(jobId, "process")).json().idempotent).toBe(true);
    for (const state of [store, restarted, await restart()]) {
      expect(state.launches.get(id)?.results.map((result) => result.uuid)).toEqual(["rollback"]);
      expect(state.artifacts.size).toBe(2);
      expect(state.uploadSessions.get(sessionId)?.cleanup?.chunksClearedAt).toBeDefined();
      for (const descriptor of state.artifacts.values()) {
        const object = await state.artifactObjects.getObject(descriptor.storageKey);
        expect(object?.body.toString()).toBe(
          files.find((file) => file.path === descriptor.path)?.content
        );
      }
    }
  });

  it("publishes no provisional result, metadata, executor or job when a synchronous upload is blocked", async () => {
    const { id, store, controls, db, launch, app } = await fixture();
    const writing = gate();
    const resume = gate();
    controls.beforeCommit = async () => {
      writing.open();
      await resume.wait;
    };
    const files = [...batch("first"), { path: "executor.json", content: '{"name":"runner"}' }];
    const first = importFiles(store, id, files);
    await writing.wait;
    try {
      for (const source of [db, store]) {
        const current = source.launches.get(id) as Launch;
        expect(current.results).toEqual([]);
        expect(current.resultSources).toBeUndefined();
        expect(current.executor).toBeUndefined();
        expect(source.artifacts.size + source.uploadJobs.size).toBe(0);
      }
    } finally {
      resume.open();
    }
    const duplicate = importFiles(store, id, batch("first"));
    const second = importFiles(store, id, batch("second"));
    const close = app.inject({ method: "POST", url: `/api/v1/launches/${id}/close` });
    const replies = await Promise.all([first, duplicate, second, close]);
    expect(replies[0].job.importedResults).toBe(1);
    expect(replies[1].job.duplicateResults).toBe(1);
    expect(replies[2].job.importedResults).toBe(1);
    expect(replies[3].statusCode).toBe(200);
    expect(launch.results.map((result) => result.uuid)).toEqual(["first", "second"]);
    expect((launch as Launch).executor?.name).toBe("runner");
    expect(store.artifacts.size).toBe(4);
    expect(store.testCases.size).toBeGreaterThan(0);
  });

  it("serializes stale processes against the same launch and records only one winning result", async () => {
    const { id, store, restart } = await fixture();
    const other = await restart();
    const replies = await Promise.all([store, other].map((s) => importFiles(s, id, batch("same"))));
    expect(replies.map((reply) => reply.job.importedResults).sort()).toEqual([0, 1]);
    expect(replies.map((reply) => reply.job.duplicateResults).sort()).toEqual([0, 1]);
    for (const api of [store, other, await restart()]) {
      expect(api.launches.get(id)?.results).toHaveLength(1);
      expect(api.artifacts.size).toBe(2);
    }
  });

  it("never deletes objects another process adopted while the first import was rolling back", async () => {
    const { id, store, controls, restart } = await fixture();
    const other = await restart();
    const beforeRollback = gate();
    const resume = gate();
    controls.beforeCommit = async () => {
      delete controls.beforeCommit;
      beforeRollback.open();
      await resume.wait;
      throw new Error("first import rolled back");
    };
    const remove = vi.spyOn(store.artifactObjects, "deleteObjects");
    const failed = importFiles(store, id, batch("shared"));
    await beforeRollback.wait;
    const second = importFiles(other, id, batch("shared"));
    await setImmediate();
    resume.open();
    await expect(failed).rejects.toThrow("first import rolled back");
    expect((await second).job.importedResults).toBe(1);
    expect(remove).not.toHaveBeenCalled();
    const restored = await restart();
    expect(restored.artifacts.size).toBe(2);
    for (const artifact of restored.artifacts.values()) {
      expect(await restored.artifactObjects.headObject(artifact.storageKey)).toBeDefined();
    }
  });

  it("preserves both possible outcomes during an outage after COMMIT until the next process request", async () => {
    const { id, store, controls, queue, post, state } = await fixture();
    const { sessionId, jobId } = await queue(batch("uncertain"));
    const tx = store.transaction;
    const find = store.repositories.uploadJobs.findById;
    const offline = async () => {
      throw new Error("database unavailable");
    };
    controls.fault = "lostReply";
    controls.beforeCommit = async () => {
      store.transaction = offline;
      store.repositories.uploadJobs.findById = offline;
    };
    const remove = vi.spyOn(store.artifactObjects, "deleteObjects");
    expect((await post(jobId, "process")).statusCode).toBe(409);
    expect(remove).not.toHaveBeenCalled();
    expect(store.launches.get(id)?.results).toEqual([]);
    expect(store.artifacts.size).toBe(0);
    expect(state(sessionId).cleanup).toBeUndefined();
    expect(store.uploadJobs.get(jobId)?.status).toBe("queued");
    store.transaction = tx;
    store.repositories.uploadJobs.findById = find;
    delete controls.fault;
    delete controls.beforeCommit;
    const recovered = await post(jobId, "process");
    expect(recovered.json()).toMatchObject({ idempotent: true, job: { importedResults: 1 } });
    expect(store.launches.get(id)?.results).toHaveLength(1);
    expect(state(sessionId).cleanup?.chunksClearedAt).toBeDefined();
    expect(store.artifacts.size).toBe(2);
    for (const artifact of store.artifacts.values()) {
      expect(await store.artifactObjects.getObject(artifact.storageKey)).toBeDefined();
    }
  });

  it("defers a failed cleanup marker without downgrading an acknowledged import", async () => {
    const { queue, post, state, controls, restart } = await fixture();
    const { sessionId, jobId } = await queue(batch("cleanup"));
    controls.fault = "session";
    const completed = await post(jobId, "process");
    expect(completed.statusCode).toBe(200);
    expect(completed.json().job.status).toBe("completed");
    expect(state(sessionId).cleanup).toBeUndefined();
    const restored = await restart();
    expect(restored.uploadJobs.get(jobId)?.status).toBe("completed");
    expect(
      restored.uploadSessions.get(sessionId)?.files.get("cleanup-result.json")?.chunks.size
    ).toBe(2);
    delete controls.fault;
    expect((await post(jobId, "process")).json().idempotent).toBe(true);
    expect(state(sessionId).cleanup?.chunksClearedAt).toBeDefined();
  });

  it("keeps the original lease on failure and reconciles a committed job when its reply is lost", async () => {
    const { id, queue, app, controls, store, restart } = await fixture();
    const { jobId, sessionId } = await queue(batch("lease"));
    const claim = await app.inject({
      method: "POST",
      url: "/api/v1/uploads/jobs/claim",
      payload: { workerId: "owner" }
    });
    const token = claim.json().items[0].claim.token as string;
    const process = (claimToken: string) =>
      app.inject({
        method: "POST",
        url: `/api/v1/uploads/${jobId}/process`,
        payload: { claimToken }
      });
    controls.fault = "rollback";
    const failed = await process(token);
    expect(failed.statusCode).toBe(409);
    expect(failed.body).not.toContain(token);
    expect(store.uploadSessions.get(sessionId)?.cleanup).toBeUndefined();
    expect(store.uploadJobs.get(jobId)?.lease?.claimToken).toBe(token);
    expect((await process("other")).statusCode).toBe(409);
    controls.fault = "lostReply";
    const committed = await process(token);
    expect(committed.statusCode).toBe(200);
    expect(committed.json().job).toMatchObject({ status: "completed", importedResults: 1 });
    expect((await process(token)).json().idempotent).toBe(true);
    for (const state of [store, await restart()]) {
      expect(state.launches.get(id)?.results).toHaveLength(1);
      expect(state.uploadSessions.get(sessionId)?.cleanup?.chunksClearedAt).toBeDefined();
      for (const { storageKey } of state.artifacts.values()) {
        expect(await state.artifactObjects.getObject(storageKey)).toBeDefined();
      }
    }
  });

  it("preserves previously committed objects during a partial object storage failure", async () => {
    const { id, store, queue, post, restart } = await fixture();
    await importFiles(store, id, batch("original"));
    const files = [...batch("later"), { path: "empty-attachment.txt", content: "other" }];
    const { jobId, sessionId } = await queue(files);
    const put = store.artifactObjects.putObject;
    const spy = vi.spyOn(store.artifactObjects, "putObject").mockImplementation(async (object) => {
      const saved = await put(object);
      if (object.body.toString() === "other") throw new Error("object timeout");
      return saved;
    });
    expect((await post(jobId, "process")).statusCode).toBe(409);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
    for (const state of [store, await restart()]) {
      expect(state.launches.get(id)?.results).toHaveLength(1);
      expect(state.artifacts.size).toBe(2);
      expect(state.uploadSessions.get(sessionId)?.cleanup).toBeUndefined();
      for (const file of files) {
        const key = prepareArtifact({ launchId: id, ...file }).storageKey;
        const object = await state.artifactObjects.getObject(key);
        expect(object?.body.toString()).toBe(file.content === "shared" ? "shared" : undefined);
      }
    }
    expect((await post(jobId, "process")).json().job.importedResults).toBe(1);
    expect((await restart()).artifacts.size).toBe(4);
  });

  it("commits allurectl session counters and new one-shot launches with the import", async () => {
    const { store, app, id, controls, restart } = await fixture();
    const opened = await app.inject({
      method: "POST",
      url: "/api/rs/session",
      payload: { launchId: id }
    });
    const sessionId = opened.json().sessionId as string;
    const file = (uuid: string) =>
      app.inject({
        method: "POST",
        url: `/api/rs/session/${sessionId}/file`,
        payload: { files: batch(uuid) }
      });
    controls.fault = "session";
    expect((await file("ctl")).statusCode).toBe(500);
    controls.fault = "artifacts";
    const oneShot = () =>
      app.inject({
        method: "POST",
        url: "/api/rs/import/another",
        payload: { files: batch("one-shot") }
      });
    expect((await oneShot()).statusCode).toBe(500);
    for (const state of [store, await restart()]) {
      expect(state.projects.has("another")).toBe(false);
      expect(state.launches.size).toBe(1);
      expect(state.launches.get(id)?.results).toEqual([]);
      expect(state.artifacts.size + state.uploadJobs.size).toBe(0);
      expect(state.uploadSessions.get(sessionId)?.files.size).toBe(0);
    }
    delete controls.fault;
    const responses = await Promise.all([file("ctl"), file("parallel"), oneShot()]);
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(response.json().upload.importedResults).toBe(1);
    }
    for (const state of [store, await restart()]) {
      expect(state.launches.size).toBe(2);
      expect(state.launches.get(id)?.results).toHaveLength(2);
      expect(state.uploadSessions.get(sessionId)?.files.size).toBe(3);
    }
  });

  it("restores the original descriptors, sources and job counters if a file snapshot cannot be flushed", async () => {
    const store = createAppStore();
    store.driver = "file";
    const { launch, open, put, post, state } = await uploadHarness(store);
    const file = batch("snapshot")[0]!;
    const id = await open({ path: file.path, totalChunks: 1 });
    expect((await put(id, 0, file.content)).statusCode).toBe(200);
    expect((await post(id, "complete")).statusCode).toBe(202);
    const jobId = state(id).completedJobId!;
    const original = structuredClone(store.uploadJobs.get(jobId));
    store.flushPersistence = () => {
      throw new Error("snapshot failure");
    };
    expect((await post(jobId, "process")).statusCode).toBe(409);
    expect(store.uploadJobs.get(jobId)).toEqual(original);
    expect(launch.results).toEqual([]);
    expect((launch as Launch).resultSources).toBeUndefined();
    expect(store.artifacts.size).toBe(0);
    const key = prepareArtifact({ launchId: launch.id, ...file }).storageKey;
    expect(await store.artifactObjects.headObject(key)).toBeUndefined();
    expect(state(id).files.get(file.path)?.chunks.size).toBe(1);
    delete store.flushPersistence;
    expect((await post(jobId, "process")).json().job).toMatchObject({
      importedResults: 1,
      storedArtifacts: 1
    });
  });

  it("checks duplicate detection and artifact visibility after every generated import (seed 0x8197)", async () => {
    const { store, id, controls, db } = await fixture();
    let seed = 0x8197;
    const next = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    const committed = new Set<string>();
    const objects = new Map<string, string>();
    let jobs = 0;
    for (let step = 0; step < 48; step++) {
      const label = `step ${step}`;
      const uuid = `case-${next(8)}`;
      const files = batch(uuid, ["", "shared", "лог", "🏁"][next(4)]!);
      const fault = (["artifacts", "rollback", "lostReply"] as const)[next(6)];
      if (fault) controls.fault = fault;
      else delete controls.fault;
      const request = importFiles(store, id, files);
      if (fault === "artifacts" || fault === "rollback") {
        await expect(request, label).rejects.toThrow();
      } else {
        const result = await request;
        const duplicate = Number(committed.has(uuid));
        expect(result.job, label).toMatchObject({
          importedResults: 1 - duplicate,
          duplicateResults: duplicate
        });
        committed.add(uuid);
        jobs++;
        for (const file of files)
          objects.set(prepareArtifact({ launchId: id, ...file }).storageKey, file.content);
      }
      for (const state of [store, db]) {
        const uuids = state.launches.get(id)!.results.map((item) => item.uuid);
        expect(uuids, label).toEqual([...committed]);
        expect(state.uploadJobs.size, label).toBe(jobs);
        expect(state.artifacts.size, label).toBe(objects.size);
      }
      for (const file of files) {
        const key = prepareArtifact({ launchId: id, ...file }).storageKey;
        const object = await store.artifactObjects.getObject(key);
        expect(object?.body.toString(), label).toBe(objects.get(key));
      }
    }
  });
});

it("renews slow imports and rejects a late writer after the claim passed to a new worker", async () => {
  for (const reassign of [false, true]) {
    const { app, queue, store, db, id } = await fixture();
    const { jobId } = await queue(batch("long"));
    const claim = async (workerId: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/api/v1/uploads/jobs/claim",
          payload: { workerId, leaseMs: 1000 }
        })
      ).json().items;
    const run = (claimToken: string) =>
      app.inject({
        method: "POST",
        url: "/api/v1/uploads/" + jobId + "/process",
        payload: { claimToken }
      });
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      const token = (await claim("first"))[0].claim.token as string;
      const read = store.artifactObjects.getObject;
      const entered = gate(),
        resume = gate();
      vi.spyOn(store.artifactObjects, "getObject").mockImplementationOnce(async (...args) => {
        entered.open();
        await resume.wait;
        return read(...args);
      });
      const inFlight = run(token).then((reply) => reply.statusCode);
      await entered.wait;
      let other: string | undefined;
      try {
        for (let i = 0; i < 5; i++) {
          await vi.advanceTimersByTimeAsync(500);
          expect(await claim("competing")).toHaveLength(0);
          expect(Date.parse(db.uploadJobs.get(jobId)!.lease!.expiresAt)).toBeGreaterThan(
            Date.now()
          );
        }
        if (reassign) {
          vi.setSystemTime(Date.now() + 2000);
          other = (await claim("second"))[0].claim.token;
          await vi.advanceTimersByTimeAsync(400);
          expect(db.uploadJobs.get(jobId)!.lease!.claimToken).toBe(other);
        }
      } finally {
        resume.open();
      }
      expect(await inFlight).toBe(reassign ? 409 : 200);
      if (other) {
        expect(db.launches.get(id)?.results).toHaveLength(0);
        expect((await run(token)).statusCode).toBe(409);
        expect((await run(other)).statusCode).toBe(200);
      }
      await vi.advanceTimersByTimeAsync(3000);
      expect(db.uploadJobs.get(jobId)?.status).toBe("completed");
      expect(db.uploadJobs.get(jobId)?.lease).toBeUndefined();
      expect(db.launches.get(id)?.results).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  }
});
