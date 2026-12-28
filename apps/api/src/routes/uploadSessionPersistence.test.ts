import { parseArtifactStorageKey, type ArtifactObject } from "@testhistory/artifacts";
import { describe, expect, it, vi } from "vitest";
import { createUploadSessionRepository } from "../persistence/postgresUploadRepositories.js";
import {
  createRecordingClient,
  testConfig,
  uploadSessionFixture
} from "../persistence/postgresTestUtils.js";
import { toPersistentUploadSession, toUploadSession } from "../storeMappers.js";
import { assembleFile } from "./uploadChunked.js";
import { writeChunk } from "./uploadChunkCommands.js";
import { uploadHarness } from "./uploadSessionTestHelpers.js";

describe("session persistence boundaries", () => {
  it("creates the queue job before saving its immediate foreign key", async () => {
    const { store, open, put, post } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    await put(id, 0, "bytes");
    const save = store.repositories.uploadSessions.save;
    vi.spyOn(store.repositories.uploadSessions, "save").mockImplementation(async (session) => {
      if (session.completedJobId && !store.uploadJobs.has(session.completedJobId)) {
        throw new Error("Missing upload_sessions.completed_job_id target");
      }
      await save(session);
    });
    expect((await post(id, "complete")).statusCode).toBe(202);
  });

  it("uses a PostgreSQL write lock for mutation and limits reservation writes to the parent row", async () => {
    const client = createRecordingClient();
    const repo = createUploadSessionRepository(client, testConfig());
    await expect(repo.findById("invalid")).resolves.toBeUndefined();
    expect(client.queries).toHaveLength(0);
    const session = uploadSessionFixture();
    await repo.findById(session.id, { forUpdate: true });
    expect(client.queries[0]?.sql).toContain("FOR UPDATE");
    await repo.findById(session.id);
    expect(client.queries[1]?.sql).not.toContain("FOR UPDATE");
    // A vanished or closed session must not grant a reservation.
    await expect(repo.reserveChunkKeys!(session.id, ["key"])).rejects.toThrow("no longer open");
    expect(client.queries[2]?.sql).toContain("status = 'open'");
    expect(client.queries[2]?.params).toEqual([
      session.id,
      JSON.stringify({ reason: "pending-write", pendingChunkKeys: ["key"] })
    ]);
    expect(client.queries).toHaveLength(3);
    await expect(repo.reserveChunkKeys!(session.id, [])).rejects.toThrow("no longer open");
    expect(client.queries[3]?.params).toEqual([session.id, null]);
  });

  it("releases only the unused reservation for every generated winner and conflicting retry", async () => {
    const { store, open, state } = await uploadHarness();
    for (let mask = 0; mask < 16; mask++) {
      const id = await open({ path: "file", totalChunks: 2 });
      const bytes = mask & 1 ? "" : "first";
      const candidates = [
        writeChunk(store, 0, { content: bytes }),
        writeChunk(store, 0, { content: mask & 2 ? "another" : bytes })
      ];
      const unrelated = writeChunk(store, 1, { content: "pending" });
      let session = state(id);
      if (mask & 4) session = (await unrelated(session, undefined)).session;
      const pending = session.pendingChunkKeys;
      for (const command of candidates) {
        const reserved = await command(session, undefined);
        expect(reserved.reservation).toBe("created");
        session = reserved.session;
        expect(session.receivedChunks).toBe(0);
      }
      if (mask & 8) candidates.reverse();
      const winner = await candidates[0]!(session, undefined);
      expect(winner.session.receivedChunks).toBe(1);
      const loser = await candidates[1]!(winner.session, undefined);
      expect(loser.error?.code).toBe(mask & 2 ? 409 : undefined);
      expect(loser.reservation).toBe("released");
      expect(loser.session.pendingChunkKeys).toEqual(pending);
      expect(loser.session.receivedChunks).toBe(1);
      expect(loser.session.receivedBytes).toBe(winner.session.receivedBytes);
      expect(loser.session.files).toEqual(winner.session.files);
    }
  });

  it("does not overwrite or delete the winning bytes from a stale runtime snapshot", async () => {
    const first = await uploadHarness();
    const id = await first.open({ path: "file", totalChunks: 1 });
    const read = vi.spyOn(first.store.repositories.uploadSessions, "findById");
    const writes = vi.spyOn(first.store.artifactObjects, "putObject");
    // Share repositories/object storage, but not the session cache or local lock.
    const stale = await uploadHarness({
      ...first.store,
      uploadSessions: new Map([[id, structuredClone(first.state(id))]])
    });
    expect((await first.put(id, 0, "winner")).statusCode).toBe(200);
    expect(stale.state(id).receivedChunks).toBe(0);
    expect((await stale.put(id, 0, "loser")).statusCode).toBe(409);
    expect((await stale.put(id, 0, "winner")).statusCode).toBe(200);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(read.mock.calls.every(([, options]) => options?.forUpdate)).toBe(true);
    await expect(
      assembleFile(first.state(id).files.get("file")!, first.store.artifactObjects)
    ).resolves.toEqual(Buffer.from("winner"));
    expect((await first.post(id, "abort")).statusCode).toBe(200);
    expect((await stale.put(id, 0, "late")).statusCode).toBe(409);
    expect(writes).toHaveBeenCalledTimes(1);
  });

  it.each(["put", "metadata"] as const)(
    "tracks interrupted %s until retry or cancellation",
    async (failure) => {
      const { app, store, state, open, put, post } = await uploadHarness();
      const id = await open({ path: "file", totalChunks: 2 });
      expect((await put(id, 0, "first")).statusCode).toBe(200);
      if (failure === "put") {
        const putObject = store.artifactObjects.putObject;
        vi.spyOn(store.artifactObjects, "putObject").mockImplementationOnce(async (input) => {
          await putObject(input);
          throw new Error("write acknowledgement lost");
        });
      } else {
        const save = store.repositories.uploadSessions.save;
        vi.spyOn(store.repositories.uploadSessions, "save")
          .mockImplementationOnce(save)
          .mockRejectedValueOnce(new Error("commit failed"));
      }
      expect((await put(id, 1, "second")).statusCode).toBe(500);
      const saved = toPersistentUploadSession(state(id));
      expect(saved).toMatchObject({
        receivedBytes: 5,
        receivedChunks: 1,
        cleanup: { reason: "pending-write" }
      });
      const restored = toUploadSession(saved);
      store.uploadSessions.set(id, restored);
      const key = parseArtifactStorageKey(restored.pendingChunkKeys![0]!).storageKey;
      expect(await store.artifactObjects.headObject(key)).toBeDefined();
      const response = await app.inject({ method: "GET", url: `/api/v1/uploads/${id}/session` });
      expect(response.body).not.toContain(key);
      expect(response.body).not.toContain("pending-write");
      expect((await post(id, "complete")).statusCode).toBe(409);
      if (failure === "put") {
        expect((await put(id, 1, "second")).statusCode).toBe(200);
        expect(state(id)).toMatchObject({ receivedBytes: 11, receivedChunks: 2 });
        expect(state(id).pendingChunkKeys).toBeUndefined();
        await expect(
          assembleFile(state(id).files.get("file")!, store.artifactObjects)
        ).resolves.toEqual(Buffer.from("firstsecond"));
      }
      expect((await post(id, "abort")).statusCode).toBe(200);
      expect(await store.artifactObjects.headObject(key)).toBeUndefined();
      expect(state(id).pendingChunkKeys).toBeUndefined();
    }
  );

  it("isolates late storage completion after a timeout from a different accepted value", async () => {
    const { store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    const write = store.artifactObjects.putObject;
    let late!: ArtifactObject;
    vi.spyOn(store.artifactObjects, "putObject").mockImplementationOnce(async (input) => {
      late = input;
      throw new Error("storage timeout");
    });
    expect((await put(id, 0, "before")).statusCode).toBe(500);
    expect((await put(id, 0, "after")).statusCode).toBe(200);
    await write(late);
    const file = state(id).files.get("file")!;
    expect(file.chunks.get(0)?.storageKey).not.toBe(late.key);
    await expect(assembleFile(file, store.artifactObjects)).resolves.toEqual(Buffer.from("after"));
    expect((await post(id, "abort")).statusCode).toBe(200);
    expect(await store.artifactObjects.headObject(late.key)).toBeUndefined();
    await expect(assembleFile(file, store.artifactObjects)).rejects.toThrow("missing");
  });

  it("does not delete bytes before the terminal state is durable", async () => {
    const { store, open, put, post, state } = await uploadHarness();
    const id = await open({ path: "file", totalChunks: 1 });
    await put(id, 0, "bytes");
    const remove = vi.spyOn(store.artifactObjects, "deleteObjects");
    vi.spyOn(store.repositories.uploadSessions, "save").mockRejectedValueOnce(new Error("offline"));
    expect((await post(id, "abort")).statusCode).toBe(500);
    expect(state(id).status).toBe("open");
    expect(remove).not.toHaveBeenCalled();
    await expect(
      assembleFile(state(id).files.get("file")!, store.artifactObjects)
    ).resolves.toEqual(Buffer.from("bytes"));
    expect((await post(id, "abort")).statusCode).toBe(200);
    expect(remove).toHaveBeenCalledOnce();
  });
});
