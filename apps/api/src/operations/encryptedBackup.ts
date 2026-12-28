import type { ArtifactObjectStorePort } from "@testhistory/artifacts";
import type { VerifiedBackup as BackupSummary } from "@testhistory/contracts";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { PostgresPersistenceConfig } from "../persistence/postgres.js";
import { MAX_SNAPSHOT_BYTES } from "../storeFilePersistence.js";
import { inNewDirectory, openArchive, privateScratch, type Archive } from "./backupArchive.js";
import {
  saveObjects,
  recoverObjects,
  matchRecoveredObjects,
  type BackupProgress,
  type ObjectReferences
} from "./backupObjects.js";
import { boundedRead, directory } from "./fileBackup.js";
import { recoverPostgres, savePostgres } from "./postgresBackup.js";
import { check, snapshotReferences } from "./snapshotReferences.js";

export type { BackupSummary };
export type BackupSource =
  | { driver: "file"; path: string }
  | { driver: "postgres"; config: PostgresPersistenceConfig; objectRoot: string };
type ArchiveOptions = {
  path: string;
  keyFile: string;
  signal?: AbortSignal | undefined;
  progress?: BackupProgress | undefined;
};
export type RecoveryOptions = ArchiveOptions & {
  postgres?: PostgresPersistenceConfig | undefined;
  expectedStamp?: string | undefined;
};

async function capture(archive: Archive, source: BackupSource) {
  if (source.driver === "postgres") return savePostgres(archive, source.config);
  const path = resolve(source.path);
  await directory(dirname(path));
  // File persistence replaces a snapshot atomically. Objects are immutable under their keys.
  // If a concurrent cleanup wins the race we must fail the drill, never publish a partial set.
  const snapshot = await boundedRead(path, MAX_SNAPSHOT_BYTES);
  const refs = snapshotReferences(snapshot);
  const snapshotBytes = await archive.write("snapshot", snapshot);
  return { refs, snapshotBytes };
}

type ScheduleMarker = { name: string; revision: string };

async function recordOf(archive: Archive) {
  const {
    scheduled,
    format,
    driver,
    createdAt,
    verifiedAt,
    objects,
    snapshotBytes,
    storedBytes,
    originalBytes,
    durationMs
  } = await archive.readJson<BackupSummary & { scheduled?: ScheduleMarker }>("verified");
  const summary = {
    format,
    driver,
    createdAt,
    verifiedAt,
    objects,
    snapshotBytes,
    storedBytes,
    originalBytes,
    durationMs
  };
  check(
    summary.format === "testhistory-encrypted-v1" &&
      ["file", "postgres"].includes(summary.driver) &&
      typeof summary.createdAt === "string" &&
      typeof summary.verifiedAt === "string" &&
      Number.isFinite(Date.parse(summary.createdAt)) &&
      Date.parse(summary.verifiedAt) >= Date.parse(summary.createdAt) &&
      [
        summary.objects,
        summary.storedBytes,
        summary.originalBytes,
        summary.snapshotBytes,
        summary.durationMs
      ].every((value) => Number.isSafeInteger(value) && value >= 0),
    "INVALID_BACKUP_SUMMARY"
  );
  return { summary, scheduled, stamp: archive.stamp };
}

async function summaryOf(archive: Archive) {
  return (await recordOf(archive)).summary;
}

async function open<T>(options: ArchiveOptions, action: (archive: Archive) => Promise<T>) {
  const archive = await openArchive(options.path, options.keyFile, false, options.signal);
  try {
    return await action(archive);
  } finally {
    archive.close();
  }
}

export function readBackupSummary(options: ArchiveOptions) {
  return open(options, summaryOf);
}

// Keep archive identity private. Rotation must use the authenticated marker,
// never infer ownership or age from a user-controlled directory name.
export function readBackupRecord(options: ArchiveOptions) {
  return open(options, recordOf);
}

