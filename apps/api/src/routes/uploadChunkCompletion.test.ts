import { parseArtifactStorageKey } from "@testhistory/artifacts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppStore } from "../store.js";
import { toPersistentUploadSession, toUploadSession } from "../storeMappers.js";
import { clearSessionChunks } from "./uploadChunked.js";
import { uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each(["postgres", "memory"] as const)(
  "expires authorized AllureCtl reads and writes at the exact TTL in %s",
  async (driver) => {
    const { app, launch, store, state } = await uploadHarness(
      driver === "memory" ? createAppStore() : undefined
    );
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    const endpoints = ["", "/file", "/close"];
    const postFile = {
      path: "expiry-result.json",
      content: JSON.stringify({ name: "expired", uuid: "expired", status: "passed" })
    };
    for (const delta of [-1, 0]) {
      for (const first of endpoints) {
        const start = await app.inject({
          method: "POST",
          url: "/api/rs/session",
          payload: { launchId: launch.id }
        });
        expect(start.statusCode).toBe(201);
        const id = start.json().sessionId;
        state(id).expiresAt = new Date(now + delta).toISOString();
        const url = "/api/rs/session/" + id;
        for (const action of [first, ...endpoints]) {
          const reply = action
            ? await app.inject({
                method: "POST",
                url: url + action,
                payload: action === "/file" ? postFile : {}
              })
            : await app.inject({ method: "GET", url });
          expect(reply.statusCode).toBe(action ? 409 : 200);
          if (!action) expect(reply.json().status).toBe("expired");
          expect(state(id)).toMatchObject({
            status: "expired",
            cleanup: { reason: "expired", chunksClearedAt: expect.any(String) }
          });
          expect(store.uploadJobs.size).toBe(0);
          expect(store.artifacts.size).toBe(0);
          expect(store.launches.get(launch.id)?.results).toHaveLength(0);
        }
      }
    }
  }
);

it("rechecks the session deadline under the import lock if it passed after the initial read", async () => {
  const { app, launch, store, state } = await uploadHarness();
  const start = await app.inject({
    method: "POST",
    url: "/api/rs/session",
    payload: { launchId: launch.id }
  });
  const id = start.json().sessionId;
  const now = Date.now();
  state(id).expiresAt = new Date(now + 1).toISOString();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const find = store.repositories.uploadSessions.findById;
  vi.spyOn(store.repositories.uploadSessions, "findById").mockImplementation(
    async (key, options) => {
      if (options?.forUpdate) clock.mockReturnValue(now + 1);
      return find(key, options);
    }
  );
  const url = "/api/rs/session/" + id;
  const reply = await app.inject({
    method: "POST",
    url: url + "/file",
    payload: { path: "late.txt", content: "too late" }
  });
  expect(reply.statusCode).toBe(409);
  expect(store.uploadJobs.size).toBe(0);
  expect(store.artifacts.size).toBe(0);
  expect((await app.inject({ method: "GET", url })).json().status).toBe("expired");
});

describe("chunked upload completion", () => {
  it("keeps AllureCtl imports separate before and after files arrive and after rehydration", async () => {
    const { app, store, launch, state, post, put } = await uploadHarness();
    const created = await app.inject({
      method: "POST",
      url: "/api/rs/session",
      payload: { launchId: launch.id }
    });
    const id = created.json().sessionId as string;
    for (let count = 0; count <= 2; count++) {
      if (count) {
        const reply = await app.inject({
          method: "POST",
          url: `/api/rs/session/${id}/file`,
          payload: {
            path: `${count}-result.json`,
            content: JSON.stringify({ uuid: `ctl-${count}`, name: "test", status: "passed" })
          }
        });
        expect(reply.statusCode).toBe(200);
      }
      store.uploadSessions.set(id, toUploadSession(toPersistentUploadSession(state(id))));
      const before = toPersistentUploadSession(state(id));
      const jobs = [...store.uploadJobs.keys()];
      for (const action of ["complete", "put", "abort"] as const) {
        const reply =
          action === "put" ? await put(id, 0, "bytes", "1-result.json") : await post(id, action);
        expect(reply.statusCode).toBe(409);
        expect(reply.body).not.toContain("storageKey");
        expect(toPersistentUploadSession(state(id))).toEqual(before);
        expect([...store.uploadJobs.keys()]).toEqual(jobs);
        expect(store.launches.get(launch.id)?.results).toHaveLength(count);
      }
    }
    const closed = await app.inject({ method: "POST", url: `/api/rs/session/${id}/close` });
    expect(closed.statusCode).toBe(200);
    expect(state(id).status).toBe("completed");
  });

  it("permits the legacy marker as a native filename without granting AllureCtl writes", async () => {
    const { app, open, put, post } = await uploadHarness();
    const id = await open({ path: "__allurectl__", totalChunks: 1, totalBytes: 0 });
    for (const step of ["open", "written", "queued"]) {
      if (step === "written") expect((await put(id, 0, "")).statusCode).toBe(200);
      if (step === "queued") expect((await post(id, "complete")).statusCode).toBe(202);
      for (const endpoint of ["file", "close"]) {
        const reply = await app.inject({
          method: "POST",
          url: `/api/rs/session/${id}/${endpoint}`,
          payload: { path: "other", content: "other" }
        });
        expect(reply.statusCode).toBe(404);
      }
    }
  });

  it("rejects generated gaps, bad offsets, byte counts and missing or changed objects", async () => {
    const { open, put, post, state, store } = await uploadHarness();
    const objects = store.artifactObjects;
    for (const length of [1, 2, 4]) {
      const id = await open({ path: "file", totalChunks: length });
      for (let n = 0; n < length; n++) expect((await put(id, n, "a")).statusCode).toBe(200);
      const saved = toPersistentUploadSession(state(id));
      for (let index = 0; index < length; index++) {
        const entry = state(id).files.get("file")!.chunks.get(index)!;
        const key = parseArtifactStorageKey(entry.storageKey!).storageKey;
        const object = (await objects.getObject(key))!;
        for (const fault of ["gap", "offset", "size", "missing", "hash", "session"]) {
          const label = `${fault} in chunk ${index}/${length}`;
          const file = state(id).files.get("file")!;
          if (fault === "gap" || fault === "offset") file.chunks.delete(index);
          if (fault === "offset") file.chunks.set(length, entry);
          if (fault === "size") file.chunks.set(index, { ...entry, bytes: 0 });
          if (fault === "missing") await objects.deleteObjects([key]);
          if (fault === "hash") await objects.putObject({ ...object, sha256: "wrong" });
          if (fault === "session") state(id).receivedBytes++;
          const rejected = await post(id, "complete");
          expect(rejected.statusCode, label).toBe(409);
          expect(rejected.body, label).not.toContain(key);
          expect(state(id).status, label).toBe("open");
          expect(state(id).completedJobId, label).toBeUndefined();
          expect(store.uploadJobs.size, label).toBe(0);
          store.uploadSessions.set(id, toUploadSession(saved));
          await objects.putObject(object);
        }
      }
      await post(id, "abort");
    }
  });

  it("bounds storage probes and leaves no job on temporary failure or expiry during validation", async () => {
    vi.stubEnv("UPLOAD_MAX_CONCURRENCY", "2");
    const { open, put, post, state, store } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 5 });
    for (let index = 0; index < 5; index++) await put(id, index, "bytes");
    const read = store.artifactObjects.headObject;
    const probe = vi
      .spyOn(store.artifactObjects, "headObject")
      .mockRejectedValueOnce(new Error("private storage detail"));
    const unavailable = await post(id, "complete");
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain("private storage detail");
    expect(state(id).status).toBe("open");
    let active = 0,
      peak = 0;
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    probe.mockImplementation(async (key) => {
      peak = Math.max(peak, ++active);
      const metadata = await read(key);
      active--;
      now.mockReturnValue(Date.parse(state(id).expiresAt));
      return metadata;
    });
    expect((await post(id, "complete")).statusCode).toBe(409);
    expect(peak).toBe(2);
    expect(state(id).status).toBe("expired");
    expect(store.uploadJobs.size).toBe(0);
  });

  it("requires the actual spool file even when the counters and metadata are intact", async () => {
    const { open, put, post, state, store } = await uploadHarness(createAppStore());
    const id = await open({ path: "file", totalChunks: 1 });
    await put(id, 0, "bytes");
    await clearSessionChunks(structuredClone(state(id)), "aborted");
    expect((await post(id, "complete")).statusCode).toBe(409);
    expect(state(id).status).toBe("open");
    expect(store.uploadJobs.size).toBe(0);
    await post(id, "abort");
  });
});
