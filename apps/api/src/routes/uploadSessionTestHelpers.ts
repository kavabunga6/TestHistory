import Fastify from "fastify";
import { expect, onTestFinished } from "vitest";
import { createAppStore } from "../store.js";
import { registerLaunchDeletionRoute } from "./launchDeletionRoute.js";
import { registerLaunchLifecycleRoutes } from "./launchLifecycleRoutes.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { registerUploadAllureCtlRoutes } from "./uploadAllureCtlRoutes.js";
import { registerUploadIngestionRoutes } from "./uploadIngestionRoutes.js";
import type { ChunkedUploadFileInput } from "./uploadTypes.js";

export function objectStoreFixture() {
  // Exercise the runtime PostgreSQL path without requiring an external server.
  const store = createAppStore();
  store.driver = "postgres";
  return store;
}

export async function uploadHarness(store = objectStoreFixture()) {
  const app = Fastify();
  onTestFinished(async () => {
    await app.close();
    await store.closePersistence?.();
  });
  const projectId = "test-upload-session";
  ensureAllureCtlProject(store, projectId);
  const launch = [...store.launches.values()][0] ?? createAllureCtlLaunch(store, projectId, {});
  await registerUploadIngestionRoutes(app, store);
  await registerUploadAllureCtlRoutes(app, store);
  registerLaunchLifecycleRoutes(app, store);
  registerLaunchDeletionRoute(app, store);
  await app.ready();

  async function open(spec: ChunkedUploadFileInput | { files: ChunkedUploadFileInput[] }) {
    const reply = await app.inject({
      method: "POST",
      url: `/api/v1/launches/${launch.id}/uploads/chunked`,
      payload: spec
    });
    expect(reply.statusCode).toBe(201);
    return reply.json<{ id: string }>().id;
  }
  async function put(id: string, index: number, content: string, path?: string) {
    return app.inject({
      method: "PUT",
      url: `/api/v1/uploads/${id}/chunks/${index}`,
      payload: { content, path }
    });
  }
  async function post(id: string, action: "abort" | "complete" | "process") {
    return app.inject({ method: "POST", url: `/api/v1/uploads/${id}/${action}` });
  }
  const state = (id: string) => store.uploadSessions.get(id)!;
  return { app, store, launch, open, put, post, state };
}

export function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}
