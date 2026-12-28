import { once } from "node:events";
import { link, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { allow, fixture } from "../testSupport/backupFixture.js";
import type { BackupDownload } from "./backupDownload.js";
import * as archives from "./encryptedBackup.js";

const signal = () => new AbortController().signal;
const day = 86400000;
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("preserves the manual catalog and delete identity over generated captures, checks, access changes, retries and restarts", async () => {
  const f = await fixture();
  const model: string[] = [];
  const verified = new Set<string>();
  let seed = 42789;
  function choose(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  }
  for (let i = 0; i < 60; i++) {
    await f.advance(1 + choose(999));
    const choice = choose(8);
    const id = model[choose(Math.max(1, model.length))];
    if (!id || choice < 3) {
      await f.capture();
      const next = f.status().lastId!;
      expect(model).not.toContain(next);
      model.unshift(next);
    } else if (choice === 3) {
      await f.restart(0, "0");
      verified.clear();
    } else if (choice === 4) {
      expect(await f.service.checkSelected(id, allow)).toBe("started");
      await f.service.settled();
      verified.add(id);
    } else if (choice === 5) {
      expect(await f.service.remove(id, () => false)).toBe("permission_denied");
    } else {
      const both = await Promise.all([f.service.remove(id, allow), f.service.remove(id, allow)]);
      expect(both).toEqual(["removed", "operation_busy"]);
      model.splice(model.indexOf(id), 1);
      expect(await f.service.remove(id, allow)).toBe("backup_missing");
    }
    const offset = choose(model.length + 2),
      limit = 1 + choose(4);
    const page = (await f.service.list(offset, limit, signal()))!;
    expect(page.total).toBe(model.length);
    expect(page.items.map((row) => row.id)).toEqual(model.slice(offset, offset + limit));
    for (const row of page.items) {
      expect(row.kind).toBe("manual");
      expect(row.drill?.status).toBe(verified.has(row.id) ? "passed" : undefined);
    }
    expect(f.status().lastId).toBe(model[0]);
    expect(f.status().last?.format).toBe(model.length ? "testhistory-encrypted-v1" : undefined);
    expect(f.status().nextAt).toBeUndefined();
    expect((await f.archives()).length).toBe(model.length);
  }
}, 30000);

it("does not repeat a deliberately removed scheduled slot on restart, even if a newer manual copy remains", async () => {
  const f = await fixture();
  await f.save({ kind: "cron", expression: "0 0 * * *", timeZone: "UTC" }, 30);
  await f.advance(day);
  const automatic = f.status().lastId!;
  const when = f.status().nextAt;
  const policy = f.settings();
  await f.advance(1000);
  await f.capture();
  const manual = f.status().lastId;
  expect((await f.service.list(0, 5, signal()))?.items.map((r) => r.kind)).toEqual([
    "manual",
    "scheduled"
  ]);
  expect(await f.service.remove(automatic, allow)).toBe("removed");
  expect(f.status().lastId).toBe(manual);
  await f.restart();
  expect(f.settings()).toEqual(policy);
  expect(f.status().nextAt).toBe(when);
  expect(f.status().lastId).toBe(manual);
  await f.advance(day - 1000);
  expect(await f.archives()).toHaveLength(2);
  expect(f.status().lastId).not.toBe(manual);
});

it("allows deleting a copy created by the environment interval without creating a saved policy", async () => {
  const f = await fixture();
  await f.restart(0, "45");
  await f.advance(1000);
  const automatic = f.status().lastId!;
  const nextAt = f.status().nextAt;
  expect((await f.service.list(0, 5, signal()))?.items[0]?.kind).toBe("scheduled");
  expect(await f.service.remove(automatic, allow)).toBe("removed");
  expect(await readdir(f.volume)).toEqual([]);
  expect(f.status().nextAt).toBe(nextAt);
  await f.restart(0, "0");
  expect(f.status().nextAt).toBeUndefined();
  expect(f.status().lastId).toBeUndefined();
});

it("protects a streaming backup against deletion and expiry, then releases it after cancellation", async () => {
  const f = await fixture();
  await f.save({ kind: "interval", minutes: 1440 }, 1);
  await f.advance(day);
  const id = f.status().lastId!;
  const abort = new AbortController();
  const reservation = await f.service.download(id, allow, signal());
  if (typeof reservation === "string") throw new Error(reservation);
  expect(await f.service.remove(id, allow)).toBe("operation_busy");
  await f.advance(day);
  expect(f.status().rotation?.removed).toBe(0);
  const reading = reservation.open(allow, abort.signal);
  if (typeof reading === "string") throw new Error(reading);
  const closed = new Promise<void>((resolve) => reading.stream.once("close", () => resolve()));
  reading.stream.on("error", () => {});
  expect(await f.service.remove(id, allow)).toBe("operation_busy");
  await f.advance(day);
  expect(f.status().rotation?.removed).toBe(1);
  expect(await f.archives()).toHaveLength(2);
  abort.abort();
  await closed;
  await f.advance(day);
  expect(f.status().rotation?.removed).toBe(2);
  expect(await f.archives()).toHaveLength(1);
});

it("keeps reservations independent across generated retries, revocations and late releases", async () => {
  const f = await fixture();
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    await f.advance(1000);
    await f.capture();
    ids.push(f.status().lastId!);
  }
  const active = new Map<string, BackupDownload>();
  const stale = new Map<string, BackupDownload>();
  let seed = 29877;
  for (let step = 0; step < 48; step++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const id = ids[(seed >>> 16) % ids.length]!;
    const previous = active.get(id);
    const next = await f.service.download(id, allow, signal());
    if (previous || active.size >= 2) {
      expect(next).toBe("operation_busy");
    } else {
      if (typeof next === "string") throw new Error(next);
      active.set(id, next);
      const old = stale.get(id);
      if (old) {
        old.release();
        expect(old.open(allow, signal())).toBe("backup_unavailable");
      }
    }
    if (previous) {
      if (seed % 2 === 0) previous.release();
      else expect(previous.open(() => false, signal())).toBe("permission_denied");
      active.delete(id);
      stale.set(id, previous);
    }
    for (const held of active.keys())
      expect(await f.service.remove(held, allow)).toBe("operation_busy");
  }
  expect(stale.size).toBe(ids.length);
  for (const reservation of active.values()) reservation.release();
  for (const id of ids) expect(await f.service.remove(id, allow)).toBe("removed");
});