async function recover(
  archive: Archive,
  summary: Omit<BackupSummary, "verifiedAt" | "durationMs">,
  options: RecoveryOptions,
  root: string,
  targetSchema?: string,
  beforeCommit?: () => void
) {
  const target = summary.driver === "file" ? "store.json.objects" : "objects";
  const { recovered, storedBytes, originalBytes } = await recoverObjects(
    archive,
    join(root, target),
    summary.objects,
    options.progress
  );
  check(
    storedBytes === summary.storedBytes && originalBytes === summary.originalBytes,
    "BACKUP_OBJECT_MISMATCH"
  );
  function objects(refs: ObjectReferences, snapshotBytes: number) {
    check(snapshotBytes === summary.snapshotBytes, "BACKUP_SIZE_MISMATCH");
    return matchRecoveredObjects(recovered, refs);
  }
  if (summary.driver === "postgres") {
    check(options.postgres, "POSTGRES_RECOVERY_CONNECTION_REQUIRED");
    return recoverPostgres(archive, options.postgres, targetSchema, objects, beforeCommit);
  }
  check(!targetSchema, "UNEXPECTED_RECOVERY_SCHEMA");
  const snapshot = await archive.extract("snapshot", MAX_SNAPSHOT_BYTES);
  const refs = objects(snapshotReferences(snapshot), snapshot.length);
  const dest = join(root, "store.json");
  await writeFile(dest, snapshot, { flag: "wx", mode: 0o600, flush: true });
  check(snapshot.equals(await boundedRead(dest, MAX_SNAPSHOT_BYTES)), "RESTORE_MISMATCH");
  return refs;
}

export async function createEncryptedBackup(
  options: ArchiveOptions & {
    source: BackupSource;
    objects: ArtifactObjectStorePort;
    scheduledRevision?: string;
  }
) {
  const { source, keyFile, objects, signal, progress } = options;
  const path = resolve(options.path);
  const forbidden = resolve(
    source.driver === "file" ? source.path + ".objects" : source.objectRoot
  );
  return inNewDirectory(path, forbidden, async () => {
    const started = Date.now();
    const writer = await openArchive(path, keyFile, true, signal);
    try {
      const { refs, snapshotBytes } = await capture(writer, source);
      const counts = await saveObjects(writer, objects, refs, progress);
      const data = {
        format: "testhistory-encrypted-v1" as const,
        driver: source.driver,
        createdAt: new Date(started).toISOString(),
        snapshotBytes,
        ...counts
      };
      await open(options, (reader) =>
        privateScratch((root) =>
          recover(
            reader,
            data,
            { ...options, postgres: source.driver === "postgres" ? source.config : undefined },
            root
          )
        )
      );
      const summary = {
        ...data,
        durationMs: Date.now() - started,
        verifiedAt: new Date().toISOString()
      };
      // This authenticated marker is written last. Incomplete archives are never advertised.
      await writer.writeJson("verified", {
        ...summary,
        ...(options.scheduledRevision && {
          scheduled: { name: basename(path), revision: options.scheduledRevision }
        })
      });
      return await readBackupSummary(options);
    } finally {
      writer.close();
    }
  });
}

export async function verifyEncryptedBackup(
  options: RecoveryOptions,
  afterDrill?: (directory: string, refs: ObjectReferences) => Promise<void>
) {
  return open(options, async (archive) => {
    check(!options.expectedStamp || archive.stamp === options.expectedStamp, "BACKUP_CHANGED");
    const summary = await summaryOf(archive);
    const refs = await privateScratch(async (root) => {
      const verified = await recover(archive, summary, options, root);
      if (afterDrill)
        await afterDrill(
          join(root, summary.driver === "file" ? "store.json.objects" : "objects"),
          verified
        );
      return verified;
    });
    return { summary, refs };
  });
}

export async function restoreEncryptedBackup(
  options: RecoveryOptions,
  output: string,
  targetSchema?: string
) {
  return open(options, async (archive) => {
    const summary = await summaryOf(archive);
    if (summary.driver === "postgres") check(targetSchema, "NEW_RECOVERY_SCHEMA_REQUIRED");
    const root = resolve(output);
    return inNewDirectory(root, archive.root, async (preserve) => {
      await recover(archive, summary, options, root, targetSchema, preserve);
      return summary;
    });
  });
}

export function backupScope(source: BackupSource) {
  const stable = source.driver === "file" ? resolve(source.path) : databaseScope(source.config);
  return createHash("sha256")
    .update(source.driver + "\n" + stable)
    .digest("hex")
    .slice(0, 16);
}

function databaseScope(config: PostgresPersistenceConfig) {
  const url = new URL(config.connectionString);
  return JSON.stringify([url.hostname, url.port || "5432", url.pathname, config.schema]);
}
