// Run a real HTTP API with a private file store. Each uploader is a separate CLI process.
// Clear deployment settings before loading the API or constructing any store.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setImmediate } from "node:timers/promises";
import { promisify } from "node:util";
import { png } from "./testhistory-cli-fixtures.mjs";

for (const key of Object.keys(process.env)) {
  if (/^(TESTHISTORY_|UPLOAD_|ARTIFACT_|DATABASE_URL$|AWS_|S3_|PG[A-Z])/i.test(key))
    delete process.env[key];
}
Object.assign(process.env, {
  NODE_ENV: "production",
  TESTHISTORY_BOOTSTRAP_ADMIN_EMAIL: "profile@example.invalid",
  TESTHISTORY_BOOTSTRAP_ADMIN_PASSWORD: randomUUID(),
  TESTHISTORY_WORKER_TOKEN: randomUUID()
});
const { drainApiUploadQueue } = await import("../apps/worker/dist/workerApiUploadQueue.js");
const { createApiApp } = await import("../apps/api/dist/app.js");
const { createFileBackedAppStore } = await import("../apps/api/dist/storeFilePersistence.js");
const MiB = 1024 ** 2;
const round = (n) => Math.round(n * 100) / 100;
const args = process.argv.slice(2);
assert.ok(
  args.every((a) =>
    /^(?:--matrix|--cycles=(?:[1-9]|[1-4][0-9]|50)|--kind=(?:json|logs|video|mixed))$/.test(a)
  )
);
assert.ok(global.gc, "Use --expose-gc");
const cycles = Number(args.find((a) => a.startsWith("--cycles="))?.slice(9) ?? 1);
const full = args.includes("--matrix");
const only = args.find((a) => a.startsWith("--kind="))?.slice(7);
const profiles = [
  ...["none", "auto"].flatMap((mode) => [
    ["json", 1, 1, mode],
    ["logs", full ? 32 : 2, 1, mode],
    ["mixed", full ? 32 : 2, 1, mode]
  ]),
  ...(full ? [32, 128, 512] : [4]).flatMap((size) => [
    ["video", size, 1, "auto"],
    ["video", size, 2, "auto"]
  ])
].filter(([kind]) => !only || kind === only);
const run = promisify(execFile);
const cli = resolve("scripts/testhistory-cli.mjs");

async function generate(root, kind, size) {
  const paths = join(root, "report");
  await mkdir(paths);
  const attachments = [];
  async function attachment(name, type, block, blocks) {
    const file = await open(join(paths, name), "wx");
    try {
      for (let i = 0; i < blocks; i++) await file.writeFile(block);
    } finally {
      await file.close();
    }
    attachments.push({ source: name, name, type });
  }
  if (kind === "video" || kind === "mixed")
    await attachment("sample.mp4", "video/mp4", randomBytes(MiB), size);
  if (kind === "logs" || kind === "mixed")
    await attachment(
      "trace.log",
      "text/plain",
      Buffer.alloc(MiB, "2026 Request processed successfully\n"),
      size
    );
  if (kind === "mixed") await attachment("image.png", "image/png", png(), 1);
  const result = {
    uuid: "profile",
    historyId: "profile",
    testCaseId: "profile",
    name: "Profile",
    fullName: "Profile.test",
    start: 100,
    stop: 200,
    status: "passed",
    labels: [{ name: "suite", value: "Synthetic" }],
    attachments
  };
  if (kind === "json") result.description = "test log record\n".repeat(65536);
  await writeFile(join(paths, "profile-result.json"), JSON.stringify(result));
  return paths;
}
const sample = () => {
  const { heapUsed, rss, external, arrayBuffers } = process.memoryUsage();
  return {
    heap: round(heapUsed / MiB),
    rss: round(rss / MiB),
    external: round(external / MiB),
    buffers: round(arrayBuffers / MiB)
  };
};
async function settled() {
  for (let i = 0; i < 3; i++) {
    await setImmediate();
    global.gc();
  }
  const resources = {};
  for (const name of process.getActiveResourcesInfo()) resources[name] = (resources[name] ?? 0) + 1;
  let descriptors;
  if (process.platform === "linux") descriptors = (await readdir("/proc/self/fd")).length;
  return { ...sample(), resources, descriptors };
}

async function setup(app) {
  async function post(url, payload, token) {
    const response = await app.inject({
      method: "POST",
      url,
      payload,
      headers: token ? { authorization: "Bearer " + token } : {}
    });
    assert.ok(
      response.statusCode >= 200 && response.statusCode < 300,
      url + " HTTP " + response.statusCode
    );
    return response.json();
  }
  const login = await post("/api/v1/auth/login", {
    email: process.env.TESTHISTORY_BOOTSTRAP_ADMIN_EMAIL,
    password: process.env.TESTHISTORY_BOOTSTRAP_ADMIN_PASSWORD
  });
  const session = login.session.token;
  const project = await post("/api/v1/projects", { key: "PERF", name: "Profile" }, session);
  const token = await post(
    "/api/v1/projects/" + project.id + "/settings/access/tokens",
    {
      name: "Synthetic",
      ownerSubject: "ci",
      scopes: [
        "launches:write",
        "uploads:write",
        "uploads:read",
        "launches:read",
        "results:read",
        "artifacts:read"
      ]
    },
    session
  );
  return { session, projectId: project.id, secret: token.secret };
}

