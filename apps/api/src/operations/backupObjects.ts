import type {
  ArtifactObjectMetadata,
  ArtifactObjectStorePort,
  ArtifactStorageKey
} from "@testhistory/artifacts";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Archive } from "./backupArchive.js";
import { bodyDigest } from "./fileBackup.js";
import { check, type ExpectedObject } from "./snapshotReferences.js";

export type ObjectReferences = Map<string, ExpectedObject>;
export type BackupProgress = (
  phase: "capture" | "verify",
  processed: number,
  total: number
) => void;

function validateReference(key: string, expected: ExpectedObject, actual: ArtifactObjectMetadata) {
  check(
    key === actual.key &&
      /^[a-f0-9]{64}$/.test(actual.sha256) &&
      Number.isSafeInteger(actual.originalBytes) &&
      actual.originalBytes >= 0 &&
      Number.isSafeInteger(actual.storedBytes) &&
      actual.storedBytes >= 0 &&
      ["gzip", "none"].includes(actual.compression),
    "INVALID_BACKUP_OBJECT"
  );
  for (const [field, value] of Object.entries(expected)) {
    check(actual[field as keyof ArtifactObjectMetadata] === value, "OBJECT_REFERENCE_MISMATCH");
  }
}

export async function saveObjects(
  archive: Archive,
  objects: ArtifactObjectStorePort,
  refs: ObjectReferences,
  progress?: BackupProgress
) {
  let storedBytes = 0,
    originalBytes = 0,
    index = 0;
  progress?.("capture", 0, refs.size);
  for (const key of [...refs.keys()].sort()) {
    const item = await objects.openObjectStream?.(key as ArtifactStorageKey);
    check(item, "MISSING_REFERENCED_OBJECT");
    const { body, ...meta } = item;
    try {
      validateReference(key, refs.get(key)!, meta);
      const written = await archive.write("body-" + index, body);
      check(written === meta.storedBytes, "OBJECT_LENGTH_CHANGED");
      await archive.writeJson("metadata-" + index, meta);
      storedBytes += written;
      originalBytes += meta.originalBytes;
    } finally {
      body.destroy();
    }
    index++;
    progress?.("capture", index, refs.size);
  }
  return { objects: index, storedBytes, originalBytes };
}

// Verify bytes before opening the database restore transaction. The encrypted completion
// marker bounds the count. The restored store must then account for every verified key.
export function matchRecoveredObjects(
  actual: Map<string, ArtifactObjectMetadata>,
  refs: ObjectReferences
) {
  check(actual.size === refs.size, "BACKUP_OBJECT_MISMATCH");
  for (const [key, expected] of refs) {
    const meta = actual.get(key);
    check(meta, "MISSING_REFERENCED_OBJECT");
    validateReference(key, expected, meta);
  }
  return refs;
}

export async function recoverObjects(
  archive: Archive,
  root: string,
  count: number,
  progress?: BackupProgress
) {
  const recovered = new Map<string, ArtifactObjectMetadata>();
  await mkdir(root, { mode: 0o700 });
  let storedBytes = 0,
    originalBytes = 0,
    index = 0;
  progress?.("verify", 0, count);
  while (index < count) {
    const meta = await archive.readJson<ArtifactObjectMetadata>("metadata-" + index, 64 * 1024);
    const key = meta.key;
    check(
      typeof key === "string" && key.length > 0 && !recovered.has(key),
      "INVALID_OBJECT_REFERENCE"
    );
    validateReference(key, {}, meta);
    recovered.set(key, meta);
    // Filenames are derived from the exact object-store key, never from a report's path.
    const hash = createHash("sha256").update(key).digest("hex");
    const dir = join(root, hash.slice(0, 2));
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const base = join(dir, hash);
    await archive.extract("body-" + index, meta.storedBytes, base + ".bin");
    await bodyDigest(base + ".bin", meta);
    await writeFile(base + ".json", JSON.stringify(meta), { mode: 0o600, flag: "wx", flush: true });
    storedBytes += meta.storedBytes;
    originalBytes += meta.originalBytes;
    index++;
    progress?.("verify", index, count);
  }
  return { recovered, storedBytes, originalBytes };
}
