import { randomUUID } from "node:crypto";
import { readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { resolvePostgresPersistenceConfig } from "../persistence/postgres.js";
import type { AppStore } from "../store.js";
import type { BackupProgress } from "./backupObjects.js";
import {
  backupScope,
  createEncryptedBackup,
  readBackupSummary,
  verifyEncryptedBackup,
  type BackupSource
} from "./encryptedBackup.js";
import { directory } from "./fileBackup.js";
import { check } from "./snapshotReferences.js";
import { readBackupKey } from "./backupArchive.js";

type Schedule = {
  source: BackupSource;
  root: string;
  keyFile: string;
  intervalMs: number;
  prefix: string;
};
type BackupState = Omit<import("@testhistory/contracts").ServerMetrics["backup"], "configured">;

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

async function configuration(store: AppStore, env: NodeJS.ProcessEnv): Promise<Schedule> {
  const source = await backupSource(store, env);
  const target = env.TESTHISTORY_BACKUP_DIR?.trim();
  const key = env.TESTHISTORY_BACKUP_KEY_FILE?.trim();
  const minutes = Number(env.TESTHISTORY_BACKUP_INTERVAL_MINUTES ?? 0);
  check(
    key && target && Number.isSafeInteger(minutes) && minutes >= 0 && minutes <= 31 * 1440,
    "INVALID_BACKUP_CONFIG"
  );
  const root = resolve(target);
  await directory(root);
  const keyFile = resolve(key);
  const rel = relative(root, await realpath(keyFile));
  check(isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep), "KEY_INSIDE_BACKUP");
  (await readBackupKey(keyFile, root)).fill(0);
  return {
    root,
    keyFile,
    source,
    intervalMs: minutes * 60000,
    prefix: "th-" + backupScope(source) + "-"
  };
}

async function latest(config: Schedule) {
  const entries = (await readdir(config.root, { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name.startsWith(config.prefix) &&
        /^\d{13}-[0-9a-f-]{36}$/.test(entry.name.slice(config.prefix.length))
    )
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const name of entries) {
    const path = join(config.root, name);
    try {
      const summary = await readBackupSummary({ path, keyFile: config.keyFile });
      if (summary.driver === config.source.driver) return { path, summary };
    } catch {
      /* No authenticated completion marker, for example after a host restart. */
    }
  }
}

export function createBackupService(store: AppStore, env: NodeJS.ProcessEnv = process.env) {
  let config: Schedule | undefined;
  let state: BackupState = { status: "disabled", intervalMinutes: 0 };
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<unknown> | undefined;
  let lastPath: string | undefined;
  const shutdown = new AbortController();
  const progress: BackupProgress = (phase, processed, total) => {
    state.status = phase;
    state.progress = { processed, total };
  };

  function schedule() {
    clearTimeout(timer);
    delete state.nextAt;
    if (!config?.intervalMs || shutdown.signal.aborted) return;
    const due = state.last ? Date.parse(state.last.verifiedAt) + config.intervalMs : 0;
    const delay =
      state.status === "failed"
        ? Math.min(15 * 60000, config.intervalMs)
        : Math.max(1000, due - Date.now());
    state.nextAt = new Date(Date.now() + delay).toISOString();
    timer = setTimeout(
      () => {
        if (Date.now() < Date.parse(state.nextAt!) - 1000) schedule();
        else start();
      },
      Math.min(delay, 2_147_483_647)
    );
    timer.unref();
  }

  async function initialize() {
    if (
      !env.TESTHISTORY_BACKUP_DIR &&
      !env.TESTHISTORY_BACKUP_INTERVAL_MINUTES &&
      !env.TESTHISTORY_BACKUP_KEY_FILE
    )
      return;
    try {
      config = await configuration(store, env);
      const previous = await latest(config);
      lastPath = previous?.path;
      state = {
        status: "idle",
        intervalMinutes: config.intervalMs / 60000,
        ...(previous ? { last: previous.summary } : {})
      };
      schedule();
    } catch {
      config = undefined;
      state = { status: "failed", intervalMinutes: 0, error: "configuration" };
    }
  }

  function run<T>(
    phase: "capture" | "verify",
    work: (config: Schedule, signal: AbortSignal) => Promise<T>
  ) {
    if (!config || current || shutdown.signal.aborted) return;
    const active = config;
    clearTimeout(timer);
    state = {
      status: phase,
      startedAt: new Date().toISOString(),
      intervalMinutes: active.intervalMs / 60000,
      ...(state.last ? { last: state.last } : {})
    };
    const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(6 * 3600000)]);
    const operation = Promise.resolve()
      .then(() => work(active, signal))
      .then((result) => {
        state.status = "idle";
        return result;
      })
      .catch((error) => {
        state.error = signal.aborted
          ? "cancelled"
          : state.status === "verify"
            ? "verification"
            : "storage";
        state.status = "failed";
        throw error;
      })
      .finally(() => {
        current = undefined;
        delete state.progress;
        schedule();
      });
    current = operation;
    return operation;
  }
  function start() {
    const task = run("capture", async (active, signal) => {
      store.flushPersistence?.();
      const path = join(active.root, active.prefix + Date.now() + "-" + randomUUID());
      state.last = await createEncryptedBackup({
        path,
        source: active.source,
        keyFile: active.keyFile,
        objects: store.artifactObjects,
        signal,
        progress
      });
      lastPath = path;
    });
    // The failed state is returned via authenticated monitoring only.
    task?.catch(() => undefined);
    return !!task;
  }

  function verifyLatest() {
    if (!lastPath) return;
    const path = lastPath;
    return run("verify", async (active, signal) => {
      const result = await verifyEncryptedBackup({
        path,
        keyFile: active.keyFile,
        signal,
        progress,
        postgres: active.source.driver === "postgres" ? active.source.config : undefined
      });
      return result.refs;
    });
  }

  return {
    initialize,
    start,
    verifyLatest,
    status: () => ({ ...state, configured: !!config }),
    settled: () => current?.catch(() => undefined),
    async close() {
      shutdown.abort();
      clearTimeout(timer);
      await current?.catch(() => undefined);
    }
  };
}
export type BackupService = ReturnType<typeof createBackupService>;
