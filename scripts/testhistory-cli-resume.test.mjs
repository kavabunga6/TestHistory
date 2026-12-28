import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { env, fixture } from "./testhistory-cli-fixtures.mjs";
import { createClient, loadCatalog, upload } from "./testhistory-cli.mjs";
import { setTimeout as delay } from "node:timers/promises";
import {
  encodeUpload,
  uploadWithRetry,
  planTransfer,
  transferReport
} from "./testhistory-cli-resume.mjs";
import { sha256 } from "./testhistory-cli-input.mjs";

function reportWithLog(t, size) {
  const f = fixture(t);
  const source = "трасса.log";
  f.results[0].attachments.push({ name: "log", type: "text/plain", source });
  writeFileSync(join(f.root, source), Buffer.alloc(size, 65));
  writeFileSync(join(f.root, "native-0-result.json"), JSON.stringify(f.results[0]));
  return f;
}

test("allows progress beyond the idle timeout, rejects a stalled block and bounds detailed result JSON", async () => {
  const url = "/api/v1/artifacts/test/content";
  function stream(ms) {
    return createClient(env, {
      timeoutMs: 250,
      fetchImpl: async (_url, { signal }) => ({
        status: 200,
        headers: new Headers(),
        body: (async function* () {
          for (let i = 0; i < 6; i++) {
            await delay(ms, undefined, { signal });
            yield Buffer.from("ok");
          }
        })()
      })
    });
  }
  assert.equal((await stream(60).request("GET", url, undefined, 12)).length, 12);
  await assert.rejects(stream(1000).request("GET", url, undefined, 12), /RESPONSE_READ_FAILED/);
  const description = "x".repeat(5 * 1024 ** 2);
  const client = createClient(env, {
    fetchImpl: async () => new Response(JSON.stringify({ description, raw: { description } }))
  });
  assert.equal(
    (await client.request("GET", "/api/v1/launches/id/results/uuid")).description.length,
    description.length
  );
  await assert.rejects(client.request("GET", "/api/v1/launches/id"), /RESPONSE_TOO_LARGE/);
});

test("resumes a nearly complete session with more than 8 MiB of file and part metadata", async () => {
  const bytes = Buffer.from("data");
  const digest = sha256(bytes);
  const prefix = "a".repeat(240) + "/" + "b".repeat(225);
  const files = Array.from({ length: 9000 }, (_, i) => ({
    path: prefix + String(i).padStart(4, "0") + "-attachment.txt",
    totalBytes: bytes.length,
    totalChunks: 1
  }));
  const parts = files.slice(0, -1).map(({ path }) => ({
    path,
    index: 0,
    bytes: bytes.length,
    sha256: digest
  }));
  const session = JSON.stringify({
    id: "session",
    launchId: "launch",
    status: "open",
    receivedChunks: parts.length,
    parts,
    files
  });
  assert.ok(Buffer.byteLength(session) > 8 * 1024 ** 2);
  const putPaths = [];
  const job = { id: "job", launchId: "launch", status: "completed" };
  const url = "/api/v1/uploads/session/session?includeParts=true";
  const client = createClient(env, {
    fetchImpl: async (target, options) => {
      if (target.endsWith(url)) return new Response(session);
      if (options.method === "PUT") {
        putPaths.push(decodeURIComponent(options.headers["x-testhistory-path"]));
        return Response.json({ id: "session" });
      }
      if (target.endsWith("/complete"))
        return Response.json({ accepted: true, session: { id: "session" }, job });
      if (target.endsWith("/uploads/job")) return Response.json(job);
      throw new Error("Unexpected request");
    }
  });
  const progress = [];
  const result = await transferReport(
    client,
    { id: "launch", status: "open" },
    {
      transferFiles: files.map(({ path }) => ({ path, bytes, size: bytes.length, sha256: digest }))
    },
    { state: { sessionId: "session" } },
    { files, totalChunks: files.length, chunkBytes: 1024, compression: "none" },
    (value) => progress.push(value)
  );
  assert.deepEqual(result, job);
  assert.deepEqual(putPaths, [files.at(-1).path]);
  assert.deepEqual(progress.at(-2), { sentChunks: 1, reusedChunks: 8999, wireBytes: bytes.length });

  const oversized = createClient(env, {
    fetchImpl: async () =>
      new Response("{}", { headers: { "content-length": String(32 * 1024 ** 2 + 1) } })
  });
  await assert.rejects(oversized.request("GET", url), /RESPONSE_TOO_LARGE/);
});

