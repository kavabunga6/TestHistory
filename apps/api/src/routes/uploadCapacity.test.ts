import { normalizeArtifactPolicy } from "@testhistory/artifacts";
import { afterEach, expect, it, vi } from "vitest";
import { createAppStore } from "../store.js";
import { reserveUploadCapacity } from "../uploadCapacity.js";
import { deferBusyUpload } from "./uploadLease.js";
import { gate, uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("accounts for shared store wrappers, competing sessions and idempotent releases across generated schedules", () => {
  const store = createAppStore();
  const other = createAppStore();
  const policy = normalizeArtifactPolicy({
    maxUploadConcurrency: 4,
    chunkBytes: 1,
    maxArtifactBytes: 9,
    maxUploadSessionBytes: 15
  });
  const held: { size: number; release: () => void }[] = [];
  let seed = 882;
  const pick = (max: number) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max;
  for (let step = 0; step < 500; step++) {
    if (held.length && pick(3) === 0) {
      const [grant] = held.splice(pick(held.length), 1);
      grant!.release();
      grant!.release();
    } else {
      const size = [-1, 0, 1, 2, 4, 8, 14, 15, 16, NaN, Infinity, 1.1][pick(12)]!;
      const total = held.reduce((n, x) => n + x.size, 0);
      const possible =
        Number.isSafeInteger(size) && size >= 0 && total + size <= 15 && held.length < 4;
      const release = reserveUploadCapacity({ ...store }, size, policy);
      expect(Boolean(release)).toBe(possible);
      if (release) held.push({ size, release });
    }
    expect(held.reduce((n, x) => n + x.size, 0)).toBeLessThanOrEqual(15);
    expect(held.length).toBeLessThanOrEqual(4);
    const independent = reserveUploadCapacity(other, 15, policy);
    expect(independent).toBeTypeOf("function");
    independent!();
  }
  for (const item of held) item.release();
  reserveUploadCapacity(store, 15, policy)!();
});

it("preserves the queued upload on overload and on a policy change, and releases capacity on success and read failure", async () => {
  const { store, open, put, post, state, launch } = await uploadHarness();
  const content = (uuid: string) => JSON.stringify({ name: "Case", uuid, status: "passed" });
  async function queue(uuid: string) {
    const value = content(uuid);
    const id = await open({
      path: uuid + "-result.json",
      totalChunks: 1,
      totalBytes: value.length
    });
    expect((await put(id, 0, value)).statusCode).toBe(200);
    expect((await post(id, "complete")).statusCode).toBe(202);
    return { id, jobId: state(id).completedJobId! };
  }
  const first = await queue("one");
  const second = await queue("two");
  const limit = String(content("one").length);
  vi.stubEnv("UPLOAD_CHUNK_BYTES", "1");
  const mismatch = await post(first.jobId, "process");
  expect(mismatch.statusCode).toBe(409);
  expect(mismatch.json()).toMatchObject({
    code: "upload.policy.changed",
    job: { id: first.jobId, status: "queued", importedResults: 0 },
    retryable: false
  });
  expect(state(first.id).files.get("one-result.json")!.chunks.size).toBe(1);
  vi.stubEnv("UPLOAD_CHUNK_BYTES", limit);
  vi.stubEnv("ARTIFACT_MAX_BYTES", limit);
  vi.stubEnv("UPLOAD_SESSION_MAX_BYTES", limit);
  vi.stubEnv("UPLOAD_MAX_CONCURRENCY", "2");
  const started = gate(),
    finish = gate();
  const get = store.artifactObjects.getObject;
  const read = vi
    .spyOn(store.artifactObjects, "getObject")
    .mockImplementationOnce(async (...args) => {
      started.open();
      await finish.wait;
      return get(...args);
    });
  const running = post(first.jobId, "process");
  try {
    await started.wait;
    const busy = await post(second.jobId, "process");
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toMatchObject({
      code: "upload.backpressure.processing_capacity",
      job: { id: second.jobId, status: "queued", importedResults: 0 },
      retryable: true
    });
    expect(state(second.id).files.get("two-result.json")!.chunks.size).toBe(1);
    expect(store.uploadJobs.get(second.jobId)?.status).toBe("queued");
  } finally {
    finish.open();
  }
  expect((await running).statusCode).toBe(200);
  read.mockRejectedValueOnce(new Error("Transient read failure"));
  expect((await post(second.jobId, "process")).statusCode).toBe(409);
  for (let n = 0; n < 2; n++) expect((await post(second.jobId, "process")).statusCode).toBe(200);
  expect(store.launches.get(launch.id)!.results.map((r) => r.uuid)).toEqual(["one", "two"]);
});

it("only requeues the current owner on admission failure, even after a competing lease or a failed flush", async () => {
  for (const driver of ["memory", "file", "postgres"] as const) {
    const store = createAppStore();
    store.driver = driver;
    const job = () => ({
      id: "test-lease",
      launchId: "l1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "processing" as const,
      lease: {
        claimedBy: "a",
        claimToken: "a",
        claimedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 300000).toISOString()
      },
      source: {
        mode: "chunked-session" as const,
        sessionId: "s1",
        payloadAvailable: true as const
      },
      receivedFiles: 1,
      importedResults: 0,
      storedArtifacts: 0,
      duplicateResults: 0,
      errors: []
    });

    for (const state of ["owned", "lost", "done", "gone"]) {
      const initial = job();
      const current = job();
      store.uploadJobs.clear();
      if (state === "lost") current.lease.claimToken = "b";
      if (state !== "gone")
        store.uploadJobs.set(
          current.id,
          state === "done" ? { ...current, status: "completed" } : current
        );
      const before = structuredClone(store.uploadJobs);
      if (driver === "file" && state === "owned") {
        store.flushPersistence = () => {
          throw new Error("offline");
        };
        await expect(deferBusyUpload(store, initial)).rejects.toThrow("offline");
        expect(store.uploadJobs).toEqual(before);
        delete store.flushPersistence;
      }
      await deferBusyUpload(store, initial);
      if (state !== "owned") expect(store.uploadJobs).toEqual(before);
      else {
        const result = store.uploadJobs.get(current.id);
        expect(result?.status).toBe("queued");
        expect(result?.lease).toBeUndefined();
        const claim = await store.repositories.uploadJobs.claimQueued({
          limit: 1,
          workerId: "new",
          source: "chunked-session",
          claimedAt: new Date().toISOString(),
          claimToken: "new",
          leaseExpiresAt: current.lease.expiresAt
        });
        expect(claim.items[0]?.lease?.claimToken).toBe("new");
        await deferBusyUpload(store, initial);
        expect(store.uploadJobs.get(current.id)?.lease?.claimToken).toBe("new");
      }
    }
  }
});
