import { describe, expect, it, vi } from "vitest";
import { readUploadChunk } from "./uploadChunked.js";
import { uploadHarness } from "./uploadSessionTestHelpers.js";

function randomSequence(seed: number) {
  let state = seed;
  return (bound: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * bound);
  };
}

describe("generated upload session histories", () => {
  it("preserves accepted bytes, bounds and terminal states at every step (seed 0x535a6f47)", async () => {
    const next = randomSequence(0x535a6f47);
    const { app, store, state, open, put, post } = await uploadHarness();
    const replies = new Set<number>();
    for (let trial = 0; trial < 18; trial++) {
      const count = 1 + next(5);
      const maximum = trial % 6 === 0 ? 0 : next(12);
      const id = await open({ path: "generated", totalChunks: count, totalBytes: maximum });
      const accepted = new Map<number, string>();
      let total = 0;
      const terminalAt = 6 + next(9);
      let status = "open";
      for (let step = 0; step < terminalAt + 3; step++) {
        const label = `trial ${trial}, step ${step}`;
        if (step === terminalAt) {
          const abort = next(2) === 0;
          status = abort ? "aborted" : "expired";
          if (!abort) state(id).expiresAt = new Date(0).toISOString();
          const failCleanup = accepted.size > 0 && next(2) === 0;
          if (failCleanup) {
            vi.spyOn(store.artifactObjects, "deleteObjects").mockRejectedValueOnce(
              new Error("offline")
            );
          }
          if (abort) await post(id, "abort");
          else await app.inject({ method: "GET", url: `/api/v1/uploads/${id}/status` });
          if (failCleanup) {
            expect(state(id).cleanup, label).toEqual({ reason: status });
            expect(state(id).files.get("generated")?.chunks.size, label).toBe(accepted.size);
            await app.inject({ method: "GET", url: `/api/v1/uploads/${id}/session` });
          }
        } else {
          const index = next(count + 2) - 1;
          const previous = accepted.get(index);
          const content =
            step === 0 && maximum === 0
              ? ""
              : previous !== undefined && next(2) === 0
                ? previous
                : ["", "a", "я", "abc", "🧪", "xyz12"][next(6)]!;
          const length = Buffer.byteLength(content);
          const expected =
            status !== "open"
              ? 409
              : index < 0 || index >= count
                ? 400
                : previous !== undefined
                  ? previous === content
                    ? 200
                    : 409
                  : total + length > maximum
                    ? 413
                    : 200;
          const response = await put(id, index, content);
          expect(response.statusCode, label).toBe(expected);
          replies.add(response.statusCode);
          if (expected === 200 && previous === undefined) {
            total += length;
            accepted.set(index, content);
          }
        }

        const current = state(id);
        const file = current.files.get("generated")!;
        expect(current.status, label).toBe(status);
        for (const counters of [current, file]) {
          expect(counters.receivedBytes, label).toBe(total);
          expect(counters.receivedChunks, label).toBe(accepted.size);
        }
        expect(total, label).toBeLessThanOrEqual(maximum);
        expect(current.pendingChunkKeys, label).toBeUndefined();
        if (status === "open") {
          expect(file.chunks.size, label).toBe(accepted.size);
          for (const [index, bytes] of accepted) {
            const read = await readUploadChunk(file.chunks.get(index)!, store.artifactObjects);
            expect(read, label).toEqual(Buffer.from(bytes));
          }
        } else {
          expect(file.chunks.size, label).toBe(0);
          expect(current.cleanup?.reason, label).toBe(status);
          expect(current.cleanup?.chunksClearedAt, label).toBeDefined();
        }
      }
    }
    expect(replies).toEqual(new Set([200, 400, 409, 413]));
  });
});
