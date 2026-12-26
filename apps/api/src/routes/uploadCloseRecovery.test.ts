import { copyFileSync, mkdirSync, mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestHistoryPersistence } from "@testhistory/domain";
import { describe, expect, it } from "vitest";
import { createMemoryLaunchRepositories } from "../memoryLaunchRepositories.js";
import { createMemoryCaseRepositories } from "../memoryTestManagementRepositories.js";
import { hydratePostgresAppStore } from "../postgresAppStore.js";
import { serializeWrites } from "../serializeWrites.js";
import { createAppStore, type AppStore, type Launch } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { saveTestCase } from "../testManagement/casePersistence.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { importFiles } from "./uploadCore.js";
import { gate, uploadHarness } from "./uploadSessionTestHelpers.js";

type Fault = "rollback" | "lost" | "offline";
const projectId = "test-upload-session";

// Keep durable records separate from the live API, including history. Only
// completed transactions change the database. A lost reply can also coincide
// with an outage that prevents the immediate verification read.
async function databaseFixture() {
  const db = createAppStore();
  ensureAllureCtlProject(db, projectId);
  const { id } = createAllureCtlLaunch(db, projectId, {});
  const controls: { fault?: Fault; pause?: () => Promise<void>; offline?: boolean } = {};
  const persistence: TestHistoryPersistence = {
    health: db.health,
    repositories: {
      ...db.repositories,
      testCases: {
        ...db.repositories.testCases,
        async findById(projectId, id) {
          if (controls.offline) throw new Error("unavailable");
          return db.repositories.testCases.findById(projectId, id);
        }
      },
      launches: {
        ...db.repositories.launches,
        async findById(id, options) {
          if (controls.offline) throw new Error("unavailable");
          return db.repositories.launches.findById(id, options);
        }
      }
    },
    transaction: (work) =>
      serializeWrites(db, ["tx"], async () => {
        if (controls.offline) throw new Error("unavailable");
        const draft = structuredClone({
          launches: db.launches,
          projects: db.projects,
          testCases: db.testCases,
          uploadSessions: db.uploadSessions,
          uploadJobs: db.uploadJobs,
          artifacts: db.artifacts
        });
        const value = await work({
          ...db.repositories,
          ...createMemoryLaunchRepositories(draft),
          ...createMemoryCaseRepositories(draft),
          projects: {
            ...db.repositories.projects,
            async save(project, options) {
              if (!options?.insertOnly || !draft.projects.has(project.id))
                draft.projects.set(project.id, project);
            }
          }
        });
        const { fault, pause } = controls;
        delete controls.fault;
        delete controls.pause;
        if (pause) await pause();
        if (fault === "rollback") throw new Error("rolled back");
        for (const [name, values] of Object.entries(draft)) {
          const target: Map<string, unknown> = db[name as keyof typeof draft];
          target.clear();
          for (const [key, record] of values) target.set(key, record);
        }
        if (fault === "offline") controls.offline = true;
        if (fault) throw new Error("COMMIT reply lost");
        return value;
      })
  };
  const restart = async () => {
    const restored = await hydratePostgresAppStore(persistence);
    restored.artifactObjects = db.artifactObjects;
    return restored;
  };
  const api = await uploadHarness(await restart());
  const send = (url: string, payload?: Record<string, unknown>) =>
    api.app.inject({ method: "POST", url, ...(payload ? { payload } : {}) });
  return { ...api, db, restart, controls, send, close: () => send(`/api/v1/launches/${id}/close`) };
}

function result(index: number) {
  return {
    path: `case-${index}-result.json`,
    content: JSON.stringify({
      uuid: `result-${index}`,
      name: "test",
      testCaseId: "case",
      status: "passed"
    })
  };
}

function checkHistory(store: AppStore, launchId: string, count: number) {
  expect(store.launches.get(launchId)).toMatchObject({
    status: "closed",
    closePipeline: {
      summary: {
        totalResults: count,
        counters: { passed: count },
        uploadJobs: { total: 1, completed: 1, importedResults: count }
      }
    }
  });
  const attempts = store.testCases.get("case")!.historyVersions;
  expect(attempts.map((entry) => entry.launchId)).toEqual(Array(count).fill(launchId));
  expect(new Set(attempts.map((entry) => entry.resultUuid)).size).toBe(count);
}

