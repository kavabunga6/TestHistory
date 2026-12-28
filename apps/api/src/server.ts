import { createApiApp } from "./app.js";
import { sweepPrivateScratch } from "./privateScratch.js";
import { createRuntimeAppStore } from "./runtimeStore.js";

const port = Number(process.env.API_PORT ?? "18080");
const store = await createRuntimeAppStore(process.env);
const app = await createApiApp(store);

async function sweep() {
  const stats = await sweepPrivateScratch();
  if (stats.failed) app.log.warn(stats, "Temporary storage cleanup incomplete");
  else if (stats.removed) app.log.info(stats, "Cleared abandoned TestHistory scratch directories");
}
await sweep();
let running: Promise<void> | undefined;
const timer = setInterval(() => {
  running ??= sweep().finally(() => {
    running = undefined;
  });
}, 30 * 60_000);
timer.unref();
app.addHook("onClose", async () => {
  clearInterval(timer);
  await running;
});

let shuttingDown = false;
const shutdown = async (signal: NodeJS.Signals) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  app.log.info({ signal }, "Shutting down API server");
  try {
    await app.close();
    process.exitCode = 0;
  } catch (error) {
    app.log.error({ error, signal }, "Failed to shut down API server cleanly");
    process.exitCode = 1;
  }
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ port, host: "0.0.0.0" });
