import type { FastifyInstance } from "fastify";
import type { AppStore } from "../store.js";
import { sweepCaseFiles } from "../testManagement/caseObjectStorage.js";
import { createLaunchCleanupSweep } from "./launchDeletionCleanup.js";
import { registerUploadChunkedRoutes } from "./uploadChunkedRoutes.js";
import { registerUploadJobProcessRoutes } from "./uploadJobProcessRoutes.js";
import { registerUploadQueueRoutes } from "./uploadQueueRoutes.js";
import { sweepUploadSessions } from "./uploadSessionLifecycle.js";

export async function registerUploadIngestionRoutes(app: FastifyInstance, store: AppStore) {
  await registerUploadQueueRoutes(app, store);
  await registerUploadChunkedRoutes(app, store);
  await registerUploadJobProcessRoutes(app, store);

  let running: Promise<void> | undefined;
  let caseCleanup: Promise<void> | undefined;
  const stopping = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const launchCleanup = createLaunchCleanupSweep(app, store);
  const sweep = () => {
    // Share the existing retry interval without holding API readiness or
    // upload expiration behind a slow object store.
    launchCleanup.start();
    if (store.pendingCaseFileCleanup.size) {
      caseCleanup ??= sweepCaseFiles(store, stopping.signal)
        .then((deferred) => {
          if (deferred) app.log.warn({ deferred }, "Case file cleanup pending, will retry");
        })
        .catch(() => app.log.warn("Could not clean up test case files, will retry"))
        .finally(() => {
          caseCleanup = undefined;
        });
    }
    running ??= sweepUploadSessions(store)
      .then((deferred) => {
        if (deferred) app.log.warn({ deferred }, "Upload cleanup pending, will retry");
      })
      .catch(() => app.log.warn("Could not sweep upload sessions, will retry"))
      .finally(() => {
        running = undefined;
      });
    return running;
  };
  app.addHook("onReady", async () => {
    await sweep();
    timer = setInterval(sweep, 60_000);
    timer.unref();
  });
  app.addHook("preClose", async () => {
    clearInterval(timer);
    stopping.abort();
    await Promise.all([running, caseCleanup, launchCleanup.stop()]);
  });
}
