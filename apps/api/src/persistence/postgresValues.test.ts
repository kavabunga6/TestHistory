import { expect, it } from "vitest";
import { valueBatches } from "./postgresValues.js";
import {
  createRecordingClient,
  testConfig,
  testCaseFixture,
  testCaseHistoryAttemptFixture,
  uploadSessionFixture
} from "./postgresTestUtils.js";
import {
  createTestCaseRepository,
  createTestCaseHistoryRepository
} from "./postgresArtifactTestCaseRepositories.js";
import { createUploadSessionRepository } from "./postgresUploadRepositories.js";

it("bounds parameters and keeps generated records in order with repeats and multibyte payloads", () => {
  for (const n of [0, 1, 2, 249, 250, 251, 500, 999]) {
    for (const period of [1, 17, 1000]) {
      const records = Array.from({ length: n }, (_, i) => ({
        id: "case-" + (i % period),
        payload: "Данные $1, null, ') -- " + i,
        order: i
      }));
      const encoded = (row: (typeof records)[number]) => [row.id, row.payload, row.order, null];
      const batches = [...valueBatches(records, (row) => row.id, encoded)];
      expect(batches.flatMap((batch) => batch.params)).toEqual(records.flatMap(encoded));
      for (const batch of batches) {
        expect(batch.params.length).toBeLessThanOrEqual(250 * 4);
        const ids = batch.params.filter((_, i) => i % 4 === 0);
        expect(new Set(ids).size).toBe(ids.length);
        expect(batch.values).toMatch(/^[\d$, ()]+$/);
        expect(batch.values.match(/\$\d+/g)).toEqual(batch.params.map((_, i) => "$" + (i + 1)));
      }
    }
  }
  for (const size of [0, 511, 512, 513, 1024, 1025]) {
    const value = "ё".repeat(size * 512);
    const batches = [...valueBatches([1, 2], String, () => [value])];
    expect(batches).toHaveLength(size <= 512 ? 1 : 2);
  }
  for (const row of [[], new Array(101).fill(null), [1, 2]])
    expect(() => [...valueBatches([1, 2], String, (i) => (i === 1 ? [i] : row))]).toThrow("shape");
  expect([...valueBatches([1, 2], String, () => [["ф".repeat(150000)]])]).toHaveLength(2);
});

it("keeps case fields and history attempts separate across every generated batch boundary", async () => {
  for (const n of [0, 1, 2, 249, 250, 251, 499, 500, 501, 999]) {
    const client = createRecordingClient();
    const cases = createTestCaseRepository(client, testConfig());
    const history = createTestCaseHistoryRepository(client, testConfig());
    const records = Array.from({ length: n }, (_, i) => ({
      ...testCaseFixture(),
      id: "case-'" + i,
      tags: ["tag," + i],
      manual: false
    }));
    const locked = new Set(records.filter((_, i) => !(i % 3)).map((r) => r.id));
    await cases.saveForLaunch!(records, locked);
    expect(client.queries.length).toBe(Math.ceil(n / 250));
    expect(client.queries.flatMap((q) => q.params.at(-1))).toEqual([...locked]);
    for (const { sql, params } of client.queries) {
      expect(sql).not.toContain("case-'");
      expect(sql).toContain("existing.id = ANY($" + params.length);
      expect((params.length - 1) % 30).toBe(0);
    }
    client.queries.length = 0;
    const items = records.map((r, i) => ({
      ...testCaseHistoryAttemptFixture(),
      testCaseId: r.id,
      id: "history-" + i,
      resultUuid: "test-" + i,
      retry: i % 2 === 0
    }));
    await history.saveMany(items);
    expect(client.queries.length).toBe(Math.ceil(n / 250));
    expect(client.queries.flatMap((q) => q.params.filter((_, i) => i % 22 === 0))).toEqual(
      items.map((item) => item.id)
    );
    expect(JSON.stringify(client.queries)).not.toContain("never-store-me");
    if (n) {
      client.queries.length = 0;
      const first = items[0]!;
      await history.saveMany([
        first,
        { ...first, attemptIndex: (first.attemptIndex ?? 0) + 1 },
        first
      ]);
      expect(client.queries.map((q) => q.params.length)).toEqual([44, 22]);
    }
  }
});

it("persists one reserved part in one guarded statement for all generated file counts", async () => {
  const client = createRecordingClient();
  const repo = createUploadSessionRepository(client, testConfig());
  for (const size of [1, 2, 16, 249, 250, 251, 1000]) {
    const session = uploadSessionFixture();
    const file = session.files[0]!;
    session.files = Array.from({ length: size }, (_, i) => ({ ...file, path: "Случай '" + i }));
    const start = client.queries.length;
    await repo.save(session);
    const queries = client.queries.slice(start);
    expect(queries).toHaveLength(
      3 + Math.ceil(size / 250) + Math.ceil((size * file.chunks.length) / 250)
    );
    expect(queries.every((query) => !query.sql.includes("Случай"))).toBe(true);
    const prior = client.queries.length;
    await expect(
      repo.acceptChunk!({
        sessionId: session.id,
        path: session.files[0]!.path,
        index: 0,
        bytes: 42,
        sha256: "a".repeat(64),
        objectKey: "test-key",
        receivedAt: session.updatedAt,
        receivedChunks: 1,
        receivedBytes: 42,
        fileChunks: 1,
        fileBytes: 42
      })
    ).rejects.toThrow("reservation");
    expect(client.queries).toHaveLength(prior + 1);
    const sql = client.queries.at(-1)!.sql;
    expect(sql).toContain("pendingChunkKeys");
    expect(sql).toContain("s.status = 'open'");
    expect(sql).not.toContain("ON CONFLICT");
    expect(sql).not.toContain("test-key");
  }
});
