import { it, expect, onTestFinished } from "vitest";
import { request } from "node:http";
import Fastify from "fastify";
import { createAppStore } from "./store.js";
import { reserveBody, registerUploadIngress, chunkRoute, incomingStats } from "./uploadIngress.js";

it("keeps an accepted body charged until the write finishes even after a socket disconnect", async () => {
  const app = Fastify();
  const store = createAppStore();
  registerUploadIngress(app, store, 65536, 32768, 1);
  let accepting!: () => void, disconnect!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => {
    accepting = resolve;
  });
  const disconnected = new Promise<void>((resolve) => {
    disconnect = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  app.put(chunkRoute, async (req, reply) => {
    reply.raw.once("close", disconnect);
    accepting();
    await held;
    return { ok: !!req.body };
  });
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  const put = request(origin + "/api/v1/uploads/example/chunks/0", {
    method: "PUT",
    headers: { "content-type": "application/json", "content-length": 2 }
  });
  put.on("error", () => {
    /* client abandons the request intentionally */
  });
  onTestFinished(async () => {
    put.destroy();
    release();
    await app.close();
  });
  put.end("{}");
  await started;
  const reserved = incomingStats(store).inboundBytes;
  expect(reserved).toBeGreaterThan(0);
  put.destroy();
  await disconnected;
  expect(incomingStats(store).inboundBytes).toBe(reserved);
  release();
  await expect.poll(() => incomingStats(store).inboundBytes, { timeout: 1500 }).toBe(0);
});

it("bounds incoming bytes after each generated allocation, duplicate finish and cancellation", () => {
  const state = { inboundBytes: 0, inboundLimit: 1024, inboundPeak: 0, inboundRefused: 0 };
  const held: Array<{ release: () => void; bytes: number }> = [];
  let seed = 777;
  const next = () => (seed = (seed * 16807) % 2147483647);
  for (let i = 0; i < 1000; i++) {
    const total = held.reduce((sum, item) => sum + item.bytes, 0);
    if (held.length && next() % 3 === 0) {
      const entry = held.splice(next() % held.length, 1)[0]!;
      entry.release();
      entry.release();
    } else {
      const bytes = [0, -1, Number.NaN, 1024, 1025, 1024 - total, next() % 300][next() % 7]!;
      const release = reserveBody(state, bytes);
      expect(!!release).toBe(Number.isSafeInteger(bytes) && bytes >= 0 && bytes + total <= 1024);
      if (release) held.push({ release, bytes });
    }
    expect(state.inboundBytes).toBe(held.reduce((sum, item) => sum + item.bytes, 0));
    expect(state.inboundPeak).toBeLessThanOrEqual(1024);
  }
  for (const entry of held) entry.release();
  expect(state.inboundBytes).toBe(0);
});

it("rejects excess compressed bodies before parsing and returns capacity after error and success", async () => {
  const app = Fastify();
  const store = createAppStore();
  registerUploadIngress(app, store, 65536, 32768, 1);
  let start!: () => void, finish!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  app.put(chunkRoute, async () => {
    start();
    await done;
    return { ok: true };
  });
  onTestFinished(async () => {
    finish();
    await app.close();
  });
  const submit = () =>
    app.inject({
      method: "PUT",
      url: "/api/v1/uploads/example/chunks/0",
      payload: { file: "test" },
      headers: { "content-encoding": "gzip" }
    });
  const first = submit().then((res) => res.statusCode);
  await started;
  expect((await submit()).statusCode).toBe(429);
  expect(incomingStats(store).inboundRefused).toBe(1);
  finish();
  expect(await first).toBe(200);
  expect(incomingStats(store).inboundBytes).toBe(0);
  expect(
    (
      await app.inject({
        method: "PUT",
        url: "/api/v1/uploads/example/chunks/0",
        headers: { "content-type": "application/json" },
        payload: "{"
      })
    ).statusCode
  ).toBe(400);
  expect(incomingStats(store).inboundBytes).toBe(0);
});
