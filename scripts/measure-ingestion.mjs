// Standalone, synthetic benchmarks. Each measurement gets a fresh process.
// No endpoint, credentials, worktree store or CI job is used.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as yieldThread } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const mib = 1024 * 1024;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function catalog() {
  const { fixture } = await import("./testhistory-cli-fixtures.mjs");
  const { loadCatalog } = await import("./testhistory-cli-input.mjs");
  const cleanups = [];
  const count = 1000;
  try {
    const { root } = fixture({ after: (fn) => cleanups.push(fn) }, { count });
    global.gc();
    const start = performance.now();
    const report = loadCatalog(root, { expectedResults: count, minScreenshots: count });
    let wireBytes = 0;
    const digest = createHash("sha256");
    for (const files of report.batches) {
      const body = JSON.stringify({ files });
      wireBytes += Buffer.byteLength(body);
      digest.update(body);
    }
    return {
      ms: performance.now() - start,
      count,
      batches: report.batches.length,
      wireBytes,
      digest: digest.digest("hex")
    };
  } finally {
    for (const fn of cleanups) fn();
  }
}

async function assembly() {
  const { assembleFile } = await import("../apps/api/dist/routes/uploadChunked.js");
  const chunkSize = 2 * mib;
  const totalChunks = 64;
  const chunk = Buffer.alloc(chunkSize, 42);
  const bytes = chunkSize * totalChunks;
  const digest = hash(chunk);
  const chunks = new Map(
    Array.from({ length: totalChunks }, (_, i) => [
      i,
      { storage: "object", storageKey: "test/unknown/" + i, bytes: chunkSize, sha256: digest }
    ])
  );
  let inFlight = 0;
  let maxInFlight = 0;
  const provider = {
    async getObject(key) {
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await yieldThread();
      inFlight--;
      return {
        body: Buffer.from(chunk),
        compression: "none",
        key,
        originalBytes: chunkSize,
        sha256: digest,
        storedBytes: chunkSize
      };
    }
  };
  global.gc();
  const start = performance.now();
  const body = await assembleFile(
    { path: "video.mp4", chunks, totalChunks, receivedChunks: totalChunks, receivedBytes: bytes },
    provider
  );
  const ms = performance.now() - start;
  assert.equal(body.byteLength, bytes);
  for (let i = 0; i < bytes; i += chunkSize)
    assert.ok(body.subarray(i, i + chunkSize).equals(chunk));
  return { ms, bytes, maxInFlight };
}

async function snapshot() {
  const { createFileBackedAppStore } = await import("../apps/api/dist/storeFilePersistence.js");
  const { newTestCaseRecord } = await import("../apps/api/dist/storeTestCaseSync.js");
  const root = mkdtempSync(join(tmpdir(), "th-measure-"));
  const file = join(root, "store.json");
  try {
    const store = createFileBackedAppStore(file, { autosaveMs: 60000 });
    try {
      const count = 10000;
      for (let i = 0; i < count; i++) {
        const id = "case-" + i;
        store.testCases.set(id, newTestCaseRecord("example", id, { name: "Synthetic " + i }));
      }
      global.gc();
      const start = performance.now();
      store.flushPersistence();
      const ms = performance.now() - start;
      return { ms, count, bytes: statSync(file).size };
    } finally {
      store.closePersistence();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const cases = { catalog, assembly, snapshot };
if (process.argv[2] === "--sample") {
  const task = process.argv[3];
  assert.ok(Object.hasOwn(cases, task));
  const result = await cases[task]();
  console.log(JSON.stringify({ ...result, peakRssMiB: process.resourceUsage().maxRSS / 1024 }));
} else {
  const median = (values) => Math.round(values.sort((a, b) => a - b)[1] * 10) / 10;
  for (const task of Object.keys(cases)) {
    const samples = Array.from({ length: 3 }, () =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ["--expose-gc", fileURLToPath(import.meta.url), "--sample", task],
          { encoding: "utf8", timeout: 120000, windowsHide: true }
        )
      )
    );
    const ms = median(samples.map((s) => s.ms));
    const peakRssMiB = median(samples.map((s) => s.peakRssMiB));
    console.log(JSON.stringify({ task, ...samples[1], ms, peakRssMiB }));
  }
}
