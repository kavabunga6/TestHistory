import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createLaunch } from "../appTestHelpers.js";
import { parseByteRange } from "./byteRange.js";
import { metadataUsage } from "./uploadMetadata.js";
import { defaultArtifactPolicy } from "@testhistory/artifacts";
import {
  maxMetadataFileBytes,
  maxMetadataBytes,
  reserveUploadCapacity
} from "../uploadCapacity.js";
import { validateChunkedUploadFiles } from "./uploadChunkValidation.js";
import { createAppStore } from "../store.js";

it("limits declared, undeclared and concurrent Allure metadata independently of large binary uploads", () => {
  const policy = defaultArtifactPolicy();
  for (const path of [
    "x-result.json",
    "x-container.json",
    "plan/executor.json",
    "categories.json",
    "history/old.json",
    "dir/ENVIRONMENT.properties",
    "trace.mp4"
  ]) {
    for (const delta of [-1, 0, 1]) {
      const file = { path, receivedBytes: maxMetadataFileBytes - 1, totalChunks: 2 };
      const denied = delta > 0 && path !== "trace.mp4";
      expect(metadataUsage([file], { file, bytes: delta + 1 }) === undefined).toBe(denied);
      expect(
        !!validateChunkedUploadFiles(
          [{ ...file, totalBytes: maxMetadataFileBytes + delta }],
          policy
        )
      ).toBe(denied);
    }
  }
  const files = Array.from({ length: maxMetadataBytes / maxMetadataFileBytes }, (_, i) => ({
    path: i + "-result.json",
    totalChunks: 1,
    totalBytes: maxMetadataFileBytes
  }));
  expect(metadataUsage(files)).toBe(maxMetadataBytes);
  expect(
    validateChunkedUploadFiles(
      [...files, { path: "executor.json", totalChunks: 1, totalBytes: 1 }],
      policy
    )
  ).toContain("metadata");
  const store = createAppStore();
  const release = reserveUploadCapacity(store, maxMetadataBytes, policy, maxMetadataBytes)!;
  expect(reserveUploadCapacity(store, 1, policy, 1)).toBeUndefined();
  release();
  release();
  const next = reserveUploadCapacity(store, 1, policy, 1)!;
  expect(next).toBeTypeOf("function");
  next();
});

afterEach(() => vi.unstubAllEnvs());

it("maps generated boundaries and suffixes to single inclusive intervals", () => {
  for (const size of [0, 1, 2, 17, 255, 1_000_000]) {
    for (const start of [0, 1, Math.floor(size / 2), Math.max(0, size - 1), size, size + 1]) {
      for (const last of [0, 1, Math.max(0, start - 1), start, size, size + 1]) {
        const expected =
          start >= size || last < start ? "invalid" : { start, end: Math.min(size - 1, last) };
        expect(parseByteRange("bytes=" + start + "-" + last, size)).toEqual(expected);
      }
      expect(parseByteRange("bytes=" + start + "-", size)).toEqual(
        start >= size ? "invalid" : { start, end: size - 1 }
      );
      expect(parseByteRange("bytes=-" + start, size)).toEqual(
        !size || !start ? "invalid" : { start: Math.max(0, size - start), end: size - 1 }
      );
    }
    for (const spec of [
      "bytes=-",
      "bytes=NaN-2",
      "bytes=1-2,3-4",
      "bytes=1--2",
      "bytes=999999999999999999-"
    ])
      expect(parseByteRange(spec, size)).toBe("invalid");
  }
  expect(parseByteRange("lines=0-4", 50)).toBeUndefined();
});

