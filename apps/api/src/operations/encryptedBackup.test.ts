import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi, afterEach } from "vitest";
import { createApiApp } from "../app.js";
import { createLaunch } from "../appTestHelpers.js";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createBackupKey, inNewDirectory } from "./backupArchive.js";
import { createFileArtifactObjectStore } from "../artifactObjectStore.js";
import { manualResultFileKey, historyKey } from "../memoryInventory.js";
import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  GetObjectCommand,
  type S3Client
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";
import { restoreNamespace, restoreS3Objects } from "./backupS3.js";
import { createBackupService } from "./backupService.js";
import {
  createEncryptedBackup,
  restoreEncryptedBackup,
  verifyEncryptedBackup
} from "./encryptedBackup.js";

afterEach(() => vi.useRealTimers());

it("preserves verified output once a database commit may have succeeded", async () => {
  const root = await mkdtemp(join(tmpdir(), "th-commit-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  for (const committed of [false, true]) {
    const output = join(root, String(committed));
    const fail = inNewDirectory(output, join(root, "source"), async (preserve) => {
      await writeFile(join(output, "object"), "verified");
      if (committed) preserve();
      throw new Error("disconnect");
    });
    await expect(fail).rejects.toThrow(committed ? "RECOVERY_OUTCOME_UNKNOWN" : "disconnect");
    expect((await readdir(root)).includes(String(committed))).toBe(committed);
  }
});

it("backs up an existing local inventory file and new remotely stored files together", async () => {
  const root = await mkdtemp(join(tmpdir(), "th-mixed-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "data.json");
  const remote = createFileArtifactObjectStore(join(root, "bucket"));
  const contents = (id: string) => Buffer.from("data-" + id).toString("base64");
  const old = createFileBackedAppStore(path);
  try {
    old.testRuns.set("run", {
      id: "run",
      projectId: "p",
      name: "R",
      status: "open",
      createdAt: new Date().toISOString(),
      cases: []
    });
    await old.repositories.testInventory.appendResults(
      "p",
      "run",
      [],
      new Map([["old", contents("old")]])
    );
  } finally {
    old.closePersistence?.();
  }
  const mixed = createFileBackedAppStore(path, { remoteObjects: remote });
  const keyFile = join(root, "key");
  const options = {
    path: join(root, "archive"),
    source: { driver: "file" as const, path },
    keyFile,
    objects: mixed.artifactObjects
  };
  try {
    await mixed.repositories.testInventory.appendResults(
      "p",
      "run",
      [],
      new Map([["new", contents("new")]])
    );
    mixed.flushPersistence!();
    for (const id of ["old", "new"]) {
      expect(await mixed.repositories.testInventory.readFile("p", "run", id)).toBe(contents(id));
      expect(!!(await remote.headObject(manualResultFileKey(historyKey("p", "run", id))))).toBe(
        id === "new"
      );
    }
    await createBackupKey(keyFile);
    expect((await createEncryptedBackup(options)).objects).toBe(2);
  } finally {
    mixed.closePersistence?.();
  }
  const out = join(root, "readback");
  await restoreEncryptedBackup(options, out);
  const restored = createFileBackedAppStore(join(out, "store.json"));
  try {
    for (const id of ["old", "new"])
      expect(await restored.repositories.testInventory.readFile("p", "run", id)).toBe(contents(id));
  } finally {
    restored.closePersistence?.();
  }
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "th-sealed-"));
  const keyFile = join(root, "key");
  const file = join(root, "store.json");
  const store = createFileBackedAppStore(file, { autosaveMs: 60000 });
  const app = await createApiApp(store);
  onTestFinished(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  await createBackupKey(keyFile);
  const launch = await createLaunch(app);
  const report = JSON.stringify({
    name: "Confidential example",
    uuid: "test-resume",
    status: "passed"
  });
  const session = (
    await app.inject({
      method: "POST",
      url: "/api/v1/launches/" + launch.id + "/uploads/chunked",
      payload: { path: "confidential-result.json", totalChunks: 2 }
    })
  ).json();
  const url = "/api/v1/uploads/" + session.id;
  const put = await app.inject({
    method: "PUT",
    url: url + "/chunks/0",
    payload: { content: report.slice(0, -1) }
  });
  expect(put.statusCode).toBe(200);
  store.flushPersistence!();
  return {
    root,
    store,
    file,
    keyFile,
    url,
    launch,
    options: {
      source: { driver: "file" as const, path: file },
      objects: store.artifactObjects,
      path: join(root, "encrypted"),
      keyFile
    }
  };
}

it("isolates S3 recovery, requires conditional completion and validates the bytes returned by the provider", async () => {
  const { options } = await fixture();
  await createEncryptedBackup(options);
  let metadata: Record<string, string> | undefined;
  let bytes: Buffer | undefined;
  let corrupt = false,
    calls = 0;
  const namespace = restoreNamespace();
  const client = {
    async send(command: object) {
      calls++;
      if (command instanceof CreateMultipartUploadCommand) {
        expect(command.input.Key?.startsWith("backups/" + namespace + "/")).toBe(true);
        metadata = command.input.Metadata;
        return { UploadId: "upload" };
      }
      if (command instanceof UploadPartCommand) {
        bytes = Buffer.from(command.input.Body as Buffer);
        return { ETag: "part" };
      }
      if (command instanceof CompleteMultipartUploadCommand) {
        expect(command.input.IfNoneMatch).toBe("*");
        return {};
      }
      if (command instanceof GetObjectCommand && bytes) {
        const body = corrupt ? Buffer.alloc(bytes.length) : bytes;
        return { Metadata: metadata, ContentLength: body.length, Body: Readable.from([body]) };
      }
      throw new Error("Unexpected S3 command");
    }
  } as Pick<S3Client, "send">;
  const target = { bucket: "recovered", prefix: "backups/", client };
  await expect(restoreS3Objects(options, target, "../live")).rejects.toThrow(
    "INVALID_RECOVERY_PREFIX"
  );
  expect(calls).toBe(0);
  await expect(restoreS3Objects(options, target, namespace)).resolves.toMatchObject({
    objects: 1,
    namespace
  });
  corrupt = true;
  await expect(restoreS3Objects(options, target, namespace)).rejects.toThrow(
    "COPIED_BODY_MISMATCH"
  );
  expect(calls).toBe(8);
});

it("restores every byte of an unfinished encrypted session into a fresh store and continues importing", async () => {
  const { root, options, file, url, launch } = await fixture();
  const before = await readFile(file);
  const summary = await createEncryptedBackup(options);
  expect(summary.objects).toBe(1);
  expect((await verifyEncryptedBackup(options)).summary).toEqual(summary);
  const output = join(root, "recovered");
  await expect(restoreEncryptedBackup(options, root)).rejects.toThrow();
  expect(await restoreEncryptedBackup(options, output)).toEqual(summary);
  const snapshot = join(output, "store.json");
  expect((await readFile(snapshot)).equals(before)).toBe(true);
  const restored = createFileBackedAppStore(snapshot);
  const app = await createApiApp(restored);
  try {
    expect(
      (await app.inject({ method: "PUT", url: url + "/chunks/1", payload: { content: "}" } }))
        .statusCode
    ).toBe(200);
    const complete = (await app.inject({ method: "POST", url: url + "/complete" })).json();
    expect(
      (await app.inject({ method: "POST", url: "/api/v1/uploads/" + complete.job.id + "/process" }))
        .statusCode
    ).toBe(200);
    expect(restored.launches.get(launch.id)?.results.map((item) => item.uuid)).toEqual([
      "test-resume"
    ]);
  } finally {
    await app.close();
  }
  await expect(restoreEncryptedBackup(options, output)).rejects.toThrow();
});

it("rejects a wrong key, cross-archive substitution and generated mutations of every encrypted slot", async () => {
  const { root, options } = await fixture();
  await createEncryptedBackup(options);
  const second = join(root, "encrypted2");
  await createEncryptedBackup({ ...options, path: second });
  const alternate = join(root, "other-key");
  await createBackupKey(alternate);
  await expect(createBackupKey(options.keyFile)).rejects.toThrow();
  await expect(verifyEncryptedBackup({ ...options, keyFile: alternate })).rejects.toThrow();
  const output = join(root, "incomplete");
  for (const name of await readdir(options.path)) {
    const path = join(options.path, name);
    const original = await readFile(path);
    expect(original.includes("Confidential")).toBe(false);
    expect(original.includes("confidential-result.json")).toBe(false);
    const variations = [original.subarray(0, -1), await readFile(join(second, name))];
    for (const offset of [0, Math.floor(original.length / 2), original.length - 1]) {
      const variant = Buffer.from(original);
      variant[offset] = variant[offset]! ^ 1;
      variations.push(variant);
    }
    for (const altered of variations) {
      await writeFile(path, altered);
      await expect(restoreEncryptedBackup(options, output)).rejects.toThrow();
      expect(await readdir(root)).not.toContain("incomplete");
    }
    await writeFile(path, original);
  }
  await expect(verifyEncryptedBackup(options)).resolves.toMatchObject({ summary: { objects: 1 } });
}, 30000);

it("runs a single backup after a missed schedule, remembers the verified archive and shuts down without timers", async () => {
  const { root, store, keyFile } = await fixture();
  const volume = join(root, "volume");
  await mkdir(volume);
  const env = {
    TESTHISTORY_BACKUP_DIR: volume,
    TESTHISTORY_BACKUP_KEY_FILE: keyFile,
    TESTHISTORY_BACKUP_INTERVAL_MINUTES: "2"
  };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const first = createBackupService(store, env);
  await first.initialize();
  expect(first.status().status).toBe("idle");
  vi.advanceTimersByTime(1100);
  expect(first.start()).toBe(false);
  await first.settled();
  const last = first.status().last;
  expect(last?.objects).toBe(1);
  await first.close();
  const next = createBackupService(store, env);
  await next.initialize();
  expect(next.status().last).toEqual(last);
  vi.advanceTimersByTime(119000);
  expect(next.status().status).toBe("idle");
  vi.advanceTimersByTime(1000);
  await next.settled();
  expect((await readdir(volume)).length).toBe(2);
  expect((await next.verifyLatest())?.size).toBe(1);
  await next.close();
  expect(next.start()).toBe(false);
  const failed = createBackupService(store, {
    ...env,
    TESTHISTORY_BACKUP_KEY_FILE: join(volume, "no-key")
  });
  await failed.initialize();
  expect(failed.status()).toMatchObject({
    status: "failed",
    configured: false,
    error: "configuration"
  });
  expect(failed.start()).toBe(false);
  await failed.close();
  expect(vi.getTimerCount()).toBe(0);
});

it("fails closed on unavailable objects, cancellation and nested or reused output paths", async () => {
  const { root, options, file } = await fixture();
  await expect(
    createEncryptedBackup({ ...options, path: file + ".objects/invalid" })
  ).rejects.toThrow();
  await expect(
    createEncryptedBackup({ ...options, signal: AbortSignal.abort() })
  ).rejects.toThrow();
  expect(await readdir(root)).not.toContain("encrypted");
  await expect(
    createEncryptedBackup({
      ...options,
      objects: { ...options.objects, openObjectStream: async () => undefined }
    })
  ).rejects.toThrow("MISSING_REFERENCED_OBJECT");
  expect(await readdir(root)).not.toContain("encrypted");
  await createEncryptedBackup(options);
  await expect(createEncryptedBackup(options)).rejects.toThrow();
  expect((await verifyEncryptedBackup(options)).summary.objects).toBe(1);
});