async function profile(root, [kind, size, clients, compression]) {
  const dir = await generate(root, kind, size);
  const spool = join(root, "spool");
  await mkdir(spool);
  process.env.TESTHISTORY_UPLOAD_SPOOL_DIR = spool;
  const store = createFileBackedAppStore(join(root, "private.json"));
  const app = await createApiApp(store);
  app.log.level = "silent";
  let wireBytes = 0;
  app.addHook("onRequest", async (request) => {
    if (request.url.includes("/chunks/") || request.url.endsWith("/results/json"))
      wireBytes += Number(request.headers["content-length"] ?? 0);
  });
  const lag = monitorEventLoopDelay({ resolution: 10 });
  const pending = new Map(),
    failures = [];
  let tick,
    nextPoll = 0;
  try {
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    const { secret, projectId, session } = await setup(app);
    const start = await settled(),
      peak = sample(),
      began = performance.now(),
      used = process.cpuUsage();
    lag.enable();
    tick = setInterval(() => {
      for (const [name, value] of Object.entries(sample()))
        peak[name] = Math.max(peak[name], value);
      const now = performance.now();
      if (now < nextPoll) return;
      // Use the runtime worker protocol with a short, bounded poll interval,
      // one slot per concurrent client and no speculative claims.
      let available = Array.from(store.uploadJobs.values()).filter(
        (job) => job.status === "queued"
      ).length;
      if (!available) return;
      nextPoll = now + 250;
      for (let worker = 0; worker < clients && available; worker++) {
        if (pending.has(worker)) continue;
        available--;
        pending.set(
          worker,
          drainApiUploadQueue({
            baseUrl: origin,
            workerId: "test-worker-" + worker,
            limit: 1,
            headers: { authorization: "Bearer " + process.env.TESTHISTORY_WORKER_TOKEN }
          })
            .then((result) => {
              for (const error of result.errors) {
                if (
                  error.status === 409 &&
                  JSON.parse(error.message).code === "upload.backpressure.processing_capacity"
                )
                  continue;
                failures.push(error.status ?? 500);
              }
            })
            .catch(() => failures.push(500))
            .finally(() => pending.delete(worker))
        );
      }
    }, 25);
    const uploads = await Promise.allSettled(
      Array.from({ length: clients }, async (_, index) => {
        const { stdout } = await run(
          process.execPath,
          [
            cli,
            "upload",
            "--results-dir",
            dir,
            "--launch-name",
            "profile-" + index,
            "--expected-results",
            "1",
            "--min-screenshots",
            "0",
            "--timeout-ms",
            "60000",
            "--wait-ms",
            "120000",
            "--compression",
            compression,
            ...(kind === "json" ? [] : ["--resume-file", join(root, "resume-" + index + ".json")])
          ],
          {
            env: {
              ...process.env,
              TESTHISTORY_BASE_URL: origin,
              TESTHISTORY_PROJECT_ID: projectId,
              TESTHISTORY_TOKEN: secret
            },
            timeout: 300000,
            windowsHide: true
          }
        );
        const report = JSON.parse(stdout);
        assert.equal(report.status, "UPLOADED_AND_VERIFIED");
        assert.equal(report.verifiedAttachmentBytes, true);
        assert.equal(report.importedResults, 1);
      })
    );
    clearInterval(tick);
    await Promise.all(pending.values());
    const elapsed = performance.now() - began,
      cpu = process.cpuUsage(used);
    lag.disable();
    assert.deepEqual(failures, []);
    for (const result of uploads) if (result.status === "rejected") throw result.reason;
    assert.equal(store.launches.size, clients);
    for (const launch of store.launches.values()) {
      assert.equal(launch.status, "closed");
      assert.equal(launch.results.length, 1);
    }
    const response = await app.inject({
      method: "GET",
      url: "/api/v1/operations/metrics",
      headers: { authorization: "Bearer " + session }
    });
    assert.equal(response.statusCode, 200);
    const metrics = response.json();
    assert.equal(metrics.uploads.jobs, 0);
    assert.equal(metrics.uploads.inboundBytes, 0);
    assert.equal(metrics.uploads.bytes, 0);
    assert.equal(metrics.uploads.queued, 0);
    assert.equal(metrics.uploads.processing, 0);
    assert.deepEqual(await readdir(spool), []);
    const files = [...store.artifacts.values()];
    return {
      kind,
      sizeMiB: size,
      clients,
      compression,
      seconds: round(elapsed / 1000),
      sourceBytes: files.reduce((sum, f) => sum + f.originalBytes, 0),
      wireBytes,
      storedBytes: files.reduce((sum, f) => sum + f.storedBytes, 0),
      cpuSeconds: round((cpu.user + cpu.system) / 1e6),
      eventP95Ms: round(lag.percentile(95) / 1e6),
      receiveP95Ms: metrics.timings.receive.p95Ms,
      peakJobs: metrics.uploads.peakJobs,
      capacityRefused: metrics.uploads.refused,
      start,
      peak,
      verified: clients
    };
  } finally {
    clearInterval(tick);
    lag.disable();
    await Promise.all(pending.values());
    await app.close();
  }
}

const base = resolve(".tmp");
await mkdir(base, { recursive: true });
console.log(JSON.stringify({ initial: await settled() }));
for (let round = 1; round <= cycles; round++) {
  for (const config of profiles) {
    const root = await mkdtemp(join(base, "testhistory-attachments-"));
    try {
      const data = await profile(root, config);
      console.log(JSON.stringify({ round, ...data, settled: await settled() }));
    } finally {
      await rm(root, { force: true, recursive: true, maxRetries: 3 });
    }
  }
}
