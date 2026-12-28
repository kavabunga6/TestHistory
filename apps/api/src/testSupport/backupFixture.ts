import type { BackupTiming } from "@testhistory/contracts";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, vi } from "vitest";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createBackupKey } from "../operations/backupArchive.js";
import { createBackupService } from "../operations/backupService.js";
import { backupLocation } from "../operations/backupSettings.js";
import { backupScope } from "../operations/encryptedBackup.js";

export const start = Date.parse("2026-01-05T00:00:00Z");
export const allow = () => true;
export async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "th-schedule-"));
  const file = join(root, "store.json");
  const keyFile = join(root, "key");
  const volume = join(root, "backups");
  await mkdir(volume);
  await createBackupKey(keyFile);
  const store = createFileBackedAppStore(file);
  const env = {
    TESTHISTORY_BACKUP_DIR: volume,
    TESTHISTORY_BACKUP_KEY_FILE: keyFile,
    TESTHISTORY_BACKUP_INTERVAL_MINUTES: "0"
  };
  const prefix = "th-" + backupScope({ driver: "file", path: file }) + "-";
  const config = join(volume, "." + prefix + "schedule.json");
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(start);
  let service = createBackupService(store, env);
  onTestFinished(async () => {
    await service.close();
    store.closePersistence!();
    await rm(root, { recursive: true, force: true });
  });
  await service.initialize();
  const status = () => service.status();
  const settings = () => status().schedule!;
  const save = async (timing: BackupTiming, retentionDays: number | null = null) => {
    const revision = settings().revision;
    expect(await service.updateSchedule({ revision, timing, retentionDays }, allow)).toBe("saved");
    expect(settings()).toMatchObject({ timing, retentionDays });
    expect(settings().revision).not.toBe(revision);
  };
  return {
    root,
    file,
    keyFile,
    volume,
    config,
    prefix,
    location: await backupLocation(store, env),
    status,
    settings,
    save,
    get service() {
      return service;
    },
    async archives() {
      return (await readdir(volume, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
    },
    async restart(elapsed = 0, minutes = "1") {
      await service.close();
      vi.advanceTimersByTime(elapsed);
      service = createBackupService(store, {
        ...env,
        TESTHISTORY_BACKUP_INTERVAL_MINUTES: minutes
      });
      await service.initialize();
    },
    async advance(ms: number) {
      vi.advanceTimersByTime(ms);
      await service.settled();
    },
    async capture() {
      expect(service.start()).toBe(true);
      await service.settled();
      expect(status().status).toBe("idle");
    }
  };
}
