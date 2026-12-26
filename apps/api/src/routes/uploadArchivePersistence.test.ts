import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { hydratePostgresAppStore } from "../postgresAppStore.js";
import { createAppStore, type AppStore, type Launch } from "../store.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { registerLaunchLifecycleRoutes } from "./launchLifecycleRoutes.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { registerUploadArchiveReplayRoutes } from "./uploadArchiveReplayRoutes.js";
import { registerUploadArchiveRoutes } from "./uploadArchiveRoutes.js";
import { registerUploadIngestionRoutes } from "./uploadIngestionRoutes.js";

async function temporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), "testhistory-archive-intake-"));
  onTestFinished(() => rm(directory, { force: true, recursive: true }));
  return directory;
}

function seed(store: AppStore) {
  ensureAllureCtlProject(store, "manifest-project");
  return createAllureCtlLaunch(store, "manifest-project", {}).id;
}

async function start(store: AppStore, launchId: string) {
  const app = Fastify();
  await registerUploadIngestionRoutes(app, store);
  await registerUploadArchiveRoutes(app, store);
  await registerUploadArchiveReplayRoutes(app, store);
  registerLaunchLifecycleRoutes(app, store);
  await app.ready();
  const stop = async () => {
    await app.close();
    await store.closePersistence?.();
  };
  onTestFinished(stop);
  const base = "/api/v1/launches/" + launchId;
  const get = async (url: string) => {
    const response = await app.inject({ url });
    expect(response.statusCode, url).toBe(200);
    return response.json();
  };
  const post = (url: string, payload: Record<string, unknown> = {}) =>
    app.inject({ method: "POST", url, payload });
  const manifest = async (size: number) => {
    const intake = await post(base + "/uploads/archive", {
      archiveName: "private-folder/upload.zip",
      entries: [
        { path: "test-result.json", size, content: "private-bytes" },
        { path: "log-attachment.txt", size: 2 },
        "ignored.bin"
      ]
    });
    expect(intake.statusCode).toBe(202);
    expect(intake.body).not.toMatch(/private-folder|private-bytes/);
    expect(intake.json().job).not.toHaveProperty("source");
    const id = intake.json().job.id as string;
    const saved = await store.repositories.uploadJobs.findById(id);
    expect(saved).toMatchObject({
      status: "queued",
      source: {
        mode: "archive-manifest-intake",
        payloadAvailable: false,
        archive: {
          name: "upload.zip",
          totalEntries: 3,
          supportedFiles: 2,
          attachmentFiles: 1,
          ignoredFiles: 1,
          totalUncompressedBytes: size + 2,
          storesArchivePayload: false
        }
      }
    });
    expect(JSON.stringify(saved)).not.toMatch(/private-folder|private-bytes|test-result.json/);
    return id;
  };
  return { app, store, base, stop, get, post, manifest };
}