it("streams a mixed batch, removes failed staging files and supports authenticated random access", async () => {
  const root = await mkdtemp(join(tmpdir(), "th-stream-"));
  const store = createFileBackedAppStore(join(root, "store.json"));
  const app = await createApiApp(store);
  onTestFinished(async () => {
    await app.close();
    await rm(root, { force: true, recursive: true });
  });
  vi.stubEnv("TESTHISTORY_UPLOAD_SPOOL_DIR", root);
  const launch = await createLaunch(app);
  const object = store.artifactObjects;
  const streamed = vi.spyOn(object, "putObjectStream");
  const bytes = Buffer.alloc(1024 ** 2 + 91);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7) % 251;
  const log = Buffer.alloc(bytes.length, 65);
  const metadata = Buffer.from(
    JSON.stringify({
      name: "mixed",
      uuid: "v1",
      status: "passed",
      steps: [
        {
          name: "Recording",
          attachments: [
            {
              name: "movie",
              source: "file.mp4",
              type: "video/mp4",
              previewUrl: "https://example.invalid/untrusted"
            }
          ]
        }
      ],
      attachments: [
        { name: "movie", source: "file.mp4", type: "video/mp4" },
        { name: "text", source: "file.log", type: "text/plain" }
      ]
    })
  );
  const parts = [
    ["file.mp4", bytes],
    ["mixed-result.json", metadata],
    ["file.log", log]
  ] as const;
  const step = 249311;
  const post = (path: string, payload?: object) =>
    app.inject({ method: "POST", url: "/api/v1/" + path, ...(payload ? { payload } : {}) });
  const session = await post("launches/" + launch.id + "/uploads/chunked", {
    files: parts.map(([path, b]) => ({
      path,
      totalBytes: b.length,
      totalChunks: Math.ceil(b.length / step)
    }))
  });
  expect(session.statusCode).toBe(201);
  const id = session.json().id;
  for (const [path, b] of parts) {
    for (let index = Math.ceil(b.length / step) - 1; index >= 0; index--) {
      const content = b.subarray(index * step, (index + 1) * step).toString("base64");
      const response = await app.inject({
        method: "PUT",
        url: "/api/v1/uploads/" + id + "/chunks/" + index,
        payload: { path, content, contentEncoding: "base64" }
      });
      expect(response.statusCode).toBe(200);
    }
  }
  expect((await post("uploads/" + id + "/complete")).statusCode).toBe(202);
  const action = "uploads/" + store.uploadSessions.get(id)!.completedJobId + "/process";
  const original = object.getObject;
  vi.spyOn(object, "getObject")
    .mockImplementationOnce(async (...args) => original(...args))
    .mockImplementationOnce(async (...args) => {
      const response = await original(...args);
      response!.body[0] = response!.body[0]! ^ 1;
      return response;
    });
  expect((await post(action)).statusCode).toBe(409);
  expect(store.artifacts.size).toBe(0);
  const spool = async () =>
    (await readdir(root)).filter((name) => name.startsWith("testhistory-spool-"));
  expect(await spool()).toEqual([]);
  const done = await post(action);
  expect(done.statusCode).toBe(200);
  expect(done.json().job).toMatchObject({ status: "completed", importedResults: 1 });
  expect(streamed).toHaveBeenCalledTimes(2);
  const details = await app.inject({ url: "/api/v1/launches/" + launch.id + "/results/v1" });
  expect(details.statusCode).toBe(200);
  const video = [...store.artifacts.values()].find((record) => record.path === "file.mp4")!;
  for (const entry of [details.json().attachments[0], details.json().steps[0].attachments[0]]) {
    expect(entry).toMatchObject({ type: "video/mp4", preview: { artifactId: video.id } });
    expect(entry).not.toHaveProperty("previewUrl");
  }
  expect((await post(action)).json().idempotent).toBe(true);
  expect(await spool()).toEqual([]);
  for (const [path, b] of parts) {
    const item = [...store.artifacts.values()].find((record) => record.path === path)!;
    const url = "/api/v1/artifacts/" + item.id + "/content";
    expect(item.sha256).toBe(createHash("sha256").update(b).digest("hex"));
    const head = await app.inject({ url, method: "HEAD" });
    const whole = await app.inject({ url });
    if (path === "file.log") {
      expect(head.headers["content-encoding"]).toBe("gzip");
      expect(gunzipSync(whole.rawPayload).equals(b)).toBe(true);
      expect((await app.inject({ url, headers: { range: "bytes=0-2" } })).statusCode).toBe(200);
    } else {
      expect(whole.rawPayload.equals(b)).toBe(true);
      expect(head.headers["accept-ranges"]).toBe("bytes");
      const length = b.length;
      for (const [range, start, end] of [
        ["bytes=7-12", 7, 12],
        ["bytes=-17", length - 17, length - 1],
        ["bytes=" + (length - 1) + "-", length - 1, length - 1]
      ] as const) {
        const response = await app.inject({ url, headers: { range } });
        expect(response.statusCode).toBe(206);
        expect(response.headers["content-range"]).toBe("bytes " + start + "-" + end + "/" + length);
        expect(response.rawPayload.equals(b.subarray(start, end + 1))).toBe(true);
      }
      const invalid = await app.inject({ url, headers: { range: "bytes=" + length + "-" } });
      expect(invalid.statusCode).toBe(416);
      expect(invalid.headers["content-range"]).toBe("bytes */" + length);
      expect(
        (await app.inject({ url, headers: { range: "bytes=0-1", "if-range": "stale" } })).statusCode
      ).toBe(200);
    }
  }
}, 20000);
