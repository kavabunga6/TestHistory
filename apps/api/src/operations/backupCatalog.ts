import type { BackupRotation, BackupSchedule, VerifiedBackup } from "@testhistory/contracts";
import { randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat, opendir, readdir, rename, rmdir, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { archiveEntryOverhead } from "./backupArchive.js";
import { validRevision } from "./backupSchedule.js";
import { checkExpiryPolicy, type BackupLocation, type BackupSettings } from "./backupSettings.js";
import { readBackupRecord } from "./encryptedBackup.js";
import { directory } from "./fileBackup.js";
import { backupTables } from "./postgresBackup.js";
import { check } from "./snapshotReferences.js";

type Completed = { path: string; summary: VerifiedBackup; revision?: string };
class RotationChanged extends Error {}
const suffix = /^\d{13}-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function belongs({ prefix }: BackupLocation, name: string) {
  return name.startsWith(prefix) && suffix.test(name.slice(prefix.length));
}

async function completed(
  location: BackupLocation,
  name: string,
  signal: AbortSignal
): Promise<Completed | undefined> {
  const path = join(location.root, name);
  try {
    const { summary, scheduled } = await readBackupRecord({
      path,
      keyFile: location.keyFile,
      signal
    });
    if (
      summary.driver !== location.source.driver ||
      (scheduled && (scheduled.name !== name || !validRevision(scheduled.revision)))
    )
      return;
    return { path, summary, ...(scheduled && { revision: scheduled.revision }) };
  } catch {
    // Includes incomplete archives left behind by a crash. Never select them for rotation.
    signal.throwIfAborted();
    return;
  }
}

// A manual backup can be newer than the last scheduled one. It must not move
// the clock for a saved schedule, including after a restart.
export async function loadBackupHistory(
  location: BackupLocation,
  { schedule, effectiveAt }: BackupSettings,
  signal: AbortSignal
) {
  const entries = (await readdir(location.root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && belongs(location, entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  let last: Completed | undefined;
  let previous = effectiveAt;
  for (const name of entries) {
    signal.throwIfAborted();
    if (last && timestamp(location, name) < effectiveAt) break;
    const record = await completed(location, name, signal);
    if (!record) continue;
    last ??= record;
    if (
      !effectiveAt ||
      schedule.timing.kind === "manual" ||
      record.revision === schedule.revision
    ) {
      previous = Math.max(previous, Date.parse(record.summary.verifiedAt));
      break;
    }
  }
  return { last, previous };
}

function timestamp({ prefix }: BackupLocation, name: string) {
  return Number(name.slice(prefix.length, prefix.length + 13));
}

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

// Both the replacement and the expired archive must match their signed counts.
// A foreign file, subdirectory, symlink or hard link protects the whole directory.
async function inspectArchive({ path, summary }: Completed, signal: AbortSignal) {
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
  for (const file of files) {
    signal.throwIfAborted();
    const meta = await lstat(join(path, file));
    check(meta.isFile() && meta.nlink === 1, "UNSAFE_FILE");
    if (file === "salt") continue;
    const size = meta.size - archiveEntryOverhead;
    check(size >= 0, "INVALID_BACKUP_LENGTH");
    if (file === "snapshot.thb" || file.startsWith("table-")) snapshotBytes += size;
    else if (file.startsWith("body-")) storedBytes += size;
    else check(size > 0, "INVALID_BACKUP_LENGTH");
  }
  check(
    snapshotBytes === summary.snapshotBytes && storedBytes === summary.storedBytes,
    "BACKUP_CHANGED"
  );
  return { files, before };
}

async function removeExpired(
  location: BackupLocation,
  record: Completed,
  signal: AbortSignal,
  confirmRotation: () => Promise<void>
) {
  const { path, summary } = record;
  const { files, before } = await inspectArchive(record, signal);
  const claimed = join(location.root, "." + location.prefix + "prune-" + randomUUID());
  await rename(path, claimed);
  let deleting = false;
  try {
    await directory(claimed);
    const held = await lstat(claimed, { bigint: true });
    check(held.ino === before.ino && held.dev === before.dev, "BACKUP_CHANGED");
    const verified = await readBackupRecord({ path: claimed, keyFile: location.keyFile, signal });
    check(
      verified.scheduled?.name === basename(path) &&
        verified.scheduled.revision === record.revision &&
        isDeepStrictEqual(verified.summary, summary),
      "BACKUP_CHANGED"
    );
    // Inspecting a large archive can take time. Until the first unlink we can
    // still put it back if expiry was disabled or the new copy disappeared.
    await confirmRotation();
    signal.throwIfAborted();
    await unlink(join(claimed, "verified.thb"));
    deleting = true;
    for (const file of files) if (file !== "verified.thb") await unlink(join(claimed, file));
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
  signal: AbortSignal
): Promise<BackupRotation> {
  const days = policy.retentionDays;
  check(days !== null && Number.isSafeInteger(days) && days > 0, "INVALID_BACKUP_CONFIG");
  const cutoff = Date.parse(newest.summary.verifiedAt) - days * 86_400_000;
  const name = basename(newest.path);
  let inventory: BigIntStats | undefined;
  async function confirmRotation() {
    try {
      check(
        newest.revision === policy.revision &&
          belongs(location, name) &&
          isDeepStrictEqual(await completed(location, name, signal), newest),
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
      if (!record?.revision || Date.parse(record.summary.verifiedAt) > cutoff) continue;
      if (!inventory) await confirmRotation();
      try {
        await removeExpired(location, record, signal, confirmRotation);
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