describe("archive manifests outside the ingestion queue", () => {
  it.each(["memory", "file", "postgres"])(
    "keeps the synthetic archive status without blocking an otherwise empty %s launch",
    async (driver) => {
      const directory = await temporaryDirectory();
      const file = join(directory, "store.json");
      const source = driver === "file" ? createFileBackedAppStore(file) : createAppStore();
      const launch = seed(source);
      const load = () => hydratePostgresAppStore(source, { TESTHISTORY_ARTIFACT_DIR: directory });
      let api = await start(driver === "postgres" ? await load() : source, launch);
      const write = vi.spyOn(api.store.artifactObjects, "putObject");
      const id = await api.manifest(0);
      expect(write).not.toHaveBeenCalled();
      const detail = "/api/v1/uploads/" + id + "/archive/status";
      const status = await api.get(detail);
      expect(status).toMatchObject({
        status: "queued",
        archive: { name: "upload.zip", storesArchivePayload: false },
        worker: { payloadsAvailable: false },
        diagnostics: { items: [{ code: "archive.worker.in_progress" }] }
      });
      if (driver !== "memory") {
        await api.stop();
        api = await start(
          driver === "postgres" ? await load() : createFileBackedAppStore(file),
          launch
        );
      }
      expect(await api.get(detail)).toEqual(status);
      expect((await api.get("/api/v1/uploads/" + id)).source).toBeUndefined();
      expect((await api.get("/api/v1/uploads/" + id + "/status")).job.archive).toBeUndefined();
      expect((await api.post("/api/v1/uploads/" + id + "/process")).statusCode).toBe(409);
      expect((await api.post("/api/v1/uploads/jobs/claim")).json().items).toEqual([]);
      expect((await api.get("/api/v1/uploads/jobs")).items).toEqual([]);
      expect(await api.get("/api/v1/ingestion/readiness")).toMatchObject({
        totals: { jobs: 0, queuedJobs: 0, receivedFiles: 0 },
        queue: { queue: { status: "idle", depth: 0, inFlight: 0 } }
      });
      const close = await api.post(api.base + "/close");
      expect(close.statusCode).toBe(200);
      expect(close.json()).toMatchObject({
        status: "closed",
        processingSummary: { uploadJobs: { total: 0, queued: 0 } },
        closePipeline: { pendingUploads: [] }
      });
      expect(await api.get(api.base + "/ingestion/status")).toMatchObject({
        progress: { percent: 100 },
        totals: { jobs: 0, processingJobs: 0 }
      });
      expect(await api.get(detail)).toEqual(status);
      expect(
        (await api.post(api.base + "/uploads/archive", { entries: ["late-result.json"] }))
          .statusCode
      ).toBe(409);
    }
  );

  it("preserves each real blocker through generated manifest submissions, claims and restarts", async () => {
    const source = createAppStore();
    const launchId = seed(source);
    const env = { TESTHISTORY_ARTIFACT_DIR: await temporaryDirectory() };
    const restart = async () => start(await hydratePostgresAppStore(source, env), launchId);
    let api = await restart();
    const { base } = api;
    const opened = await api.post(base + "/uploads/chunked", {
      path: "one-result.json",
      totalChunks: 1
    });
    expect(opened.statusCode).toBe(201);
    const sessionId = opened.json().id as string;
    const session = "/api/v1/uploads/" + sessionId;
    let seedValue = 0x3271ab6f;
    const next = () => (seedValue = (Math.imul(seedValue, 1664525) + 1013904223) >>> 0);
    let count = 0;
    let jobId = "";
    let claimToken = "";
    for (const phase of ["open", "queued", "processing", "completed"]) {
      if (phase === "queued") {
        const put = await api.app.inject({
          method: "PUT",
          url: session + "/chunks/0",
          payload: { content: JSON.stringify({ uuid: "real", name: "real", status: "passed" }) }
        });
        expect(put.statusCode).toBe(200);
        jobId = (await api.post(session + "/complete")).json().job.id;
      } else if (phase === "processing") {
        const claim = (await api.post("/api/v1/uploads/jobs/claim")).json();
        expect(claim.items).toMatchObject([{ job: { id: jobId } }]);
        claimToken = claim.items[0].claim.token;
      } else if (phase === "completed") {
        const process = await api.post("/api/v1/uploads/" + jobId + "/process", { claimToken });
        expect(process.json().job).toMatchObject({ status: "completed", importedResults: 1 });
      }
      const depth = Number(phase === "queued");
      const inFlight = Number(phase === "processing");
      const jobs = Number(phase !== "open");
      const submissions = 1 + (next() % 3);
      for (let i = 0; i < submissions; i++) {
        await api.manifest(next() % 4096);
        count++;
        if (next() % 2 || i === submissions - 1) {
          await api.stop();
          api = await restart();
        }
        expect((await api.get(base + "/uploads/archive/status")).summary).toMatchObject({
          total: count,
          queued: count
        });
        const queued = await api.get("/api/v1/uploads/jobs");
        expect(queued.items).toHaveLength(jobs);
        expect(queued.queue.queue).toMatchObject({ depth, inFlight });
        expect((await api.get("/api/v1/ingestion/readiness")).totals).toMatchObject({
          jobs,
          queuedJobs: depth,
          processingJobs: inFlight,
          receivedFiles: jobs
        });
        expect((await api.get(base + "/ingestion/status")).totals).toMatchObject({
          jobs,
          processingJobs: depth + inFlight,
          openSessions: 1 - jobs
        });
      }
      const close = await api.post(base + "/close");
      expect(close.statusCode, phase).toBe(phase === "completed" ? 200 : 409);
      const pending = phase === "completed" ? [] : [{ id: jobId || sessionId, status: phase }];
      expect(close.json().closePipeline.pendingUploads).toMatchObject(pending);
      await api.stop();
      api = await restart();
      const pipeline = (api.store.launches.get(launchId) as Launch).closePipeline!;
      expect(pipeline.pendingUploads).toMatchObject(pending);
      expect(pipeline.summary.uploadJobs).toMatchObject({
        total: jobs,
        queued: depth,
        processing: inFlight
      });
    }
  });

  it.each(["queued", "processing"] as const)(
    "keeps a legacy %s job with no source as a blocker",
    async (status) => {
      const source = createAppStore();
      const launchId = seed(source);
      const timestamp = new Date().toISOString();
      source.uploadJobs.set("legacy", {
        id: "legacy",
        status,
        launchId,
        createdAt: timestamp,
        updatedAt: timestamp,
        errors: [],
        receivedFiles: 0,
        importedResults: 0,
        duplicateResults: 0,
        storedArtifacts: 0
      });
      const api = await start(await hydratePostgresAppStore(source, {}), launchId);
      const manifest = await api.manifest(10);
      const close = await api.post(api.base + "/close");
      expect(close.statusCode).toBe(409);
      expect(close.json().closePipeline.pendingUploads).toMatchObject([{ id: "legacy", status }]);
      expect((await api.get("/api/v1/uploads/jobs")).items).toMatchObject([
        { job: { id: "legacy" } }
      ]);
      // A previous close attempt may have included the diagnostic ID.
      const previous = (source.launches.get(launchId) as Launch).closePipeline!;
      previous.pendingUploads.push({ id: manifest, kind: "job", status: "queued" });
      const restarted = await hydratePostgresAppStore(source, {});
      expect(
        (restarted.launches.get(launchId) as Launch).closePipeline?.pendingUploads
      ).toMatchObject([{ id: "legacy", status }]);
    }
  );
});
