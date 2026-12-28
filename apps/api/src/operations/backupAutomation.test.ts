import type { BackupTiming } from "@testhistory/contracts";
import { randomUUID } from "node:crypto";
import { link, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { createFileBackedAppStore } from "../storeFilePersistence.js";
import { createBackupKey } from "./backupArchive.js";
import { createBackupService } from "./backupService.js";
import { backupLocation } from "./backupSettings.js";
import { rotateBackups } from "./backupCatalog.js";
import * as archivesApi from "./encryptedBackup.js";

const { backupScope, readBackupRecord } = archivesApi;

const minute = 60_000;
const day = 1440 * minute;
const interval = (minutes: number): BackupTiming => ({ kind: "interval", minutes });
const allow = () => true;
const start = Date.parse("2026-01-05T00:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

afterEach(() => vi.useRealTimers());

async function fixture() {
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

it("commits private settings atomically, rejects stale, invalid and revoked writes and fails closed on damaged settings", async () => {
  const f = await fixture();
  const initial = f.settings();
  expect(initial).toEqual({ timing: { kind: "manual" }, revision: "env-0", retentionDays: null });
  const input = { ...initial, timing: interval(1), retentionDays: 1 };
  expect(await f.service.updateSchedule({ ...input, retentionDays: "1" }, allow)).toBe(
    "invalid_schedule"
  );
  expect(await f.service.updateSchedule(input, () => false)).toBe("permission_denied");
  expect(await readdir(f.volume)).toEqual([]);
  expect(f.settings()).toEqual(initial);
  const writing = f.service.updateSchedule(input, allow);
  expect(f.service.start()).toBe(false);
  expect(await f.service.updateSchedule(input, allow)).toBe("operation_busy");
  expect(await writing).toBe("saved");
  const saved = f.settings();
  const raw = await readFile(f.config, "utf8");
  expect(raw).not.toContain(f.root);
  expect(raw).not.toContain((await readFile(f.keyFile, "utf8")).trim());
  expect(await f.service.updateSchedule(initial, allow)).toBe("schedule_changed");
  expect(await f.service.updateSchedule({ ...saved, retentionDays: 90 }, () => false)).toBe(
    "permission_denied"
  );
  expect(await readFile(f.config, "utf8")).toBe(raw);
  const disk = JSON.parse(raw);
  disk.schedule.revision = randomUUID();
  await writeFile(f.config, JSON.stringify(disk));
  expect(await f.service.updateSchedule(saved, allow)).toBe("schedule_changed");
  expect(f.settings()).toEqual(disk.schedule);
  await writeFile(f.config, "{");
  expect(await f.service.updateSchedule(disk.schedule, allow)).toBe("write_failed");
  await f.advance(minute);
  expect(f.status()).toMatchObject({ status: "failed", error: "configuration" });
  expect(await f.archives()).toEqual([]);
  expect(f.settings()).toEqual(disk.schedule);
  await f.restart();
  expect(f.status()).toMatchObject({ configured: false, error: "configuration" });
  expect(f.status().nextAt).toBeUndefined();
  expect(f.service.startDrill()).toBe(false);
  expect(await f.service.updateSchedule(saved, allow)).toBe("backup_unavailable");
  expect(await readFile(f.config, "utf8")).toBe("{");
});

it("rechecks the disk policy before capture even if a different writer keeps the same revision", async () => {
  const f = await fixture();
  await f.save(interval(1440), 1);
  await f.advance(day);
  const archives = await f.archives();
  const disk = JSON.parse(await readFile(f.config, "utf8"));
  disk.schedule.timing = { kind: "manual" };
  await writeFile(f.config, JSON.stringify(disk));
  await f.advance(day);
  expect(f.settings().timing.kind).toBe("manual");
  expect(f.status().nextAt).toBeUndefined();
  expect(await f.archives()).toEqual(archives);
});

it("uses the saved zone across restarts, catches up once and leaves the weekly cadence intact after manual work", async () => {
  const f = await fixture();
  const timing = { kind: "weekly", weekday: 1, time: "04:00", timeZone: "Europe/Moscow" } as const;
  await f.save(timing, 14);
  const first = start + 60 * minute;
  expect(f.status().nextAt).toBe(iso(first));
  await f.advance(30 * minute);
  await f.capture();
  expect(f.status().nextAt).toBe(iso(first));
  await f.restart();
  expect(f.status().nextAt).toBe(iso(first));
  await f.advance(30 * minute);
  expect(f.status().last?.verifiedAt).toBe(iso(first));
  await f.advance(minute);
  await f.capture();
  await f.restart();
  expect(f.status().nextAt).toBe(iso(first + 7 * day));
  await f.restart(21 * day);
  expect(f.status().nextAt).toBe(iso(Date.now() + 1000));
  vi.advanceTimersByTime(1000);
  expect(f.status().operation).toBe("scheduled");
  expect(f.service.start()).toBe(false);
  expect(f.service.startDrill()).toBe(false);
  expect(f.service.verifyLatest()).toBeUndefined();
  expect(await f.service.updateSchedule(f.settings(), allow)).toBe("operation_busy");
  await f.service.settled();
  expect(f.status().nextAt).toBe(iso(first + 28 * day));
  expect(f.status().rotation).toMatchObject({ removed: 1, failed: 0 });
  expect(await f.archives()).toHaveLength(3);
  await f.restart();
  expect(f.status().nextAt).toBe(iso(first + 28 * day));
  await f.save({ kind: "manual" });
  await f.restart(28 * day);
  expect(f.status().nextAt).toBeUndefined();
  expect(await f.archives()).toHaveLength(3);
  expect(f.service.startDrill()).toBe(true);
  expect(f.service.startDrill()).toBe(false);
  expect(f.service.start()).toBe(false);
  await f.service.settled();
  expect(f.status().drill?.status).toBe("passed");
  await f.service.close();
  expect(f.service.start()).toBe(false);
  expect(f.service.startDrill()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("handles an interval longer than a platform timer and keeps the previous copy after a capture failure", async () => {
  const f = await fixture();
  await f.save(interval(44640), 1);
  await f.advance(31 * day - 1);
  expect(await f.archives()).toEqual([]);
  await f.advance(1);
  const first = f.status().last;
  expect(first?.verifiedAt).toBe(iso(start + 31 * day));
  await rename(f.keyFile, f.keyFile + ".off");
  await f.advance(31 * day);
  expect(f.status()).toMatchObject({
    status: "failed",
    last: first,
    error: "storage",
    nextAt: iso(Date.now() + 15 * minute)
  });
  expect(await f.archives()).toHaveLength(1);
  await rename(f.keyFile + ".off", f.keyFile);
  await f.advance(15 * minute - 1);
  expect(f.status().last).toEqual(first);
  await f.advance(1);
  expect(f.status()).toMatchObject({ status: "idle", rotation: { removed: 1, failed: 0 } });
  expect(await f.archives()).toHaveLength(1);
  expect(f.status().last?.verifiedAt).toBe(iso(Date.now()));
});

it("only expires complete scheduler-owned archives and rejects foreign, edited, renamed, incomplete and linked files", async () => {
  const f = await fixture();
  await f.save(interval(1));
  for (let i = 0; i < 6; i++) await f.advance(minute);
  const [expires, extra, linked, renamed, tampered, incomplete] = await f.archives();
  const path = (name: string, part: string) => join(f.volume, name, part);
  await writeFile(path(extra!, "untouched.txt"), "untouched");
  await link(path(linked!, "snapshot.thb"), join(f.root, "other"));
  const changedName = f.prefix + start + "-" + randomUUID();
  await rename(join(f.volume, renamed!), join(f.volume, changedName));
  await writeFile(path(tampered!, "verified.thb"), "invalid");
  await rename(path(incomplete!, "verified.thb"), join(f.root, "off"));
  const foreign = "th-0123456789abcdef-" + start + "-" + randomUUID();
  await mkdir(join(f.volume, foreign));
  await f.advance(1);
  await f.capture();
  const manuallyCreated = (await f.archives()).find((name) =>
    name.startsWith(f.prefix + Date.now())
  )!;
  expect(
    (await readBackupRecord({ path: join(f.volume, manuallyCreated), keyFile: f.keyFile }))
      .scheduled
  ).toBeUndefined();
  const retained = (await f.archives()).filter((name) => name !== expires);
  await f.save(interval(1440), 1);
  await f.advance(day);
  const newest = (await f.archives()).find((name) => name.startsWith(f.prefix + Date.now()))!;
  expect(f.status().rotation).toMatchObject({ removed: 1, failed: 2 });
  expect(await f.archives()).toEqual([...retained, newest].sort());
  expect(await readFile(path(extra!, "untouched.txt"), "utf8")).toBe("untouched");
  expect(
    (await readBackupRecord({ path: join(f.volume, newest), keyFile: f.keyFile })).scheduled
  ).toMatchObject({
    name: newest,
    revision: f.settings().revision
  });
  expect(JSON.stringify(f.status())).not.toContain(f.prefix);
  expect(JSON.stringify(f.status())).not.toContain(f.root);
});

it("checks the live retention setting again before removing an expired archive", async () => {
  const f = await fixture();
  await f.save(interval(1440));
  await f.advance(day);
  await f.advance(day);
  const archives = await f.archives();
  expect(archives).toHaveLength(2);
  const newest = {
    path: join(f.volume, archives[1]!),
    summary: f.status().last!,
    revision: f.settings().revision
  };
  const policy = { ...f.settings(), retentionDays: 1 };
  const run = () => rotateBackups(f.location, newest, policy, new AbortController().signal);
  expect(await run()).toMatchObject({ removed: 0, failed: 1 });
  await writeFile(f.config, "broken");
  expect(await run()).toMatchObject({ removed: 0, failed: 1 });
  expect(await f.archives()).toEqual(archives);
  await rename(newest.path, join(f.root, "moved"));
  expect(await run()).toMatchObject({ removed: 0, failed: 1 });
  expect(await f.archives()).toEqual(archives.slice(0, 1));
});

it.each(["disable", "corrupt", "move", "missing-data", "abort"])(
  "returns a claimed archive before deletion on concurrent change (%s)",
  async (change) => {
    const f = await fixture();
    await f.save(interval(1440));
    await f.advance(day);
    await f.advance(day);
    const [first, second] = await f.archives();
    const newest = {
      path: join(f.volume, second!),
      summary: f.status().last!,
      revision: f.settings().revision
    };
    const policy = { ...f.settings(), retentionDays: 1 };
    const disk = JSON.parse(await readFile(f.config, "utf8"));
    await writeFile(f.config, JSON.stringify({ ...disk, schedule: policy }));
    const abort = new AbortController();
    let claimed = false;
    const read = vi.spyOn(archivesApi, "readBackupRecord").mockImplementation(async (options) => {
      const record = await readBackupRecord(options);
      if (options.path.includes("-prune-")) {
        claimed = true;
        if (change === "disable") await writeFile(f.config, JSON.stringify(disk));
        if (change === "corrupt") await writeFile(f.config, "broken");
        if (change === "move") await rename(newest.path, join(f.root, "moved"));
        if (change === "missing-data")
          await rename(join(newest.path, "snapshot.thb"), join(f.root, "moved"));
        if (change === "abort") abort.abort();
      }
      return record;
    });
    try {
      const rotation = rotateBackups(f.location, newest, policy, abort.signal);
      if (change === "abort") await expect(rotation).rejects.toMatchObject({ name: "AbortError" });
      else expect(await rotation).toMatchObject({ removed: 0, failed: 1 });
    } finally {
      read.mockRestore();
    }
    expect(claimed).toBe(true);
    const record = await readBackupRecord({ path: join(f.volume, first!), keyFile: f.keyFile });
    expect(record.scheduled?.name).toBe(first);
    expect((await readdir(f.volume)).some((name) => name.includes("-prune-"))).toBe(false);
  }
);

it("keeps an expired backup if the replacement has been truncated despite its intact marker", async () => {
  const f = await fixture();
  await f.save(interval(1440));
  await f.advance(day);
  await f.advance(day);
  const archives = await f.archives();
  const newest = {
    path: join(f.volume, archives[1]!),
    summary: f.status().last!,
    revision: f.settings().revision
  };
  const policy = { ...f.settings(), retentionDays: 1 };
  const disk = JSON.parse(await readFile(f.config, "utf8"));
  await writeFile(f.config, JSON.stringify({ ...disk, schedule: policy }));
  const file = join(newest.path, "snapshot.thb");
  const snapshot = await readFile(file);
  for (const length of [0, 1, Math.floor(snapshot.length / 2), snapshot.length - 1]) {
    await writeFile(file, snapshot.subarray(0, length));
    const result = await rotateBackups(f.location, newest, policy, new AbortController().signal);
    expect(result).toMatchObject({ removed: 0, failed: 1 });
    expect(await f.archives()).toEqual(archives);
  }
});

it("limits removals, without allowing protected archives to block the rest of the batch", async () => {
  const f = await fixture();
  await f.save(interval(1));
  for (let i = 0; i < 34; i++) await f.advance(minute);
  const originals = await f.archives();
  expect(originals).toHaveLength(34);
  for (const entry of originals.slice(0, 33))
    await writeFile(join(f.volume, entry, "leave-alone"), "foreign");
  await f.save(interval(1440), 1);
  await f.advance(day);
  expect(f.status().rotation).toMatchObject({ removed: 1, failed: 33 });
  expect(await f.archives()).not.toContain(originals[33]);
  for (const entry of originals.slice(0, 33)) await rm(join(f.volume, entry, "leave-alone"));
  await f.advance(day);
  expect(f.status().rotation).toMatchObject({ removed: 32, failed: 0 });
  expect(await f.archives()).toHaveLength(3);
  await f.advance(day);
  expect(f.status().rotation).toMatchObject({ removed: 3, failed: 0 });
  expect(await f.archives()).toHaveLength(1);
}, 30000);

it("keeps all manual copies and exactly the unexpired scheduled copies across generated operation sequences", async () => {
  const f = await fixture();
  const archives: { at: number; manual: boolean }[] = [];
  let seed = 5018;
  const choose = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * max);
  };
  const hours = [6, 12, 24, 48];
  const policies = [1, 2, null, 5] as const;
  for (let i = 0; i < 24; i++) {
    const retention = policies[choose(policies.length)]!;
    const span = hours[choose(hours.length)]! * 60;
    await f.save(interval(span), retention);
    const due = Date.now() + span * minute;
    await f.advance(1);
    if (choose(7) < 3) {
      await f.capture();
      archives.push({ at: Date.now(), manual: true });
    }
    if (choose(7) < 3) await f.restart();
    expect(f.status().nextAt).toBe(iso(due));
    await f.advance(due - Date.now() - 1);
    expect(await f.archives()).toHaveLength(archives.length);
    await f.advance(1);
    archives.push({ at: due, manual: false });
    const expected = archives.filter(
      ({ at, manual }) => manual || retention === null || due - at < retention * day
    );
    expect(f.status().rotation?.removed ?? 0).toBe(archives.length - expected.length);
    archives.splice(0, archives.length, ...expected);
    const times = (await f.archives()).map((name) =>
      Number(name.slice(f.prefix.length, f.prefix.length + 13))
    );
    expect(times).toEqual(archives.map((a) => a.at));
    expect(f.status().last?.verifiedAt).toBe(iso(due));
  }
}, 30000);

it("restores cron from disk, coalesces missed slots and resumes on the calendar after errors", async () => {
  const f = await fixture();
  const timing = {
    kind: "cron",
    expression: "*/5 3-4 * * MON-FRI",
    timeZone: "Europe/Moscow"
  } as const;
  await f.save(timing, 1);
  expect(f.status().nextAt).toBe(iso(start + 5 * minute));
  await f.advance(minute);
  await f.capture();
  expect(f.status().nextAt).toBe(iso(start + 5 * minute));
  await f.restart(31 * minute);
  expect(f.settings().timing).toEqual(timing);
  expect(f.status().nextAt).toBe(iso(Date.now() + 1000));
  vi.advanceTimersByTime(1000);
  expect(f.service.start()).toBe(false);
  expect(f.service.startDrill()).toBe(false);
  await f.service.settled();
  expect(await f.archives()).toHaveLength(2);
  expect(f.status().nextAt).toBe(iso(start + 35 * minute));
  await f.restart();
  expect(f.status().nextAt).toBe(iso(start + 35 * minute));
  await rename(f.keyFile, f.keyFile + ".missing");
  await f.advance(3 * minute - 1000);
  expect(f.status()).toMatchObject({ status: "failed", nextAt: iso(start + 40 * minute) });
  expect(await f.archives()).toHaveLength(2);
  await rename(f.keyFile + ".missing", f.keyFile);
  await f.advance(5 * minute);
  expect(f.status()).toMatchObject({ status: "idle", nextAt: iso(start + 45 * minute) });
  const prior = f.settings();
  expect(
    await f.service.updateSchedule(
      { ...prior, timing: { ...timing, expression: "0 1 31 FEB *" } },
      allow
    )
  ).toBe("invalid_schedule");
  expect(f.settings()).toEqual(prior);
  expect(f.status().nextAt).toBe(iso(start + 45 * minute));
  await f.save({ ...timing, expression: "0 3 * * *" }, 1);
  expect(f.status().nextAt).toBe(iso(start + day));
  await f.advance(day - 40 * minute);
  expect(f.status().rotation).toMatchObject({ removed: 0, failed: 0 });
  await f.advance(day);
  expect(f.status().rotation).toMatchObject({ removed: 3, failed: 0 });
  expect(await f.archives()).toHaveLength(2);
  await f.save({ kind: "manual" });
  await f.advance(2 * day);
  expect(await f.archives()).toHaveLength(2);
});

it("keeps a near cron boundary and retries a missed monthly run in fifteen minutes", async () => {
  const f = await fixture();
  await f.advance(minute - 300);
  await f.save({ kind: "cron", expression: "1 0 5 * *", timeZone: "UTC" });
  expect(f.status().nextAt).toBe(iso(start + minute));
  await rename(f.keyFile, f.keyFile + ".missing");
  await f.advance(300);
  expect(f.status()).toMatchObject({ status: "failed", nextAt: iso(start + 16 * minute) });
  expect(await f.archives()).toHaveLength(0);
  await rename(f.keyFile + ".missing", f.keyFile);
  await f.advance(15 * minute);
  expect(f.status()).toMatchObject({ status: "idle", nextAt: "2026-02-05T00:01:00.000Z" });
  expect(await f.archives()).toHaveLength(1);
});

it("keeps a single timer through generated cron edits, rejected updates and restarts", async () => {
  const f = await fixture();
  for (let i = 0; i < 16; i++) {
    const step = 1 + ((i * 11) % 29);
    const timing = { kind: "cron", expression: "*/" + step + " * * * *", timeZone: "UTC" } as const;
    const stale = f.settings();
    await f.save(timing);
    const now = Date.now();
    const hour = Math.floor(now / (60 * minute)) * 60 * minute;
    const nextMinute = Math.min(60, (Math.floor((now - hour) / (step * minute)) + 1) * step);
    const due = hour + nextMinute * minute;
    expect(await f.service.updateSchedule(stale, allow)).toBe("schedule_changed");
    if (i % 3 === 0) await f.restart();
    expect(f.status().nextAt).toBe(iso(due));
    expect(vi.getTimerCount()).toBe(1);
    await f.advance(due - now - 1);
    expect(await f.archives()).toHaveLength(i);
    await f.advance(1);
    expect(f.status().last?.verifiedAt).toBe(iso(due));
    expect(await f.archives()).toHaveLength(i + 1);
  }
  await f.service.close();
  expect(vi.getTimerCount()).toBe(0);
}, 30000);
