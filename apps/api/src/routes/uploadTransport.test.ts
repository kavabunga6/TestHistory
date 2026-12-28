import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { it, expect, vi, onTestFinished, afterEach } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";

afterEach(() => vi.unstubAllEnvs());

it("serializes competing creations, rejects conflicting keys and contains scoped replay", async () => {
  const store = createAppStore();
  const app = await createApiApp(store);
  onTestFinished(() => app.close());
  const project = await createProject(app);
  const other = await createProject(app);
  const post = (path: string, payload: object, key = "operation-example-0001") =>
    app.inject({
      method: "POST",
      url: "/api/v1/" + path,
      payload,
      headers: { "idempotency-key": key }
    });
  const path = "projects/" + project.id + "/launches";
  for (const key of ["short", "x".repeat(129), "bad key with spaces"]) {
    expect((await post(path, { name: "one" }, key)).statusCode).toBe(400);
  }
  const launches = await Promise.all(Array.from({ length: 7 }, () => post(path, { name: "one" })));
  expect(launches.filter((response) => response.statusCode === 201)).toHaveLength(1);
  expect(new Set(launches.map((response) => response.json().id)).size).toBe(1);
  expect((await post(path, { name: "changed" })).statusCode).toBe(409);
  const id = launches[0]!.json().id;
  expect((await post("projects/" + other.id + "/launches", { name: "one" })).json().id).not.toBe(
    id
  );
  const endpoint = "launches/" + id + "/uploads/chunked";
  const input = { path: "data.log", totalBytes: 2, totalChunks: 2 };
  const sessions = await Promise.all(Array.from({ length: 8 }, () => post(endpoint, input)));
  expect(sessions.filter((response) => response.statusCode === 201)).toHaveLength(1);
  expect(new Set(sessions.map((response) => response.json().id)).size).toBe(1);
  expect((await post(endpoint, { ...input, totalBytes: 5 })).statusCode).toBe(409);
  expect(store.uploadSessions.size).toBe(1);
  expect(store.launches.size).toBe(2);
});

it("limits gzip input, checks the digest of decoded binary data, keeps JSON routes compatible", async () => {
  vi.stubEnv("UPLOAD_CHUNK_BYTES", "4096");
  const app = await createApiApp();
  onTestFinished(() => app.close());
  const post = (path: string, payload: object) =>
    app.inject({ method: "POST", url: "/api/v1/" + path, payload });
  const project = await createProject(app);
  const launch = (await post("projects/" + project.id + "/launches", { name: "test" })).json();
  const start = "launches/" + launch.id;
  const session = (
    await post(start + "/uploads/chunked", { path: "file.log", totalChunks: 1, totalBytes: 4096 })
  ).json();
  const valid = Buffer.alloc(4096, 65);
  const digest = createHash("sha256").update(valid).digest("hex");
  const url = "/api/v1/uploads/" + session.id;
  const put = (payload: Buffer, headers: Record<string, string> = {}) =>
    app.inject({
      method: "PUT",
      url: url + "/chunks/0?compact=true",
      payload,
      headers: {
        "content-type": "application/octet-stream",
        "content-encoding": "gzip",
        "x-testhistory-path": "file.log",
        "x-testhistory-sha256": digest,
        ...headers
      }
    });
  for (const size of [4097, 16384, 1000000]) {
    expect((await put(gzipSync(Buffer.alloc(size)))).statusCode).toBe(413);
  }
  expect((await put(Buffer.concat([gzipSync(valid), gzipSync(Buffer.alloc(1))]))).statusCode).toBe(
    413
  );
  expect((await put(Buffer.from("malformed"))).statusCode).toBe(400);
  expect((await put(gzipSync(valid), { "x-testhistory-path": "%ff" })).statusCode).toBe(400);
  expect((await put(gzipSync(valid), { "content-encoding": "br" })).statusCode).toBe(415);
  expect((await put(gzipSync(Buffer.alloc(4096)))).statusCode).toBe(400);
  const saved = await put(gzipSync(valid));
  expect(saved.statusCode).toBe(200);
  expect(saved.json()).toEqual({ id: session.id, receivedChunks: 1, receivedBytes: 4096 });
  expect((await app.inject({ url: url + "/session" })).json()).not.toHaveProperty("parts");
  expect((await app.inject({ url: url + "/session?includeParts=true" })).json().parts).toEqual([
    { path: "file.log", index: 0, sha256: digest, bytes: 4096 }
  ]);
  const compressed = (path: string, payload: Buffer) =>
    app.inject({
      method: "POST",
      url: "/api/v1/" + path,
      payload,
      headers: { "content-type": "application/json", "content-encoding": "gzip" }
    });
  const json = start + "/results/json";
  const report = gzipSync(
    JSON.stringify({
      files: [
        {
          path: "a-result.json",
          content: JSON.stringify({ name: "A", uuid: "a", status: "passed" })
        }
      ]
    })
  );
  expect((await compressed(json, gzipSync(Buffer.alloc(1048577)))).statusCode).toBe(413);
  expect((await compressed(json, Buffer.from("not gzip"))).statusCode).toBe(400);
  expect((await compressed("projects", report)).statusCode).toBe(415);
  expect((await compressed(json, report)).json().job.importedResults).toBe(1);
});
