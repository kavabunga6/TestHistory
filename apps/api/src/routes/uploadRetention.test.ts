import { defaultArtifactPolicy, prepareArtifactForUpload } from "@testhistory/artifacts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, it, onTestFinished, vi } from "vitest";
import { createFileArtifactObjectStore } from "../artifactObjectStore.js";
import { createAppStore, type UploadSession, type UploadSessionFile } from "../store.js";
import {
  defaultProjectArtifactRetentionSettings,
  projectArtifactPolicy
} from "./projectSettings.js";
import { planSessionAssembly, sha256 } from "./uploadChunked.js";
import { importFiles } from "./uploadCore.js";
import { withSessionSources } from "./uploadSources.js";

const createdAt = "2026-01-01T00:00:00Z";
const launchId = "20210000-0000-4000-8000-000000000001";
const projectId = "20210000-0000-4000-8000-000000000002";

function fixture() {
  const store = createAppStore();
  const retention = defaultProjectArtifactRetentionSettings(createdAt);
  store.projects.set(projectId, {
    id: projectId,
    name: "Example",
    key: "P",
    createdAt,
    artifactRetention: retention
  });
  store.launches.set(launchId, {
    id: launchId,
    projectId,
    name: "Test",
    status: "open",
    createdAt,
    results: []
  });
  return { store, retention };
}

it("preserves raw content and zero grace for every size, type and storage setting", async () => {
  const base = defaultArtifactPolicy({ ARTIFACT_CLEANUP_GRACE_DAYS: "0" });
  expect(base.cleanupGraceDays).toBe(0);
  for (const ext of ["mp4", "log"]) {
    for (const size of [0, 1, 1023, 1024, 1025, 65535, 65536, 65537]) {
      const content = Buffer.alloc(size, 98);
      for (const compressText of [false, true]) {
        const artifact = await prepareArtifactForUpload({
          launchId,
          path: "x-attachment." + ext,
          content,
          policy: { ...base, compressText }
        });
        expect(artifact.compression).toBe(
          compressText && ext === "log" && size >= 1024 ? "gzip" : "none"
        );
        expect(artifact.retention.cleanupEligibleAt).toBe(artifact.expiresAt);
        expect(artifact.sha256).toBe(sha256(content));
        const raw =
          artifact.compression === "gzip" ? gunzipSync(artifact.payload) : artifact.payload;
        expect(raw.equals(content)).toBe(true);
      }
    }
  }
});

it("retains the original stored representation across generated changes, retries and missing objects", async () => {
  const { store, retention } = fixture();
  const content = Buffer.alloc(32768, 70);
  const receipts = new Map<string, unknown>();
  const writes = vi.spyOn(store.artifactObjects, "putObject");
  for (let i = 0; i < 80; i++) {
    retention.compressRetainedTextArtifacts = i % 2 === 0;
    retention.cleanupGraceDays = [0, 365, 1][i % 3]!;
    retention.attachmentRetentionDays = i + 1;
    const path = (i % 7) + "-attachment.log";
    const receipt = await importFiles(store, launchId, [{ path, content }]);
    const file = receipt.artifacts[0]!;
    if (!receipts.has(path)) {
      expect(file.compression).toBe(retention.compressRetainedTextArtifacts ? "gzip" : "none");
      receipts.set(path, file);
    }
    expect(file).toEqual(receipts.get(path));
    expect(store.artifacts.size).toBe(receipts.size);
    expect(writes).toHaveBeenCalledTimes(receipts.size);
    const stored = store.artifacts.get(file.id)!;
    const object = (await store.artifactObjects.getObject(stored.storageKey))!;
    const raw = object.compression === "gzip" ? gunzipSync(object.body) : object.body;
    expect(raw.equals(content)).toBe(true);
    expect(object.sha256).toBe(file.sha256);
  }
  const first = [...store.artifacts.values()][0]!;
  await store.artifactObjects.deleteObjects([first.storageKey]);
  await expect(importFiles(store, launchId, [{ path: first.path, content }])).rejects.toThrow(
    "storage"
  );
  expect(store.artifacts.get(first.id)).toEqual(first);
  expect(store.uploadJobs.size).toBe(80);
});

it("uses the same project setting for streamed uploads before and after a replay", async () => {
  const { store, retention } = fixture();
  const root = await mkdtemp(join(tmpdir(), "th-project-policy-"));
  onTestFinished(() => rm(root, { force: true, recursive: true }));
  store.artifactObjects = createFileArtifactObjectStore(root);
  const writes = vi.spyOn(store.artifactObjects, "putObjectStream");
  const buffer = Buffer.alloc(1024 * 1024, 97);
  const chunk = {
    storage: "memory" as const,
    buffer,
    bytes: buffer.length,
    sha256: sha256(buffer)
  };
  for (let index = 0; index < 4; index++) {
    const path = (index % 2) + "-attachment.log";
    const file: UploadSessionFile = {
      path,
      totalChunks: 1,
      receivedChunks: 1,
      receivedBytes: chunk.bytes,
      chunks: new Map([[0, chunk]])
    };
    const session: UploadSession = {
      id: "stream",
      launchId,
      status: "open",
      path,
      files: new Map([[path, file]]),
      totalChunks: 1,
      receivedChunks: 1,
      receivedBytes: chunk.bytes,
      createdAt,
      updatedAt: createdAt,
      expiresAt: "2099-01-01T00:00:00Z"
    };
    retention.compressRetainedTextArtifacts = index === 1 || index === 2;
    const policy = projectArtifactPolicy(retention);
    const result = await withSessionSources(
      store,
      session,
      projectId,
      policy,
      planSessionAssembly([file], policy),
      (sources) => importFiles(store, launchId, sources)
    );
    expect(result.artifacts[0]!.compression).toBe(index % 2 === 0 ? "none" : "gzip");
    expect(writes).toHaveBeenCalledTimes(Math.min(2, index + 1));
  }
});
