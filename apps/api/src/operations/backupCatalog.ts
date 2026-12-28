import type { BackupRotation, BackupSchedule, VerifiedBackup } from "@testhistory/contracts";
import { randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat, opendir, readdir, rename, rmdir, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { archiveEntryOverhead } from "./backupArchive.js";
import {
  belongs,
  completed,
  timestamp,
  type Completed,
  type StoredBackup
} from "./backupHistory.js";
import { checkExpiryPolicy, type BackupLocation } from "./backupSettings.js";
import { readBackupRecord } from "./encryptedBackup.js";
import { directory } from "./fileBackup.js";
import { backupTables } from "./postgresBackup.js";
import { check } from "./snapshotReferences.js";

class RotationChanged extends Error {}

function knownFiles(summary: VerifiedBackup) {
  const fixed = new Set(["salt", "verified.thb"]);
  if (summary.driver === "file") fixed.add("snapshot.thb");
  else {
    fixed.add("tables.thb");
    for (const table of backupTables) fixed.add("table-" + table + ".thb");
  }
  return {
    count: fixed.size + 2 * summary.objects,
    accepts(name: string) {
      if (fixed.has(name)) return true;
      const match = /^(?:body|metadata)-(0|[1-9]\d*)\.thb$/.exec(name);
      return !!match && Number(match[1]) < summary.objects;
    }
  };
}

// Downloads and deletions must match the authenticated inventory.
// A foreign file, subdirectory, symlink or hard link protects the whole directory.
export async function inspectArchive({ path, summary }: Completed, signal: AbortSignal) {
  await directory(path);
  const before = await lstat(path, { bigint: true });
  check(before.isDirectory(), "UNSAFE_DIRECTORY");
  const expected = knownFiles(summary);
  const files = await readdir(path);
  check(
    files.length === expected.count && files.every(expected.accepts),
    "UNEXPECTED_ARCHIVE_CONTENTS"
  );
  let snapshotBytes = 0,
    storedBytes = 0;
  const entries = [];
  for (const file of files) {
    signal.throwIfAborted();
    const meta = await lstat(join(path, file));
    check(meta.isFile() && meta.nlink === 1, "UNSAFE_FILE");
    entries.push({
      name: file,
      size: meta.size,
      ino: meta.ino,
      dev: meta.dev,
      ctimeMs: meta.ctimeMs
    });
    if (file === "salt") {
      check(meta.size === 32, "INVALID_BACKUP_SALT");
      continue;
    }
    const size = meta.size - archiveEntryOverhead;
    check(size >= 0, "INVALID_BACKUP_LENGTH");
    if (file === "snapshot.thb" || file.startsWith("table-")) snapshotBytes += size;
    else if (file.startsWith("body-")) storedBytes += size;
    else
      check(size > 0 && size <= (file === "verified.thb" ? 16384 : 65536), "INVALID_BACKUP_LENGTH");
  }
  check(
    snapshotBytes === summary.snapshotBytes && storedBytes === summary.storedBytes,
    "BACKUP_CHANGED"
  );
  return { entries, before };
}

export async function removeBackup(
  location: BackupLocation,
  record: StoredBackup,
  signal: AbortSignal,
  confirm: () => Promise<void>,
  authorized?: () => boolean
) {
  const { path, summary } = record;
  const { entries, before } = await inspectArchive(record, signal);
  const claimed = join(location.root, "." + location.prefix + "prune-" + randomUUID());
  await rename(path, claimed);
  let deleting = false;
  try {
    await directory(claimed);
    const held = await lstat(claimed, { bigint: true });
    check(
      held.ino === before.ino && held.dev === before.dev && held.mtimeNs === before.mtimeNs,
      "BACKUP_CHANGED"
    );
    const verified = await readBackupRecord({ path: claimed, keyFile: location.keyFile, signal });
    check(
      (!verified.scheduled || verified.scheduled.name === basename(path)) &&
        verified.scheduled?.revision === record.revision &&
        verified.stamp === record.stamp &&
        isDeepStrictEqual(verified.summary, summary),
      "BACKUP_CHANGED"
    );
    // Until the first unlink we can put the archive back if authority or policy changed.
    await confirm();
    const current = await lstat(claimed, { bigint: true });
    check(
      current.isDirectory() &&
        current.ino === held.ino &&
        current.dev === held.dev &&
        current.mtimeNs === held.mtimeNs &&
        current.ctimeNs === held.ctimeNs,
      "BACKUP_CHANGED"
    );
    signal.throwIfAborted();
    if (authorized) check(authorized(), "PERMISSION_DENIED");
    await unlink(join(claimed, "verified.thb"));
    deleting = true;
    for (const { name } of entries) if (name !== "verified.thb") await unlink(join(claimed, name));
    await rmdir(claimed);
  } catch (error) {
    if (!deleting) await rename(claimed, path);
    throw error;
  }
}

export async function rotateBackups(
  location: BackupLocation,
  newest: Completed & { revision: string },
  policy: BackupSchedule,
  signal: AbortSignal,
  pinned: (id: string) => boolean = () => false
): Promise<BackupRotation> {
  const days = policy.retentionDays;
  check(days !== null && Number.isSafeInteger(days) && days > 0, "INVALID_BACKUP_CONFIG");
  const cutoff = Date.parse(newest.summary.verifiedAt) - days * 86_400_000;
  const name = basename(newest.path);
  let inventory: BigIntStats | undefined;
  async function confirmRotation() {
    try {
      const selected = belongs(location, name) && (await completed(location, name, signal));
      check(
        newest.revision === policy.revision &&
          selected &&
          selected.revision === newest.revision &&
          (!("id" in newest) || selected.id === newest.id) &&
          isDeepStrictEqual(selected.summary, newest.summary),
        "NEWEST_BACKUP_CHANGED"
      );
      // Check every slot once per rotation, then catch directory replacements
      // and missing entries without scanning the entire new archive 32 times.
      inventory ??= (await inspectArchive(newest, signal)).before;
      const current = await lstat(newest.path, { bigint: true });
      check(
        current.isDirectory() &&
          current.ino === inventory.ino &&
          current.dev === inventory.dev &&
          current.mtimeNs === inventory.mtimeNs &&
          current.ctimeNs === inventory.ctimeNs,
        "NEWEST_BACKUP_CHANGED"
      );
      await checkExpiryPolicy(location, policy);
    } catch (cause) {
      throw new RotationChanged("BACKUP_ROTATION_STOPPED", { cause });
    }
  }
  let removed = 0,
    failed = 0;
  try {
    await directory(location.root);
    for await (const entry of await opendir(location.root)) {
      signal.throwIfAborted();
      if (
        !entry.isDirectory() ||
        !belongs(location, entry.name) ||
        join(location.root, entry.name) === newest.path ||
        timestamp(location, entry.name) > cutoff
      )
        continue;
      const record = await completed(location, entry.name, signal);
      if (!record?.revision || pinned(record.id) || Date.parse(record.summary.verifiedAt) > cutoff)
        continue;
      if (!inventory) await confirmRotation();
      try {
        await removeBackup(location, record, signal, confirmRotation);
        removed++;
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof RotationChanged) throw error;
        failed++;
      }
      // Bound the destructive part of each run, even after a long outage.
      if (removed >= 32) break;
    }
  } catch {
    signal.throwIfAborted();
    failed++;
  }
  return { finishedAt: new Date().toISOString(), removed, failed };
}
