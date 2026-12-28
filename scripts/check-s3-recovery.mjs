// A disposable loopback S3 server is required. Never pick up the deployment bucket
// or default credential chain. Only touch a new bucket created by this invocation.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { gunzipSync } from "node:zlib";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  ListMultipartUploadsCommand,
  S3Client
} from "@aws-sdk/client-s3";

const endpoint = process.env.TESTHISTORY_TEST_S3_ENDPOINT;
const accessKeyId = process.env.TESTHISTORY_TEST_S3_ACCESS;
const secretAccessKey = process.env.TESTHISTORY_TEST_S3_SECRET;
assert.ok(
  endpoint &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(endpoint) &&
    accessKeyId &&
    secretAccessKey,
  "Provide a throwaway loopback S3 endpoint and explicit test credentials"
);
for (const key of Object.keys(process.env)) {
  if (/^(TESTHISTORY_|UPLOAD_|ARTIFACT_|DATABASE_URL$|AWS_|S3_|PG[A-Z])/.test(key))
    delete process.env[key];
}
process.env.NODE_ENV = "test";
const { createApiApp } = await import("../apps/api/dist/app.js");
const { createS3ArtifactObjectStore } = await import("../apps/api/dist/s3ArtifactObjectStore.js");
const { multipartCleanupStats } = await import("../apps/api/dist/s3Multipart.js");
const { createFileBackedAppStore } = await import("../apps/api/dist/storeFilePersistence.js");
const { createBackupKey } = await import("../apps/api/dist/operations/backupArchive.js");
const { createEncryptedBackup, restoreEncryptedBackup } =
  await import("../apps/api/dist/operations/encryptedBackup.js");
const { restoreNamespace, restoreS3Objects } =
  await import("../apps/api/dist/operations/backupS3.js");

const clientConfig = {
  endpoint,
  forcePathStyle: true,
  region: "us-east-1",
  credentials: { accessKeyId, secretAccessKey },
  maxAttempts: 1
};
const client = new S3Client(clientConfig);

// MinIO can reset a keep-alive socket after rejecting a conditional PUT
// before reading its body. Use a separate writer for the collision and
// verify the original bytes with the reader's independent connection.
async function expectConflict(write) {
  const writer = new S3Client(clientConfig);
  try {
    await assert.rejects(
      write(writer),
      (error) => error.$metadata?.httpStatusCode === 412,
      "The provider must protect completed backups from overwrites"
    );
  } finally {
    writer.destroy();
  }
}
const bucket = "th-drill-" + randomUUID();
const run = (command) => client.send(command, { abortSignal: AbortSignal.timeout(20000) });
const source = { bucket, prefix: "source", client };
const root = await mkdtemp(join(tmpdir(), "th-s3-drill-"));
process.env.TESTHISTORY_UPLOAD_SPOOL_DIR = root;
const file = join(root, "store.json");
const path = join(root, "encrypted");
const keyFile = join(root, "key");
const restored = join(root, "recovery");
const MiB = 1024 ** 2;
const video = Buffer.alloc(8 * MiB + 2971);
for (let index = 0; index < video.length; index++) video[index] = (index * 31) % 251;
const log = Buffer.from("Synthetic line\n".repeat(9000));
const files = [
  ["video.mp4", video],
  ["trace.log", log],
  ["empty.txt", Buffer.alloc(0)],
  [
    "check-result.json",
    Buffer.from(
      JSON.stringify({
        uuid: "s3-drill",
        name: "Storage test",
        status: "passed",
        start: 123,
        stop: 456,
        attachments: [
          { name: "Video", type: "video/mp4", source: "video.mp4" },
          { name: "Trace", type: "text/plain", source: "trace.log" },
          { name: "Empty", type: "text/plain", source: "empty.txt" }
        ]
      })
    )
  ]
];
async function importReport(app) {
  const send = async (url, payload, method = "POST") => {
    const response = await app.inject({
      method,
      url: "/api/v1/" + url,
      ...(payload ? { payload } : {})
    });
    assert.ok(
      response.statusCode >= 200 && response.statusCode < 207,
      url + " HTTP " + response.statusCode
    );
    return response.json();
  };
  const project = await send("projects", { key: "DRILL", name: "S3 storage" });
  const launch = await send("projects/" + project.id + "/launches", { name: "S3 backup" });
  const part = 2 * MiB;
  const session = await send("launches/" + launch.id + "/uploads/chunked", {
    files: files.map(([path, bytes]) => ({
      path,
      totalBytes: bytes.length,
      totalChunks: Math.max(1, Math.ceil(bytes.length / part))
    }))
  });
  for (const [path, bytes] of files) {
    for (let offset = 0; offset < Math.max(1, bytes.length); offset += part) {
      await send(
        "uploads/" + session.id + "/chunks/" + offset / part,
        {
          path,
          content: bytes.subarray(offset, offset + part).toString("base64"),
          contentEncoding: "base64"
        },
        "PUT"
      );
    }
  }
  const { job } = await send("uploads/" + session.id + "/complete");
  const result = await send("uploads/" + job.id + "/process");
  assert.equal(result.job.importedResults, 1);
  assert.equal(result.job.status, "completed");
  await send("launches/" + launch.id + "/close", {});
}

