import { backupScheduleLimits, type BackupSchedule } from "@testhistory/contracts";
import { randomUUID } from "node:crypto";
import { open, realpath, rename, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { resolvePostgresPersistenceConfig } from "../persistence/postgres.js";
import type { AppStore } from "../store.js";
import { readBackupKey } from "./backupArchive.js";
import { validBackupSchedule } from "./backupSchedule.js";
import { backupScope, type BackupSource } from "./encryptedBackup.js";
import { boundedRead, directory } from "./fileBackup.js";
import { check } from "./snapshotReferences.js";

export type BackupLocation = {
  source: BackupSource;
  root: string;
  keyFile: string;
  prefix: string;
};
export type BackupSettings = {
  schedule: BackupSchedule;
  effectiveAt: number;
};

export async function backupSource(store: AppStore, env: NodeJS.ProcessEnv): Promise<BackupSource> {
  if (store.driver === "postgres") {
    const config = resolvePostgresPersistenceConfig(env);
    check(config, "POSTGRES_BACKUP_CONNECTION_REQUIRED");
    return {
      driver: "postgres",
      config,
      objectRoot: env.TESTHISTORY_ARTIFACT_DIR?.trim() || ".testhistory/postgres.objects"
    };
  }
  check(store.driver === "file" && store.persistenceFile, "DURABLE_BACKUP_SOURCE_REQUIRED");
  return { driver: "file", path: store.persistenceFile };
}

export async function backupLocation(
  store: AppStore,
  env: NodeJS.ProcessEnv
): Promise<BackupLocation> {
  const source = await backupSource(store, env);
  const target = env.TESTHISTORY_BACKUP_DIR?.trim();
  const key = env.TESTHISTORY_BACKUP_KEY_FILE?.trim();
  check(key && target, "INVALID_BACKUP_CONFIG");
  const root = resolve(target);
  await directory(root);
  const keyFile = resolve(key);
  const rel = relative(root, await realpath(keyFile));
  check(isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep), "KEY_INSIDE_BACKUP");
  (await readBackupKey(keyFile, root)).fill(0);
  return { root, keyFile, source, prefix: "th-" + backupScope(source) + "-" };
}

function settingsPath(location: BackupLocation) {
  return join(location.root, "." + location.prefix + "schedule.json");
}

// No deployment secrets, paths or projected application data belong to this file.
async function saved(location: BackupLocation): Promise<BackupSettings | undefined> {
  const contents = await boundedRead(settingsPath(location), 4096).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    }
  );
  if (!contents) return;
  const data = JSON.parse(contents.toString("utf8"));
  check(
    data?.version === 1 &&
      data.prefix === location.prefix &&
      Number.isSafeInteger(data.effectiveAt) &&
      data.effectiveAt > 0 &&
      Number.isFinite(new Date(data.effectiveAt).getTime()) &&
      validBackupSchedule(data.schedule) &&
      !data.schedule.revision.startsWith("env-"),
    "INVALID_BACKUP_CONFIG"
  );
  return { schedule: data.schedule, effectiveAt: data.effectiveAt };
}

export async function readBackupSettings(
  location: BackupLocation,
  env: NodeJS.ProcessEnv
): Promise<BackupSettings> {
  await directory(location.root);
  const stored = await saved(location);
  if (stored) return stored;
  const minutes = Number(env.TESTHISTORY_BACKUP_INTERVAL_MINUTES ?? 0);
  check(
    Number.isSafeInteger(minutes) &&
      minutes >= 0 &&
      minutes <= backupScheduleLimits.maxIntervalMinutes,
    "INVALID_BACKUP_CONFIG"
  );
  return {
    schedule: {
      revision: "env-" + minutes,
      timing: minutes ? { kind: "interval", minutes } : { kind: "manual" },
      retentionDays: null
    },
    effectiveAt: 0
  };
}

// Environment schedules never authorize expiry. Require the exact persisted policy
// even when a different writer has changed the volume during a long restore test.
export async function checkExpiryPolicy(location: BackupLocation, policy: BackupSchedule) {
  check(
    policy.timing.kind !== "manual" &&
      policy.retentionDays !== null &&
      isDeepStrictEqual((await saved(location))?.schedule, policy),
    "BACKUP_SCHEDULE_CHANGED"
  );
}

export async function saveBackupSettings(
  location: BackupLocation,
  input: BackupSchedule,
  authorized: () => boolean
): Promise<BackupSettings | "permission_denied" | "schedule_changed"> {
  await directory(location.root);
  (await readBackupKey(location.keyFile, location.root)).fill(0);
  const disk = await saved(location);
  if (disk ? disk.schedule.revision !== input.revision : !input.revision.startsWith("env-"))
    return "schedule_changed";
  const revision = randomUUID();
  const settings = { schedule: { ...input, revision }, effectiveAt: Date.now() };
  return publish(location, settings, authorized);
}

// Deleting the archive which established the current cadence must not make
// the scheduler repeat that slot when the API restarts.
export async function keepScheduleAnchor(
  location: BackupLocation,
  schedule: BackupSchedule,
  previous: number,
  authorized: () => boolean
) {
  const disk = await saved(location);
  check(disk && isDeepStrictEqual(disk.schedule, schedule), "BACKUP_SCHEDULE_CHANGED");
  if (previous > disk.effectiveAt) {
    const result = await publish(location, { schedule, effectiveAt: previous }, authorized);
    check(result !== "permission_denied", "PERMISSION_DENIED");
  }
}

async function publish(
  location: BackupLocation,
  settings: BackupSettings,
  authorized: () => boolean
): Promise<BackupSettings | "permission_denied"> {
  const path = settingsPath(location);
  const temporary = path + "." + randomUUID();
  const data = JSON.stringify({ version: 1, prefix: location.prefix, ...settings });
  const file = await open(temporary, "wx", 0o600);
  let published = false;
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    if (!authorized()) return "permission_denied";
    await rename(temporary, path);
    published = true;
    return settings;
  } finally {
    if (!published) await unlink(temporary).catch(() => undefined);
  }
}
