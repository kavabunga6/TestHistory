import type {
  BackupDrill,
  BackupListItem,
  BackupPage,
  VerifiedBackup
} from "@testhistory/contracts";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { validRevision } from "./backupSchedule.js";
import type { BackupLocation, BackupSettings } from "./backupSettings.js";
import { readBackupRecord } from "./encryptedBackup.js";
import { directory } from "./fileBackup.js";

export type Completed = { path: string; summary: VerifiedBackup; revision?: string };
export type StoredBackup = Completed & { id: string; stamp: string };
const suffix = /^\d{13}-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function belongs({ prefix }: BackupLocation, name: string) {
  return name.startsWith(prefix) && suffix.test(name.slice(prefix.length));
}

export async function completed(
  location: BackupLocation,
  name: string,
  signal: AbortSignal
): Promise<StoredBackup | undefined> {
  if (!belongs(location, name)) return;
  const path = join(location.root, name);
  try {
    const { summary, scheduled, stamp } = await readBackupRecord({
      path,
      keyFile: location.keyFile,
      signal
    });
    if (
      summary.driver !== location.source.driver ||
      (scheduled && (scheduled.name !== name || !validRevision(scheduled.revision)))
    )
      return;
    return {
      id: name.slice(location.prefix.length) + "." + stamp,
      stamp,
      path,
      summary,
      ...(scheduled && { revision: scheduled.revision })
    };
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
  const entries = await names(location);
  let last: StoredBackup | undefined;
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

export function timestamp({ prefix }: BackupLocation, name: string) {
  return Number(name.slice(prefix.length, prefix.length + 13));
}

async function names(location: BackupLocation) {
  await directory(location.root);
  return (await readdir(location.root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && belongs(location, entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse();
}

function backupName(id: string) {
  const [name, stamp, extra] = id.split(".");
  if (name && suffix.test(name) && stamp && /^[a-f0-9]{32}$/.test(stamp) && extra === undefined)
    return name;
}

export function validBackupId(id: string) {
  return backupName(id) !== undefined;
}

export async function findBackup(location: BackupLocation, id: string, signal: AbortSignal) {
  const name = backupName(id);
  if (!name) return;
  const record = await completed(location, location.prefix + name, signal);
  return record?.id === id ? record : undefined;
}

async function newestBackup(location: BackupLocation, signal: AbortSignal) {
  for (const name of await names(location)) {
    signal.throwIfAborted();
    const record = await completed(location, name, signal);
    if (record) return record;
  }
}

// Page directory names first. Only authenticate markers on this page so a large
// volume cannot force a full archive scan on every click. Unavailable slots count
// towards the range, but never yield ids or actionable rows.
async function backupPage(
  location: BackupLocation,
  offset: number,
  limit: number,
  checks: ReadonlyMap<string, BackupDrill>,
  signal: AbortSignal
): Promise<BackupPage> {
  const items: BackupListItem[] = [];
  let unavailable = 0;
  const entries = await names(location);
  const total = entries.length;
  for (const name of entries.slice(offset, offset + limit)) {
    signal.throwIfAborted();
    const record = await completed(location, name, signal);
    if (!record) {
      unavailable++;
      continue;
    }
    const { id, summary, revision } = record;
    const drill = checks.get(id);
    items.push({ id, summary, kind: revision ? "scheduled" : "manual", ...(drill && { drill }) });
  }
  return { items, total, offset, limit, unavailable };
}

// Keep selection and repeat checks tied to a copy, never to a row or "latest" alias.
export function trackBackupHistory() {
  let latest: StoredBackup | undefined;
  const checks = new Map<string, BackupDrill>();
  let revision = 0;
  return {
    get latest() {
      return latest;
    },
    select(record: StoredBackup | undefined) {
      latest = record;
    },
    status() {
      const drill = latest && checks.get(latest.id);
      return {
        historyRevision: revision,
        ...(latest && { last: latest.summary, lastId: latest.id }),
        ...(drill && { drill })
      };
    },
    page(location: BackupLocation, offset: number, limit: number, signal: AbortSignal) {
      return backupPage(location, offset, limit, checks, signal);
    },
    changed() {
      revision++;
    },
    recordCheck(id: string, drill: BackupDrill) {
      checks.delete(id);
      checks.set(id, drill);
      if (checks.size > 256) checks.delete(checks.keys().next().value!);
    },
    async afterRemoval(location: BackupLocation, id: string, signal: AbortSignal) {
      // A failure after the first unlink may already have removed the entry.
      // Keep the drill result if the selected copy survived a rejected removal.
      const remaining = await findBackup(location, id, signal).catch(() => undefined);
      if (!remaining) {
        checks.delete(id);
        if (latest?.id === id) latest = await newestBackup(location, signal).catch(() => undefined);
      }
      revision++;
      return !remaining;
    }
  };
}
