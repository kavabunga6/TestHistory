// Exercise a single long-lived file driver with a constant catalog. Fastify injection
// keeps both the requests and the data inside this process, without a network endpoint.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import * as v8 from "node:v8";

const argument = process.argv[2] ?? "--cycles=60";
const cycles = Number(argument.slice("--cycles=".length));
assert.ok(
  process.argv.length <= 3 && /^--cycles=[1-9]\d{0,3}$/.test(argument) && cycles <= 3000,
  "Expected --cycles=1 through --cycles=3000"
);
for (const name of Object.keys(process.env)) {
  if (/^(TESTHISTORY_|UPLOAD_|ARTIFACT_|DATABASE_URL$)/i.test(name)) delete process.env[name];
}
process.env.NODE_ENV = "test";
const { createApiApp } = await import("../apps/api/dist/app.js");
const { createFileBackedAppStore } = await import("../apps/api/dist/storeFilePersistence.js");
const count = 100;
const startedAt = performance.now();
const cpuStart = process.cpuUsage();
const mib = (bytes) => Math.round((100 * bytes) / 1024 ** 2) / 100;
const listeners = () =>
  ["beforeExit", "SIGINT", "SIGTERM"].map((signal) => process.listenerCount(signal));

function reports(cycle) {
  const files = Array.from({ length: count }, (_, n) => ({
    path: n + "-result.json",
    content: JSON.stringify({
      uuid: "cycle-" + cycle + "-" + n,
      historyId: "history-" + n,
      testCaseId: "case-" + n,
      name: "Synthetic " + n,
      fullName: "synthetic.check." + n,
      status: n % 5 ? "passed" : "failed",
      start: 100,
      stop: 500,
      attachments:
        n === 0
          ? [
              { name: "Log", type: "text/plain", source: "log.txt" },
              { name: "Video", type: "video/mp4", source: "clip.mp4" }
            ]
          : []
    })
  }));
  files.push({ path: "log.txt", content: ("synthetic log line " + cycle + "\n").repeat(48000) });
  files.push({
    path: "clip.mp4",
    content: Buffer.alloc(1024 ** 2, cycle % 250).toString("base64"),
    contentEncoding: "base64"
  });
  return files;
}

async function exercise(send, store, projectId, cycle) {
  const launch = await send("POST", "/projects/" + projectId + "/launches", {
    name: "Cycle " + cycle,
    branch: "synthetic",
    buildNumber: String(cycle),
    commitSha: "feed1234"
  });
  const path = "/launches/" + launch.id;
  const upload = await send("POST", path + "/results/json", { files: reports(cycle) });
  assert.equal(upload.job.importedResults, count);
  assert.equal((await send("POST", path + "/close", {})).status, "closed");
  const refs = [new WeakRef(store.launches.get(launch.id))];
  const objects = [...store.artifacts.values()];
  for (const [file, compression] of [
    ["log.txt", "gzip"],
    ["clip.mp4", "none"]
  ]) {
    const record = objects.find((entry) => entry.path === file);
    assert.equal(record?.compression, compression, file);
    refs.push(new WeakRef(record));
  }
  await send("DELETE", path, undefined, {
    "x-testhistory-actor-id": "project-owner",
    "x-testhistory-project-scope": projectId,
    "x-testhistory-scopes": "launches:write"
  });
  for (const key of [
    "launches",
    "artifacts",
    "pendingLaunchArtifactCleanup",
    "uploadJobs",
    "uploadSessions"
  ]) {
    assert.equal(store[key].size, 0, key + " left behind");
  }
  assert.equal(store.testCases.size, count);
  return refs;
}

async function sample(cycle, file, refs) {
  const tree = await readdir(file + ".objects", { recursive: true, withFileTypes: true });
  assert.ok(
    tree.length <= 256 &&
      tree.every((entry) => entry.isDirectory() && /^[a-f0-9]{2}$/.test(entry.name)),
    "Uncollected artifacts"
  );
  const snapshotBytes = (await stat(file)).size;
  for (let i = 0; i < 3; i++) {
    await setImmediate();
    global.gc();
  }
  const memory = process.memoryUsage();
  const heap = v8.getHeapStatistics();
  const cpp = v8.getCppHeapStatistics?.("brief");
  const cpu = process.cpuUsage(cpuStart);
  const retained = refs.filter((ref) => ref.deref() !== undefined);
  console.log(
    JSON.stringify({
      cycle,
      imported: count * cycle,
      elapsedMs: Math.round(performance.now() - startedAt),
      cpuMs: Math.round((cpu.user + cpu.system) / 1000),
      heapUsedMiB: mib(memory.heapUsed),
      heapTotalMiB: mib(memory.heapTotal),
      heapPhysicalMiB: mib(heap.total_physical_size),
      heapLimitMiB: mib(heap.heap_size_limit),
      cppUsedMiB: cpp ? mib(cpp.used_size_bytes) : null,
      cppResidentMiB: cpp ? mib(cpp.resident_size_bytes) : null,
      v8MallocMiB: mib(heap.malloced_memory),
      globalHandlesBytes: heap.used_global_handles_size,
      nativeContexts: heap.number_of_native_contexts,
      detachedContexts: heap.number_of_detached_contexts,
      codeMiB: mib(v8.getHeapCodeStatistics().code_and_metadata_size),
      externalMiB: mib(memory.external),
      buffersMiB: mib(memory.arrayBuffers),
      rssMiB: mib(memory.rss),
      peakRssMiB: mib(process.resourceUsage().maxRSS * 1024),
      retainedRecords: retained.length,
      objectDirectories: tree.length,
      snapshotBytes,
      resources: process.getActiveResourcesInfo().sort()
    })
  );
  return retained;
}

async function run(file) {
  const store = createFileBackedAppStore(file);
  const api = await createApiApp(store).catch((error) => {
    store.closePersistence();
    throw error;
  });
  async function send(method, path, payload, headers) {
    const response = await api.inject({
      method,
      url: "/api/v1" + path,
      headers,
      payload
    });
    assert.ok(response.statusCode < 300, path + " returned " + response.statusCode);
    return response.json();
  }
  try {
    const project = await send("POST", "/projects", { key: "SYN", name: "Synthetic" });
    const initial = listeners();
    let refs = [];
    for (let cycle = 1; cycle <= cycles; cycle++) {
      refs.push(...(await exercise(send, store, project.id, cycle)));
      assert.deepEqual(listeners(), initial, "API listeners accumulated");
      if (cycle === 1 || cycle % 10 === 0 || cycle === cycles) {
        refs = await sample(cycle, file, refs);
      }
    }
  } finally {
    await api.close();
  }
}

const root = join(process.cwd(), ".tmp");
await mkdir(root, { recursive: true });
const folder = await mkdtemp(join(root, "testhistory-file-profile-"));
const initial = listeners();
try {
  await run(join(folder, "local.json"));
  assert.deepEqual(listeners(), initial, "Store listeners still active after close");
} finally {
  await rm(folder, { recursive: true, force: true });
}
