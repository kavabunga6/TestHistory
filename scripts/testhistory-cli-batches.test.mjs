import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate as yieldThread } from "node:timers/promises";
import { createClient, upload } from "./testhistory-cli.mjs";
import { MAX_BATCH, planBatches } from "./testhistory-cli-input.mjs";
import { env, fakeApi, fixture } from "./testhistory-cli-fixtures.mjs";

const wire = ({ path, bytes }) => ({
  path,
  content: bytes.toString("base64"),
  contentEncoding: "base64"
});
const bodyBytes = (files) => Buffer.byteLength(JSON.stringify({ files }));

// Deliberately serialize the candidate for every addition as a small independent oracle.
function expectedBatches(groups, limit) {
  const batches = [];
  let batch = new Map();
  for (const files of groups) {
    const next = new Map([...batch, ...files.map((file) => [file.path, wire(file)])]);
    if (bodyBytes([...next.values()]) > limit) {
      batches.push([...batch.values()]);
      batch = new Map(files.map((file) => [file.path, wire(file)]));
    } else batch = next;
  }
  batches.push([...batch.values()]);
  return batches;
}

test("generated batches match exact UTF-8 bytes, preserve group order and repeat shared attachments only across requests", () => {
  let seed = 0x7d222;
  function pick(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  }
  for (let i = 0; i < 160; i++) {
    const make = (path) => ({ path, bytes: Buffer.alloc(pick(230), pick(256)) });
    const files = Array.from({ length: 5 }, (_, n) => make('путь/🎛️-"' + n + ".png"));
    const results = Array.from({ length: 2 + pick(15) }, (_, n) => ({
      group: [make(n + "-result.json"), ...files.filter(() => pick(5) < 2)]
    }));
    const metadata = [make("environment.properties"), make("executor.json")];
    const groups = [...results.map((r) => r.group), ...metadata.map((m) => [m])];
    const max = Math.max(1024, ...groups.map((g) => bodyBytes(g.map(wire))));
    const limit = i % 2 ? max : max + pick(1000);
    const actual = planBatches(results, metadata, limit);
    assert.deepEqual(actual, expectedBatches(groups, limit));
    for (const batch of actual) assert.ok(bodyBytes(batch) <= limit);
  }
});

test("exact body boundary works and one-byte overflows fail before any upload", () => {
  const file = { path: "результат.json", bytes: Buffer.alloc(1001) };
  const n = bodyBytes([wire(file)]);
  assert.equal(planBatches([{ group: [file] }], [], n).length, 1);
  assert.throws(() => planBatches([{ group: [file] }], [], n - 1), /RESULT_GROUP_TOO_LARGE/);
  assert.throws(() => planBatches([], [file], n - 1), /METADATA_FILE_TOO_LARGE/);
});

test("a tiny 5001-file catalog splits at the API file count and keeps all referenced evidence", () => {
  const files = Array.from({ length: 5001 }, (_, i) => ({ path: String(i), bytes: Buffer.of(1) }));
  const results = files.map((file) => ({ group: [file] }));
  assert.deepEqual(
    planBatches(results, [], MAX_BATCH).map((b) => b.length),
    [5000, 1]
  );
  assert.throws(() => planBatches([{ group: files }], [], MAX_BATCH), /RESULT_GROUP_TOO_LARGE/);
  assert.deepEqual(
    planBatches(
      [{ group: files.slice(0, 4999) }, { group: [files[0], ...files.slice(4999)] }],
      [],
      MAX_BATCH
    ).map((b) => b.length),
    [4999, 3]
  );
});

test("readbacks have bounded concurrency and a shared attachment is downloaded once", async (t) => {
  const f = fixture(t, { count: 9 });
  for (const r of f.results) {
    r.steps[0].attachments[0].source = "images/native-0.png";
    writeFileSync(join(f.root, r.uuid + "-result.json"), JSON.stringify(r));
  }
  const api = fakeApi();
  let active = 0,
    peak = 0,
    downloads = 0;
  const fetchImpl = async (url, options) => {
    if (url.endsWith("/close")) assert.equal(active, 0);
    if (url.endsWith("/content")) downloads++;
    peak = Math.max(peak, ++active);
    await yieldThread();
    try {
      return await api.fetchImpl(url, options);
    } finally {
      active--;
    }
  };
  const result = await upload(f.options, { env, fetchImpl });
  assert.equal(result.verifiedResults, 9);
  assert.equal(result.verifiedAttachments, 1);
  assert.equal(downloads, 1);
  assert.ok(peak > 1 && peak <= 4);
  assert.ok(api.closed);
});

test("failed parallel verification waits for started reads and never closes the launch", async (t) => {
  const f = fixture(t, { count: 9 });
  const api = fakeApi();
  let active = 0,
    details = 0;
  const fetchImpl = async (url, options) => {
    if (url.includes("/results/native-")) details++;
    if (url.endsWith("/native-0")) return new Response(null, { status: 503 });
    ++active;
    await yieldThread();
    try {
      return await api.fetchImpl(url, options);
    } finally {
      active--;
    }
  };
  await assert.rejects(upload(f.options, { env, fetchImpl }), /HTTP_503/);
  assert.equal(active, 0);
  assert.ok(details <= 4);
  assert.equal(api.closed, false);
});

test("rejected responses release the transport without reading a remote error body", async () => {
  for (const status of [200, 207, 403, 503]) {
    let cancelled = false;
    const client = createClient(env, {
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled = true;
            }
          }),
          { status, headers: { "content-length": String(MAX_BATCH + 1) } }
        )
    });
    await assert.rejects(
      client.request("GET", "/health"),
      status === 200 ? /RESPONSE_TOO_LARGE/ : new RegExp("HTTP_" + status)
    );
    assert.ok(cancelled);
  }
});