async function drill(storeFile, config, original) {
  const remoteObjects = createS3ArtifactObjectStore(config);
  const store = createFileBackedAppStore(storeFile, { remoteObjects });
  const app = await createApiApp(store);
  app.log.level = "silent";
  try {
    if (original) await importReport(app);
    assert.equal(store.launches.size, 1);
    assert.equal(store.uploadJobs.size, 1);
    for (const [path, bytes] of files) {
      const item = [...store.artifacts.values()].find((record) => record.path === path);
      assert.ok(item);
      assert.equal(item.sha256, createHash("sha256").update(bytes).digest("hex"));
      const remote = await remoteObjects.headObject(item.storageKey);
      assert.equal(remote?.storedBytes, item.storedBytes);
      if (!original && (path === "empty.txt" || path === "video.mp4")) {
        // Make sure both simple PUT and multipart completion reject overwrites.
        // A second restore can only exercise the first key in its manifest.
        const probe = Buffer.from("overwrite probe");
        const metadata = {
          key: item.storageKey,
          originalBytes: probe.length,
          storedBytes: probe.length,
          compression: "none",
          sha256: createHash("sha256").update(probe).digest("hex")
        };
        await expectConflict((client) => {
          const writer = createS3ArtifactObjectStore({ ...config, client, createOnly: true });
          return path === "empty.txt"
            ? writer.putObject({ ...metadata, body: probe })
            : writer.putObjectStream({ ...metadata, body: Readable.from([probe]) });
        });
      }
      const url = "/api/v1/artifacts/" + item.id + "/content";
      const response = await app.inject({ url });
      assert.equal(response.statusCode, 200);
      const body =
        response.headers["content-encoding"] === "gzip"
          ? gunzipSync(response.rawPayload)
          : response.rawPayload;
      assert.ok(bytes.equals(body), "Recovered data mismatch");
      if (path === "video.mp4") {
        for (const start of [0, 8 * MiB - 76, video.length - 115]) {
          const range = await app.inject({
            url,
            headers: { range: "bytes=" + start + "-" + (start + 114) }
          });
          assert.equal(range.statusCode, 206);
          assert.equal(
            range.headers["content-range"],
            "bytes " + start + "-" + (start + 114) + "/" + video.length
          );
          assert.ok(bytes.subarray(start, start + 115).equals(range.rawPayload));
        }
      }
    }
    if (original) {
      store.flushPersistence();
      await createBackupKey(keyFile);
      const archive = await createEncryptedBackup({
        path,
        keyFile,
        source: { driver: "file", path: file },
        objects: store.artifactObjects
      });
      assert.equal(archive.objects, files.length);
    }
  } finally {
    await app.close();
  }
}

async function verify() {
  await drill(file, source, true);
  const namespace = restoreNamespace();
  const options = { path, keyFile };
  await restoreEncryptedBackup(options, restored);
  const copy = await restoreS3Objects(options, source, namespace);
  assert.equal(copy.objects, files.length);
  await expectConflict((client) => restoreS3Objects(options, { ...source, client }, namespace));
  await drill(
    join(restored, "store.json"),
    { ...source, prefix: source.prefix + "/" + namespace },
    false
  );
  const interrupted = createS3ArtifactObjectStore(source);
  await assert.rejects(
    interrupted.putObjectStream({
      key: "interrupted.mp4",
      body: Readable.from([video.subarray(0, 8 * MiB)]),
      originalBytes: video.length,
      storedBytes: video.length,
      compression: "none",
      sha256: createHash("sha256").update(video).digest("hex")
    }),
    /Multipart length mismatch/
  );
  assert.equal(await interrupted.headObject("interrupted.mp4"), undefined);
  const pending = await run(new ListMultipartUploadsCommand({ Bucket: bucket }));
  assert.equal(pending.Uploads?.length ?? 0, 0, "Unfinished S3 multipart upload");
  const cleanup = multipartCleanupStats();
  assert.equal(cleanup.unconfirmed, 0);
  console.log(
    "Verified S3 multipart import and cancellation, exact range reads, encrypted backup, recovery and overwrite protection. Cancellation retries: " +
      cleanup.retried
  );
}
try {
  await run(new CreateBucketCommand({ Bucket: bucket }));
  try {
    await verify();
  } finally {
    const result = await run(new ListObjectsV2Command({ Bucket: bucket }));
    assert.ok(!result.IsTruncated);
    for (const item of result.Contents ?? []) {
      assert.ok(item.Key.startsWith(source.prefix + "/"));
      await run(new DeleteObjectCommand({ Bucket: bucket, Key: item.Key }));
    }
    await run(new DeleteBucketCommand({ Bucket: bucket }));
  }
} finally {
  client.destroy();
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