describe("publication of upload jobs and launch history", () => {
  it.each([1, 3])(
    "recovers manual edits before closing a launch with %i attempts",
    async (count) => {
      const api = await databaseFixture();
      try {
        const { store, launch, controls } = api;
        await importFiles(
          store,
          launch.id,
          Array.from({ length: count }, (_, n) => result(n))
        );
        const record = newTestCaseRecord(projectId, "case", { name: "Manual title" });
        record.tags = ["critical"];
        record.editedFields = ["name", "tags"];
        controls.fault = "offline";
        await expect(saveTestCase(store, record, undefined, api.app.log, "editor")).rejects.toThrow(
          "Cannot save"
        );
        expect(store.unconfirmedCaseProjects.get("case")).toBe(projectId);
        expect((await api.close()).statusCode).toBe(500);
        expect(api.db.launches.get(launch.id)?.status).toBe("open");
        delete controls.offline;
        expect((await api.close()).statusCode).toBe(200);
        expect((await api.close()).statusCode).toBe(200);
        const restored = await api.restart();
        // The summary is computed when hydrating the stored launch.
        checkHistory(store, launch.id, count);
        checkHistory(restored, launch.id, count);
        expect(api.db.launches.get(launch.id)).toMatchObject({
          status: "closed",
          closePipeline: { processedTestCases: count }
        });
        expect(api.db.launches.get(launch.id)?.results).toHaveLength(count);
        expect([...api.db.uploadJobs.values()]).toMatchObject([
          { status: "completed", importedResults: count }
        ]);
        for (const state of [store, api.db, restored]) {
          expect(state.testCases.get("case")?.historyVersions).toHaveLength(count);
          expect(state.testCases.get("case")).toMatchObject({
            name: "Manual title",
            tags: ["critical"],
            editedFields: ["name", "tags"]
          });
          expect(state.unconfirmedCaseProjects.size).toBe(0);
        }
      } finally {
        await api.app.close();
      }
    }
  );

  it.each(["confirm", "session", "claim", "process", "close", "restart"] as const)(
    "recovers one durable job after losing complete via %s",
    async (recovery) => {
      const api = await databaseFixture();
      const file = result(1);
      const id = await api.open({ path: file.path, totalChunks: 1 });
      expect((await api.put(id, 0, file.content)).statusCode).toBe(200);
      api.controls.fault = "rollback";
      expect((await api.post(id, "complete")).statusCode).toBe(500);
      expect(api.db.uploadJobs.size + api.store.uploadJobs.size).toBe(0);
      expect(api.state(id).status).toBe("open");
      api.controls.fault = recovery === "confirm" ? "lost" : "offline";
      const reply = await api.post(id, "complete");
      expect(reply.statusCode).toBe(recovery === "confirm" ? 202 : 500);
      delete api.controls.offline;
      const job = api.db.uploadSessions.get(id)!.completedJobId!;
      expect([...api.db.uploadJobs.keys()]).toEqual([job]);
      if (recovery === "confirm") expect(reply.json().job.id).toBe(job);
      else expect(api.store.uploadJobs.size).toBe(0);

      const active = recovery === "restart" ? await uploadHarness(await api.restart()) : api;
      if (recovery === "session") {
        const status = await api.app.inject({ url: `/api/v1/uploads/${id}/status` });
        expect(status.json().job.id).toBe(job);
      }
      if (recovery === "close") {
        const close = await api.close();
        expect(close.statusCode).toBe(409);
        expect(close.json().closePipeline.pendingUploads).toMatchObject([{ kind: "job", id: job }]);
      }
      let token: string | undefined;
      if (recovery === "claim") {
        const claim = await api.send("/api/v1/uploads/jobs/claim", { workerId: "worker" });
        token = claim.json().items[0].claim.token;
        expect(api.store.uploadJobs.get(job)?.lease?.claimToken).toBe(token);
      }
      if (recovery !== "process") expect(active.store.uploadJobs.has(job)).toBe(true);
      const process = await active.app.inject({
        method: "POST",
        url: `/api/v1/uploads/${job}/process`,
        payload: { claimToken: token }
      });
      expect(process.statusCode).toBe(200);
      expect(process.json().job.importedResults).toBe(1);
      expect((await active.post(id, "complete")).statusCode).toBe(409);
      expect((await active.post(job, "process")).json().idempotent).toBe(true);
      expect(active.state(id).cleanup?.chunksClearedAt).toBeDefined();
      expect([...api.db.uploadJobs.keys()]).toEqual([job]);
      expect((await api.close()).statusCode).toBe(200);
      for (const store of [api.store, await api.restart()]) checkHistory(store, api.launch.id, 1);
    }
  );

  it("publishes no provisional sessions or launches, and orders opening against closing", async () => {
    const api = await databaseFixture();
    const base = `/api/v1/launches/${api.launch.id}`;
    for (const [url, body] of [
      [base + "/uploads/chunked", { path: "file", totalChunks: 1 }],
      ["/api/rs/launch", { projectId: "new" }],
      ["/api/rs/session", { projectId: "new" }],
      ["/api/rs/session", { launchId: api.launch.id }]
    ] as const) {
      const started = gate(),
        resume = gate();
      api.controls.pause = async () => {
        started.open();
        await resume.wait;
      };
      api.controls.fault = "rollback";
      const request = api.send(url, body).then((response) => response);
      await started.wait;
      try {
        expect(api.store.uploadSessions.size).toBe(0);
        expect(api.store.projects.has("new")).toBe(false);
        expect(api.store.launches.size).toBe(1);
      } finally {
        resume.open();
      }
      expect((await request).statusCode).toBe(500);
      for (const state of [api.store, await api.restart()]) {
        expect(state.uploadSessions.size).toBe(0);
        expect(state.projects.has("new")).toBe(false);
        expect(state.launches.size).toBe(1);
      }
    }
    const started = gate(),
      resume = gate();
    api.controls.pause = async () => {
      started.open();
      await resume.wait;
    };
    api.controls.fault = "lost";
    const opening = api
      .send("/api/rs/session", { launchId: api.launch.id })
      .then((response) => response);
    await started.wait;
    const close = api.close().then((response) => response);
    resume.open();
    const created = await opening;
    expect(created.statusCode).toBe(201);
    expect((await close).statusCode).toBe(409);
    expect((await api.send(`/api/rs/session/${created.json().id}/close`)).statusCode).toBe(200);
    expect((await api.send("/api/rs/session", { launchId: api.launch.id })).statusCode).toBe(409);
  });

  it.each(["native", "allure", "session"] as const)(
    "keeps %s close, session and case history atomic across generated failures and retries",
    async (mode) => {
      for (const [index, fault] of (["rollback", "lost", "offline"] as const).entries()) {
        const api = await databaseFixture();
        const { launch, store, controls, send, restart } = api;
        const count = index + 1;
        const files = Array.from({ length: count }, (_, n) => result(n));
        let url =
          mode === "native"
            ? `/api/v1/launches/${launch.id}/close`
            : `/api/rs/launch/${launch.id}/close`;
        let sessionId: string | undefined;
        if (mode === "session") {
          const created = await send("/api/rs/session", { launchId: launch.id });
          sessionId = created.json().id as string;
          url = `/api/rs/session/${sessionId}/close`;
          expect((await send(`/api/rs/session/${sessionId}/file`, { files })).statusCode).toBe(200);
        } else {
          await importFiles(store, launch.id, files);
        }
        const started = gate(),
          resume = gate();
        controls.pause = async () => {
          started.open();
          await resume.wait;
        };
        controls.fault = fault;
        const request = send(url).then((reply) => reply);
        await started.wait;
        try {
          for (const state of [store, api.db]) {
            expect(state.launches.get(launch.id)?.status).toBe("open");
            expect(state.testCases.size).toBe(0);
            if (sessionId) expect(state.uploadSessions.get(sessionId)?.status).toBe("open");
          }
        } finally {
          resume.open();
        }
        expect((await request).statusCode).toBe(fault === "lost" ? 200 : 500);
        delete controls.offline;
        if (fault !== "lost") {
          expect(launch.status).toBe("open");
          expect(store.testCases.size).toBe(0);
          if (sessionId) expect(api.state(sessionId).status).toBe("open");
        }
        if (fault === "offline") {
          const edited = api.db.testCases.get("case")!;
          edited.name = "User edit";
          edited.editedFields = ["name"];
        }
        const retries = await Promise.all([send(url), send(url)]);
        expect(retries.map((r) => r.statusCode)).toEqual([200, 200]);
        for (const state of [store, await restart()]) {
          checkHistory(state, launch.id, count);
          if (fault === "offline") expect(state.testCases.get("case")?.name).toBe("User edit");
          expect((state.launches.get(launch.id) as Launch).closedAt).toBe(
            (launch as Launch).closedAt
          );
          if (sessionId) expect(state.uploadSessions.get(sessionId)?.status).toBe("completed");
        }
      }
    }
  );

  it("persists an AllureCtl session close even when another upload blocks launch close", async () => {
    const api = await databaseFixture();
    const sessions = [];
    for (let n = 0; n < 2; n++) {
      const created = await api.send("/api/rs/session", { launchId: api.launch.id });
      sessions.push(created.json().id as string);
    }
    const [first, second] = sessions as [string, string];
    expect((await api.send(`/api/rs/session/${first}/close`)).statusCode).toBe(409);
    const restored = await api.restart();
    expect(restored.uploadSessions.get(first)?.status).toBe("completed");
    expect(restored.uploadSessions.get(second)?.status).toBe("open");
    expect(restored.launches.get(api.launch.id)?.status).toBe("open");
    expect(
      (restored.launches.get(api.launch.id) as Launch).closePipeline?.pendingUploads
    ).toMatchObject([{ kind: "session", id: second, status: "open" }]);
    const resumed = await uploadHarness(restored);
    const close = await resumed.app.inject({
      method: "POST",
      url: `/api/rs/session/${second}/close`
    });
    expect(close.statusCode).toBe(200);
    expect((await api.restart()).launches.get(api.launch.id)?.status).toBe("closed");
  });

  it("rolls back failed snapshot writes and persists each acknowledged operation before autosave", async () => {
    const directory = mkdtempSync(join(tmpdir(), "upload-close-"));
    const file = join(directory, "store.json"),
      probe = join(directory, "probe.json");
    const blocked = file + "." + process.pid + ".tmp";
    const store = createFileBackedAppStore(file, { autosaveMs: 60_000 });
    const api = await uploadHarness(store);
    const send = (url: string, payload: Record<string, unknown> = {}) =>
      api.app.inject({ method: "POST", url, payload });
    const snapshot = () => {
      copyFileSync(file, probe);
      const restored = createFileBackedAppStore(probe);
      restored.closePersistence?.();
      return restored;
    };
    const fail = async (url: string, payload?: Record<string, unknown>) => {
      mkdirSync(blocked);
      try {
        const reply = await send(url, payload);
        expect(reply.statusCode).toBe(500);
        expect(reply.json().message).not.toContain(directory);
      } finally {
        rmdirSync(blocked);
      }
    };
    try {
      store.flushPersistence!();
      const body = { launchId: api.launch.id };
      await fail("/api/rs/session", body);
      expect(store.uploadSessions.size).toBe(0);
      const created = await send("/api/rs/session", body);
      const id = created.json().id as string;
      expect(snapshot().uploadSessions.get(id)?.status).toBe("open");
      const file = result(1);
      const native = await api.open({ path: file.path, totalChunks: 1 });
      await api.put(native, 0, file.content);
      await fail(`/api/v1/uploads/${native}/complete`);
      expect(store.uploadJobs.size).toBe(0);
      expect(api.state(native).status).toBe("open");
      const job = (await api.post(native, "complete")).json().job.id as string;
      const claimUrl = "/api/v1/uploads/jobs/claim";
      await fail(claimUrl);
      for (const state of [store, snapshot()])
        expect(state.uploadJobs.get(job)?.status).toBe("queued");
      const token = (await send(claimUrl)).json().items[0].claim.token as string;
      expect(snapshot().uploadJobs.get(job)?.lease?.claimToken).toBe(token);
      expect((await send(`/api/v1/uploads/${job}/process`, { claimToken: token })).statusCode).toBe(
        200
      );
      const close = `/api/rs/session/${id}/close`;
      await fail(close);
      for (const state of [store, snapshot()]) {
        expect(state.uploadSessions.get(id)?.status).toBe("open");
        expect(state.launches.get(api.launch.id)?.status).toBe("open");
        expect(state.testCases.size).toBe(0);
      }
      expect((await send(close)).statusCode).toBe(200);
      for (const state of [store, snapshot()]) {
        expect(state.uploadSessions.get(id)?.status).toBe("completed");
        checkHistory(state, api.launch.id, 1);
      }
    } finally {
      await api.app.close();
      await store.closePersistence?.();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