test("rejects an oversized compatibility file before opening a launch", (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, "environment.properties"), Buffer.alloc(8 * 1024 ** 2 + 1));
  assert.throws(
    () => loadCatalog(f.root, { transport: "chunked", expectedResults: f.results.length }),
    /UNSAFE_OR_OVERSIZED_INPUT/
  );
});

test("automatic transport respects JSON limits and scans large files with bounded buffers", async (t) => {
  const f = reportWithLog(t, 8 * 1024 * 1024 + 1);
  assert.throws(() => loadCatalog(f.root, f.options), /UNSAFE_OR_OVERSIZED_INPUT/);
  const catalog = loadCatalog(f.root, { ...f.options, transport: "auto" });
  assert.equal(catalog.chunked, true);
  const file = catalog.referenced.get("трасса.log");
  assert.equal(file.bytes, undefined);
  for (const size of [1024 * 1024, 262143, 8000000]) {
    let sum = 0;
    for (const chunk of file.readParts(size)) {
      sum += chunk.length;
      assert.ok(chunk.length <= size);
    }
    assert.equal(sum, file.size);
  }
  writeFileSync(join(f.root, file.path), "changed");
  assert.throws(() => [...file.readParts(1)], /INPUT_CHANGED/);
  for (const size of [0, 1, 1023, 1024, 4097, 1048576]) {
    const body = Buffer.alloc(size, 65);
    const encoded = await encodeUpload(body, "auto", size);
    assert.ok(encoded.body.length <= size);
    assert.deepEqual(encoded.encoding ? gunzipSync(encoded.body) : encoded.body, body);
  }
});

test("only retries safe checkpointed requests, observes the retry budget and preserves identity", async () => {
  for (const retries of [0, 1, 2, 5])
    for (const code of [
      "TRANSPORT_FAILED",
      "HTTP_503",
      "HTTP_408",
      "HTTP_429",
      "UPLOAD_WORKER_TIMEOUT",
      "HTTP_401",
      "HTTP_400",
      "HTTP_409",
      "HTTP_403",
      "INPUT_CHANGED",
      "RESUME_CHECKSUM_MISMATCH"
    ]) {
      let calls = 0;
      const waits = [];
      const send = async (options) => {
        assert.equal(options.previousResumeId, calls ? "stable" : undefined);
        calls++;
        throw Object.assign(new Error(code), { code, receipt: { resumeId: "stable" } });
      };
      await assert.rejects(
        uploadWithRetry({ resumeFile: "file", retries }, send, async (time) => waits.push(time)),
        new RegExp(code)
      );
      const retryable = [
        "TRANSPORT_FAILED",
        "HTTP_503",
        "HTTP_408",
        "HTTP_429",
        "UPLOAD_WORKER_TIMEOUT"
      ].includes(code);
      assert.equal(calls, 1 + (retryable ? retries : 0));
      assert.deepEqual(
        waits,
        Array.from({ length: calls - 1 }, (_, i) => 1000 * 2 ** i)
      );
    }
  await assert.rejects(
    uploadWithRetry({ retries: 1 }, () => {}),
    /RETRIES_REQUIRE_CHECKPOINT/
  );
  await assert.rejects(
    uploadWithRetry({ retries: 6 }, () => {}),
    /INVALID_LIMIT/
  );
});

async function checkReportAccess(app, store, localEnv, options, fetchImpl) {
  const projectId = localEnv.TESTHISTORY_PROJECT_ID;
  const [token] = store.projects.get(projectId).accessSettings.apiTokens;
  const original = token.scopes;
  const lastUsed = token.lastUsedAt;
  const base = "/api/v1/artifacts/upload-policy";
  const policy = base + "?resumableProjectId=" + encodeURIComponent(projectId);
  const request = (url) =>
    app.inject({
      method: "GET",
      url,
      headers: { authorization: "Bearer " + localEnv.TESTHISTORY_TOKEN }
    });
  assert.equal((await request(base)).statusCode, 200);
  for (const suffix of [
    "?verifyAttachments=false",
    "?resumableProjectId=",
    "?resumableProjectId=bad%2Fname"
  ])
    assert.equal((await request(base + suffix)).statusCode, 400);
  assert.equal((await request(base + "?resumableProjectId=wrong")).statusCode, 403);
  assert.equal((await app.inject({ method: "GET", url: policy })).statusCode, 403);
  for (let mask = 0; mask < 2 ** original.length; mask++) {
    token.scopes = original.filter((_, n) => mask & (1 << n));
    for (const attachments of [true, false]) {
      const expected = original.every(
        (s) => token.scopes.includes(s) || (!attachments && s === "artifacts:read")
      );
      const response = await request(policy + "&verifyAttachments=" + attachments);
      assert.equal(response.statusCode, expected ? 200 : 403);
      assert.match(response.headers["cache-control"], /no-store/);
      assert.equal(response.body.includes(localEnv.TESTHISTORY_TOKEN), false);
    }
    if (token.scopes.length === original.length - 1) {
      await assert.rejects(upload(options, { env: localEnv, fetchImpl }), (error) => {
        assert.equal(error.code, "HTTP_403");
        assert.equal(error.receipt.stage, "preflight");
        assert.equal(error.receipt.launchId, undefined);
        return true;
      });
    }
    assert.equal(token.lastUsedAt, lastUsed);
    assert.equal(store.launches.size + store.uploadSessions.size + store.uploadJobs.size, 0);
  }
  token.scopes = original;
  token.status = "revoked";
  assert.equal((await request(policy)).statusCode, 403);
  token.status = "active";
}

