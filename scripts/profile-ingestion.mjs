// Profile the local API in a different process from the load generator.
// Only the synthetic in-memory store and a kernel-assigned loopback port are used.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setImmediate } from "node:timers/promises";
import { promisify } from "node:util";

for (const name of Object.keys(process.env)) {
  if (/^(TESTHISTORY_|LOAD_SOAK_|UPLOAD_|ARTIFACT_|DATABASE_URL$)/i.test(name))
    delete process.env[name];
}
process.env.NODE_ENV = "test";
const { createApiApp } = await import("../apps/api/dist/app.js");
const { createAppStore } = await import("../apps/api/dist/store.js");
const argument = process.argv[2] ?? "--cycles=3";
assert.ok(
  process.argv.length <= 3 && /^--cycles=([1-9]|1\d|2[0-5])$/.test(argument),
  "Expected --cycles=1 through --cycles=25"
);
const cycles = Number(argument.slice("--cycles=".length));
const stores = [];
const workspace = process.cwd();
const runClient = promisify(execFile);
const round = (value) => Math.round(value * 10) / 10;
const mib = (value) => round(value / 1024 / 1024);
const listeners = () =>
  ["beforeExit", "SIGINT", "SIGTERM"].map((signal) => process.listenerCount(signal));

async function profile(output) {
  const store = createAppStore();
  stores.push(new WeakRef(store));
  const api = await createApiApp(store);
  const loop = monitorEventLoopDelay({ resolution: 10 });
  try {
    const url = await api.listen({ host: "127.0.0.1", port: 0 });
    const cpu = process.cpuUsage();
    loop.enable();
    await runClient(
      process.execPath,
      [
        "scripts/load-soak-ingestion-evidence.mjs",
        "--results=10000",
        "--uploaders=10",
        "--batch-size=250",
        "--chunks-in-flight=8",
        "--claim-limit=20",
        "--output=" + output
      ],
      {
        env: { ...process.env, LOAD_SOAK_API_URL: url },
        cwd: workspace,
        windowsHide: true,
        timeout: 180000
      }
    );
    loop.disable();
    const used = process.cpuUsage(cpu);
    const { upload, drain, assertions, timings, profile } = JSON.parse(
      await readFile(output, "utf8")
    );
    assert.equal(profile.chunksInFlight, 8);
    assert.ok(
      assertions.importedAllResults &&
        assertions.queueDrained &&
        assertions.noFailedJobs &&
        assertions.launchClosed
    );
    assert.equal(drain.duplicateResults, 0);
    return {
      imported: drain.importedResults,
      chunksInFlight: profile.chunksInFlight,
      sessions: upload.sessions,
      failed: drain.failedJobs,
      duplicates: drain.duplicateResults,
      uploadSeconds: timings.uploadSeconds,
      drainSeconds: timings.drainSeconds,
      totalSeconds: timings.totalSeconds,
      acceptanceP95ms: timings.acceptanceMs.p95,
      cpuSeconds: round((used.user + used.system) / 1e6),
      loopP99ms: round(loop.percentile(99) / 1e6),
      loopMaxMs: round(loop.max / 1e6),
      processHighWaterRssMiB: round(process.resourceUsage().maxRSS / 1024)
    };
  } finally {
    loop.disable();
    await api.close();
  }
}

async function settled() {
  // Give socket close callbacks and external Buffer accounting time to settle.
  for (let i = 0; i < 3; i++) {
    await setImmediate();
    global.gc();
  }
  const { heapUsed, arrayBuffers, rss } = process.memoryUsage();
  return { heapMiB: mib(heapUsed), buffersMiB: mib(arrayBuffers), rssMiB: mib(rss) };
}

const scratch = join(workspace, ".tmp");
await mkdir(scratch, { recursive: true });
const directory = await mkdtemp(join(scratch, "testhistory-profile-"));
try {
  // The memory driver spools temporary upload chunks relative to the API's cwd.
  process.chdir(directory);
  const initial = listeners();
  console.log(JSON.stringify({ initial: await settled() }));
  for (let cycle = 1; cycle <= cycles; cycle++) {
    const sample = await profile(join(directory, "summary.json"));
    const closed = await settled();
    const retainedStores = stores.filter((ref) => ref.deref() !== undefined).length;
    const pending = await readdir(join(directory, ".tmp", "testhistory-upload-buffer"));
    assert.equal(pending.length, 0, "Upload spool did not drain");
    assert.deepEqual(listeners(), initial, "API process listeners accumulated");
    console.log(JSON.stringify({ cycle, ...sample, closed, retainedStores }));
  }
} finally {
  process.chdir(workspace);
  await rm(directory, { force: true, recursive: true });
}