it("checks session authority up to the destructive boundary and does not delete extra files or links", async () => {
  const f = await fixture();
  await f.capture();
  const id = f.status().lastId!;
  const path = join(f.volume, (await f.archives())[0]!);
  const snapshot = join(path, "snapshot.thb");
  const original = await readFile(snapshot);
  const initial = await readdir(path);
  const read = archives.readBackupRecord;
  let active = true;
  const spy = vi.spyOn(archives, "readBackupRecord").mockImplementation(async (options) => {
    const value = await read(options);
    if (options.path.includes("-prune-")) active = false;
    return value;
  });
  expect(await f.service.remove(id, () => active)).toBe("permission_denied");
  spy.mockRestore();
  expect(await readFile(snapshot)).toEqual(original);
  expect((await readdir(path)).sort()).toEqual(initial.sort());
  expect(f.status().lastId).toBe(id);
  const alias = join(f.root, "other");
  await link(snapshot, alias);
  expect(await f.service.remove(id, allow)).toBe("delete_failed");
  expect(await f.service.download(id, allow, signal())).toBe("backup_unavailable");
  expect(await readFile(alias)).toEqual(original);
  await rm(alias);
  await writeFile(join(path, "unrelated"), "keep");
  expect(await f.service.remove(id, allow)).toBe("delete_failed");
  expect(await readFile(join(path, "unrelated"), "utf8")).toBe("keep");
});

it("blocks a stream on live session revocation and frees its pin", async () => {
  const f = await fixture();
  await f.capture();
  const id = f.status().lastId!;
  let active = true;
  const reservation = await f.service.download(id, () => active, signal());
  if (typeof reservation === "string") throw new Error(reservation);
  const reading = reservation.open(() => active, signal());
  if (typeof reading === "string") throw new Error(reading);
  const closed = new Promise<void>((resolve) => reading.stream.once("close", () => resolve()));
  const stopped = once(reading.stream, "error");
  active = false;
  reading.stream.resume();
  await stopped;
  await closed;
  expect(await f.service.remove(id, allow)).toBe("removed");
});

it("does not open any backup outside the requested page", async () => {
  const f = await fixture();
  for (let i = 0; i < 7; i++) {
    await f.advance(1000);
    await f.capture();
  }
  const spy = vi.spyOn(archives, "readBackupRecord");
  const page = await f.service.list(3, 2, signal());
  expect(page).toMatchObject({ total: 7, limit: 2, offset: 3, unavailable: 0 });
  expect(page?.items).toHaveLength(2);
  expect(spy).toHaveBeenCalledTimes(2);
  expect((await f.service.list(10, 3, signal()))?.items).toEqual([]);
  expect(spy).toHaveBeenCalledTimes(2);
});

it("protects the recovery point until the end of attachment cleanup, including from scheduled expiry", async () => {
  const f = await fixture();
  await f.save({ kind: "interval", minutes: 1440 }, 1);
  await f.advance(day);
  const id = f.status().lastId!;
  const cleanup = f.service.verifyForCleanup()!;
  await cleanup.ready;
  expect(f.status().status).toBe("idle");
  expect(await f.service.remove(id, allow)).toBe("operation_busy");
  await f.advance(day);
  expect(f.status().rotation?.removed).toBe(0);
  expect(f.service.verifyForCleanup()).toBeUndefined();
  expect(await f.service.remove(id, allow)).toBe("operation_busy");
  cleanup.release();
  expect(await f.service.remove(id, allow)).toBe("removed");
  expect(await f.archives()).toHaveLength(1);
});

it("does not remove an entry changed during final validation", async () => {
  const f = await fixture();
  await f.capture();
  const id = f.status().lastId!;
  const path = join(f.volume, (await f.archives())[0]!);
  const read = archives.readBackupRecord;
  vi.spyOn(archives, "readBackupRecord").mockImplementation(async (options) => {
    const value = await read(options);
    if (options.path.includes("-prune-")) {
      await writeFile(join(options.path, "unexpected"), "private");
      await utimes(options.path, 1, 1);
    }
    return value;
  });
  expect(await f.service.remove(id, allow)).toBe("delete_failed");
  expect(await readFile(join(path, "unexpected"), "utf8")).toBe("private");
  expect(f.status().lastId).toBe(id);
});