const apiModule = process.env.TESTHISTORY_TEST_API_MODULE ?? resolve("apps/api/dist/app.js");
test(
  "lost acknowledgements and server restarts on every mutation reuse a single launch, session, job and verified report",
  { skip: !existsSync(apiModule) },
  async (t) => {
    const f = reportWithLog(t, 1024 * 1024 + 1);
    const stateDir = fixture(t).root;
    const settings = {
      NODE_ENV: "production",
      UPLOAD_CHUNK_BYTES: "262144",
      TESTHISTORY_WORKER_TOKEN: randomUUID(),
      TESTHISTORY_BOOTSTRAP_ADMIN_EMAIL: "resume@example.invalid",
      TESTHISTORY_BOOTSTRAP_ADMIN_PASSWORD: randomUUID()
    };
    for (const [key, value] of Object.entries(settings)) {
      const old = process.env[key];
      process.env[key] = value;
      t.after(() => {
        if (old === undefined) delete process.env[key];
        else process.env[key] = old;
      });
    }
    const { createApiApp } = await import(pathToFileURL(apiModule).href);
    const { createFileBackedAppStore } = await import(
      pathToFileURL(join(dirname(apiModule), "storeFilePersistence.js")).href
    );
    let app, store;
    async function restart() {
      if (app) await app.close();
      store = createFileBackedAppStore(join(stateDir, "store.json"));
      app = await createApiApp(store);
      app.log.level = "silent";
    }
    await restart();
    t.after(() => app.close());
    async function post(url, payload, token) {
      const response = await app.inject({
        method: "POST",
        url,
        payload,
        headers: token ? { authorization: "Bearer " + token } : {}
      });
      assert.ok(
        response.statusCode >= 200 && response.statusCode < 300,
        url + " " + response.statusCode
      );
      return response.json();
    }
    const login = await post("/api/v1/auth/login", {
      email: settings.TESTHISTORY_BOOTSTRAP_ADMIN_EMAIL,
      password: settings.TESTHISTORY_BOOTSTRAP_ADMIN_PASSWORD
    });
    const project = await post(
      "/api/v1/projects",
      { key: "RESUME", name: "Resume" },
      login.session.token
    );
    const token = await post(
      "/api/v1/projects/" + project.id + "/settings/access/tokens",
      {
        name: "Resume test",
        ownerSubject: "ci-fixture",
        scopes: [
          "launches:write",
          "uploads:write",
          "uploads:read",
          "launches:read",
          "results:read",
          "artifacts:read"
        ]
      },
      login.session.token
    );
    const localEnv = {
      ...env,
      TESTHISTORY_PROJECT_ID: project.id,
      TESTHISTORY_TOKEN: token.secret
    };
    const options = {
      ...f.options,
      waitMs: 2000,
      resumeFile: join(stateDir, "resume.json"),
      output: join(stateDir, "receipt.json")
    };
    const writes = new Set();
    let wireBytes = 0,
      compressed = 0;
    async function fetchImpl(url, init) {
      const target = new URL(url);
      const path = target.pathname;
      const response = await app.inject({
        method: init.method,
        url: path + target.search,
        headers: init.headers,
        ...(init.body !== undefined ? { payload: init.body } : {})
      });
      if (response.statusCode >= 300)
        return new Response(response.rawPayload, { status: response.statusCode });
      if (init.method === "PUT") {
        wireBytes += init.body.length;
        if (init.headers["content-encoding"] === "gzip") compressed++;
      }
      if (path.endsWith("/complete"))
        await post(
          "/api/v1/uploads/" + response.json().job.id + "/process",
          {},
          settings.TESTHISTORY_WORKER_TOKEN
        );
      if (init.method !== "GET") {
        const id = path + " " + (init.headers["x-testhistory-path"] ?? "");
        if (!writes.has(id)) {
          writes.add(id);
          throw new Error("simulate lost acknowledgement after a durable write");
        }
      }
      const body =
        response.headers["content-encoding"] === "gzip"
          ? gunzipSync(response.rawPayload)
          : response.rawPayload;
      return new Response(body, { status: response.statusCode, headers: response.headers });
    }
    await checkReportAccess(app, store, localEnv, options, fetchImpl);
    let receipt;
    for (let attempt = 0; attempt < 20 && !receipt; attempt++) {
      try {
        receipt = await upload(options, { env: localEnv, fetchImpl });
      } catch (error) {
        assert.equal(error.code, "TRANSPORT_FAILED", JSON.stringify(error.receipt));
        assert.ok(
          store.launches.size === 1 && store.uploadSessions.size <= 1 && store.uploadJobs.size <= 1
        );
        const checkpoint = readFileSync(options.resumeFile, "utf8");
        for (const value of [
          token.secret,
          settings.TESTHISTORY_WORKER_TOKEN,
          localEnv.TESTHISTORY_BASE_URL,
          f.root,
          "трасса.log"
        ])
          assert.equal(checkpoint.includes(value), false);
        // Lose the next policy request as well. A retry must retain the IDs it has
        // already committed locally, even before a new response from the server.
        const saved = JSON.parse(checkpoint);
        if (saved.launchId) {
          await assert.rejects(
            upload(options, {
              env: localEnv,
              fetchImpl: async () => new Response(null, { status: 503 })
            }),
            { code: "HTTP_503" }
          );
          const failed = JSON.parse(readFileSync(options.output, "utf8"));
          assert.equal(failed.stage, "preflight");
          assert.equal(failed.launchId, saved.launchId);
          assert.equal(
            failed.launchUrl,
            localEnv.TESTHISTORY_WEB_URL + "/#launch/" + saved.launchId
          );
          assert.equal(failed.sessionId, saved.sessionId);
          assert.equal(readFileSync(options.resumeFile, "utf8"), checkpoint);
        }
        await restart();
      }
    }
    assert.equal(receipt?.status, "UPLOADED_AND_VERIFIED");
    assert.equal(receipt.verifiedAttachments, 2);
    assert.equal(receipt.reusedChunks, 7);
    assert.equal(writes.size, 11);
    assert.equal(compressed, 4);
    assert.ok(wireBytes < 20000);
    assert.equal(store.launches.size, 1);
    assert.equal(store.uploadJobs.size, 1);
    assert.equal(store.uploadSessions.size, 1);
    assert.equal(store.launches.get(receipt.launchId).results.length, 1);
    writeFileSync(join(f.root, "трасса.log"), "different input");
    await assert.rejects(upload(options, { env: localEnv, fetchImpl }), /RESUME_INPUT_MISMATCH/);
    assert.equal(store.launches.size, 1);
  }
);

test("negotiates per-file and aggregate parser limits independently of binary attachment sizes", async () => {
  for (const size of [0, 1, 19, 20, 21, 32])
    for (const extra of [0, 11, 12, 13, 20]) {
      const client = {
        request: async () => ({
          binaryChunks: true,
          resumableUploads: true,
          maxArtifactBytes: 256,
          maxUploadChunks: 500,
          maxUploadSessionBytes: 512,
          maxMetadataFileBytes: 20,
          maxMetadataBytes: 32,
          chunkBytes: 32
        })
      };
      const catalog = {
        referenced: new Map(),
        transferFiles: [
          { path: "a-result.json", size },
          { path: "dir/history/history.json", size: extra },
          { path: "b.mp4", size: 200 }
        ]
      };
      let saved = false;
      const plan = planTransfer(
        client,
        catalog,
        {
          state: {},
          save() {
            saved = true;
          }
        },
        { compression: "auto", projectId: "project-1" }
      );
      const valid = size <= 20 && extra + size <= 32;
      if (valid) await plan;
      else await assert.rejects(plan, { code: "SERVER_UPLOAD_LIMIT" });
      assert.equal(saved, valid);
    }
});
