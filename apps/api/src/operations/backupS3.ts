import type { ArtifactStorageKey } from "@testhistory/artifacts";
import { createHash, randomUUID } from "node:crypto";
import { createFileArtifactObjectStore } from "../artifactObjectStore.js";
import {
  createS3ArtifactObjectStore,
  type S3ArtifactObjectStoreConfig
} from "../s3ArtifactObjectStore.js";
import { verifyEncryptedBackup, type RecoveryOptions } from "./encryptedBackup.js";
import { check } from "./snapshotReferences.js";

export function restoreNamespace() {
  return "restore-" + randomUUID();
}

// Restore into a new namespace only. A timeout may leave objects behind, so the operator
// gets the namespace even on failure. Never delete or overwrite an object to recover.
export async function restoreS3Objects(
  options: RecoveryOptions,
  target: S3ArtifactObjectStoreConfig,
  namespace: string
) {
  check(
    /^restore-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(namespace),
    "INVALID_RECOVERY_PREFIX"
  );
  const prefix = [target.prefix?.replace(/\/+$/u, ""), namespace].filter(Boolean).join("/");
  const store = createS3ArtifactObjectStore({ ...target, prefix, createOnly: true });
  const signal = options.signal ?? AbortSignal.timeout(6 * 3600000);
  const { summary } = await verifyEncryptedBackup({ ...options, signal }, async (root, refs) => {
    const source = createFileArtifactObjectStore(root);
    for (const key of refs.keys()) {
      signal.throwIfAborted();
      const saved = await source.openObjectStream!(key as ArtifactStorageKey);
      check(saved, "MISSING_RECOVERY_OBJECT");
      const expected = createHash("sha256");
      try {
        if (saved.storedBytes === 0) await store.putObject({ ...saved, body: Buffer.alloc(0) });
        else {
          saved.body.on("data", (chunk) => expected.update(chunk));
          saved.body.pause();
          await store.putObjectStream!(saved);
        }
      } finally {
        saved.body.destroy();
      }
      const remote = await store.openObjectStream!(saved.key);
      check(remote, "MISSING_COPIED_OBJECT");
      try {
        check(
          remote.key === saved.key &&
            remote.sha256 === saved.sha256 &&
            remote.contentType === saved.contentType &&
            remote.originalBytes === saved.originalBytes &&
            remote.storedBytes === saved.storedBytes &&
            remote.compression === saved.compression,
          "COPIED_METADATA_MISMATCH"
        );
        const actual = createHash("sha256");
        let length = 0;
        for await (const part of remote.body) {
          signal.throwIfAborted();
          length += part.length;
          check(length <= saved.storedBytes, "COPIED_LENGTH_MISMATCH");
          actual.update(part);
        }
        check(
          length === saved.storedBytes && actual.digest("hex") === expected.digest("hex"),
          "COPIED_BODY_MISMATCH"
        );
      } finally {
        remote.body.destroy();
      }
    }
  });
  return { namespace, ...summary };
}
