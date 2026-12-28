import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppStore } from "./store.js";

export const chunkRoute = "/api/v1/uploads/:uploadId/chunks/:index";
export const jsonRoute = "/api/v1/launches/:launchId/results/json";

type Incoming = {
  inboundBytes: number;
  inboundLimit: number;
  inboundPeak: number;
  inboundRefused: number;
};
const budgets = new WeakMap<AppStore["uploadJobs"], Incoming>();
const init = (limit: number): Incoming => ({
  inboundBytes: 0,
  inboundLimit: limit,
  inboundPeak: 0,
  inboundRefused: 0
});
export const incomingStats = (store: AppStore) => ({
  ...(budgets.get(store.uploadJobs) ?? init(0))
});

export function reserveBody(state: Incoming, bytes: number) {
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    bytes > state.inboundLimit - state.inboundBytes
  ) {
    state.inboundRefused++;
    return;
  }
  state.inboundBytes += bytes;
  state.inboundPeak = Math.max(state.inboundPeak, state.inboundBytes);
  let held = true;
  return () => {
    if (held) state.inboundBytes -= bytes;
    held = false;
  };
}

// Charge the compressed body and the worst-case inflated payload before Fastify reads it.
// Uncompressed small parts cost their actual length with a per-request accounting floor.
export function registerUploadIngress(
  app: FastifyInstance,
  store: AppStore,
  bodyLimit: number,
  chunkLimit: number,
  parallel: number
) {
  const limit = Math.max(bodyLimit * 4, Math.min(384 * 1024 ** 2, chunkLimit * 2 * parallel));
  const state = init(limit);
  const pending = new WeakMap<FastifyRequest, () => void>();
  budgets.set(store.uploadJobs, state);
  app.addHook("onSend", async (request, _reply, payload) => {
    pending.get(request)?.();
    return payload;
  });
  app.addHook("onRequest", async (request, reply) => {
    const path = request.routeOptions.url;
    if (path !== chunkRoute && path !== jsonRoute) return;
    const binary =
      request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() ===
      "application/octet-stream";
    const max = binary ? chunkLimit : bodyLimit;
    const declared = Number(request.headers["content-length"]);
    const compressed = request.headers["content-encoding"]?.toLowerCase();
    const wire = Number.isSafeInteger(declared) && declared >= 0 ? Math.min(declared, max) : max;
    const decoded = compressed && compressed !== "identity" ? max : wire;
    const release = reserveBody(state, Math.max(65536, wire + decoded * (binary ? 1 : 3)));
    if (!release) {
      return reply
        .header("Retry-After", "1")
        .code(429)
        .send({ code: "upload.backpressure.body_capacity", retryable: true, redacted: true });
    }
    const timeout = setTimeout(() => {
      if (!request.raw.complete) request.raw.destroy();
    }, 120000);
    timeout.unref();
    // A disconnected peer does not cancel a running write or decompression. Once
    // the body is complete, keep its reservation until Fastify finishes the handler.
    const disconnected = () => {
      if (!request.raw.complete) finish();
    };
    const finish = () => {
      pending.delete(request);
      clearTimeout(timeout);
      reply.raw.off("finish", finish);
      reply.raw.off("close", disconnected);
      request.raw.off("aborted", finish);
      release();
    };
    pending.set(request, finish);
    request.raw.once("aborted", finish);
    reply.raw.once("finish", finish);
    reply.raw.once("close", disconnected);
  });
}
