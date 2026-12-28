import type { BackupSchedule, ServerMetrics } from "@testhistory/contracts";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { AppStore } from "../store.js";
import { loadBackupHistory, rotateBackups } from "./backupCatalog.js";
import type { BackupProgress } from "./backupObjects.js";
import { nextBackupAt, validBackupSchedule } from "./backupSchedule.js";
import {
  backupLocation,
  readBackupSettings,
  saveBackupSettings,
  type BackupLocation
} from "./backupSettings.js";
import { createEncryptedBackup, verifyEncryptedBackup } from "./encryptedBackup.js";
import { check } from "./snapshotReferences.js";

export { backupSource } from "./backupSettings.js";

type BackupStatus = ServerMetrics["backup"];
type Operation = NonNullable<BackupStatus["operation"]>;

class ScheduleReadError extends Error {}

function interval({ timing }: BackupSchedule) {
  switch (timing.kind) {
    case "manual":
    case "cron": // Calendar expressions do not have a fixed interval.
      return 0;
    case "daily":
      return 1440;
    case "weekly":
      return 7 * 1440;
    case "interval":
      return timing.minutes;
  }
}

export function createBackupService(store: AppStore, env: NodeJS.ProcessEnv = process.env) {
  let location: BackupLocation | undefined;
  let state: BackupStatus = { status: "disabled", configured: false, intervalMinutes: 0 };
  let timer: NodeJS.Timeout | undefined;
  let current: Promise<unknown> | undefined;
  let lastPath: string | undefined;
  let previous = 0;
  let retryAt: number | undefined;
  const shutdown = new AbortController();
  const progress: BackupProgress = (phase, processed, total) => {
    state.status = phase;
    state.progress = { processed, total };
  };

  function disarm() {
    clearTimeout(timer);
    delete state.nextAt;
  }

  function schedule() {
    disarm();
    if (!state.schedule || shutdown.signal.aborted || current) return;
    const due = retryAt ?? nextBackupAt(state.schedule.timing, previous);
    if (due === undefined) return;
    const now = Date.now();
    const target = due > now ? due : now + 1000;
    state.nextAt = new Date(target).toISOString();
    function wake() {
      const remaining = target - Date.now();
      if (remaining <= 0) {
        start("scheduled");
        return;
      }
      timer = setTimeout(wake, Math.min(remaining, 2_147_483_647));
      timer.unref();
    }
    wake();
  }

  function applySchedule(policy: BackupSchedule, anchor: number) {
    state.schedule = policy;
    state.intervalMinutes = interval(policy);
    previous = anchor;
    retryAt = undefined;
  }

  async function initialize() {
    if (
      !env.TESTHISTORY_BACKUP_DIR &&
      !env.TESTHISTORY_BACKUP_INTERVAL_MINUTES &&
      !env.TESTHISTORY_BACKUP_KEY_FILE
    )
      return;
    try {
      const active = await backupLocation(store, env);
      const settings = await readBackupSettings(active, env);
      const history = await loadBackupHistory(active, settings, shutdown.signal);
      lastPath = history.last?.path;
      location = active;
      state = {
        status: "idle",
        configured: true,
        intervalMinutes: 0,
        ...(history.last && { last: history.last.summary })
      };
      applySchedule(settings.schedule, history.previous);
      schedule();
    } catch {
      location = undefined;
      state = { status: "failed", configured: false, intervalMinutes: 0, error: "configuration" };
    }
  }

  function exclusive<T>(work: () => Promise<T>) {
    disarm();
    const pending = Promise.resolve()
      .then(work)
      .finally(() => {
        current = undefined;
        schedule();
      });
    current = pending;
    return pending;
  }

  async function scheduleUnchanged(active: BackupLocation, signal: AbortSignal) {
    const stored = await readBackupSettings(active, env).catch((cause: unknown) => {
      throw new ScheduleReadError("INVALID_BACKUP_CONFIG", { cause });
    });
    if (isDeepStrictEqual(stored.schedule, state.schedule)) return true;
    const history = await loadBackupHistory(active, stored, signal);
    applySchedule(stored.schedule, history.previous);
    return false;
  }

  async function updateSchedule(input: unknown, authorized: () => boolean) {
    if (!validBackupSchedule(input)) return "invalid_schedule";
    const active = location;
    if (!active || shutdown.signal.aborted) return "backup_unavailable";
    if (current) return "operation_busy";
    if (state.schedule?.revision !== input.revision) return "schedule_changed";
    return exclusive(async () => {
      try {
        const saved = await saveBackupSettings(
          active,
          input,
          () => !shutdown.signal.aborted && authorized()
        );
        if (saved === "schedule_changed") await scheduleUnchanged(active, shutdown.signal);
        if (typeof saved === "string") return saved;
        applySchedule(saved.schedule, saved.effectiveAt);
        return "saved";
      } catch {
        return "write_failed";
      }
    });
  }

  function run<T>(
    operation: Operation,
    work: (config: BackupLocation, signal: AbortSignal) => Promise<T>
  ) {
    if (!location || current || shutdown.signal.aborted) return;
    const active = location;
    const started = Date.now();
    const drill = operation === "drill" || operation === "cleanup";
    state.status = drill ? "verify" : "capture";
    state.startedAt = new Date(started).toISOString();
    state.operation = operation;
    delete state.error;
    const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(6 * 3600000)]);
    return exclusive(async () => {
      try {
        const result = await work(active, signal);
        state.status = "idle";
        return result;
      } catch (error) {
        state.error = signal.aborted
          ? "cancelled"
          : error instanceof ScheduleReadError
            ? "configuration"
            : state.status === "verify"
              ? "verification"
              : "storage";
        state.status = "failed";
        if (operation === "scheduled" && state.schedule) {
          const now = Date.now();
          const next = nextBackupAt(state.schedule.timing, now);
          retryAt = Math.min(now + 15 * 60_000, next ?? Infinity);
        }
        throw error;
      } finally {
        if (drill)
          state.drill = {
            checkedAt: new Date().toISOString(),
            durationMs: Math.max(0, Date.now() - started),
            status: state.status === "idle" ? "passed" : "failed"
          };
        if (state.status !== "failed") delete state.operation;
        delete state.progress;
      }
    });
  }

  function start(origin: "manual" | "scheduled" = "manual") {
    const task = run(origin, async (active, signal) => {
      const scheduled = origin === "scheduled";
      if (scheduled && !(await scheduleUnchanged(active, signal))) return;
      signal.throwIfAborted();
      store.flushPersistence?.();
      const path = join(active.root, active.prefix + Date.now() + "-" + randomUUID());
      const policy = state.schedule!;
      const summary = await createEncryptedBackup({
        path,
        source: active.source,
        keyFile: active.keyFile,
        objects: store.artifactObjects,
        signal,
        progress,
        ...(scheduled && { scheduledRevision: policy.revision })
      });
      state.last = summary;
      lastPath = path;
      delete state.drill;
      if (scheduled || policy.revision.startsWith("env-")) {
        previous = Date.parse(summary.verifiedAt);
        retryAt = undefined;
      }
      if (scheduled) {
        delete state.rotation;
        if (policy.retentionDays !== null)
          state.rotation = await rotateBackups(
            active,
            { path, summary, revision: policy.revision },
            policy,
            signal
          );
      }
    });
    task?.catch(() => undefined);
    return !!task;
  }

  function verifyLatest(operation: "cleanup" | "drill" = "cleanup") {
    if (!lastPath) return;
    const path = lastPath;
    return run(operation, async (active, signal) => {
      const result = await verifyEncryptedBackup({
        path,
        keyFile: active.keyFile,
        signal,
        progress,
        postgres: active.source.driver === "postgres" ? active.source.config : undefined
      });
      check(isDeepStrictEqual(result.summary, state.last), "BACKUP_CHANGED");
      return result.refs;
    });
  }

  return {
    initialize,
    start: () => start(),
    updateSchedule,
    verifyLatest,
    startDrill() {
      const task = verifyLatest("drill");
      task?.catch(() => undefined);
      return !!task;
    },
    status: () => ({ ...state }),
    settled: () => current?.catch(() => undefined),
    async close() {
      shutdown.abort();
      disarm();
      await current?.catch(() => undefined);
    }
  };
}
export type BackupService = ReturnType<typeof createBackupService>;
