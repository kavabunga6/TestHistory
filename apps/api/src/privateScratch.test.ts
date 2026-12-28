import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  unlink,
  utimes,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { sweepPrivateScratch, withScratch } from "./privateScratch.js";

afterEach(() => vi.restoreAllMocks());

it("sweeps only private, identified scratch belonging to dead local processes", async () => {
  const base = await mkdtemp(join(tmpdir(), "scratch-fixture-"));
  const dead = 9876543,
    active = 9876544,
    denied = 9876545;
  vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
    expect(signal).toBe(0);
    if (pid === dead || pid === denied)
      throw Object.assign(new Error("signal probe"), { code: pid === dead ? "ESRCH" : "EPERM" });
    return true;
  });
  try {
    for (const kind of ["spool", "recovery"] as const) {
      const root = join(base, kind);
      await mkdir(root, { mode: 0o700 });
      await withScratch(root, kind, async (current) => {
        const prefix = basename(current).slice(0, -6);
        const keep = new Set([basename(current)]);
        let expected = 0;
        for (let mask = 0; mask < 32; mask++) {
          const name = prefix + String(mask).padStart(6, "0");
          const path = join(root, name);
          await mkdir(path, { mode: 0o700 });
          const info = await lstat(path, { bigint: true });
          const pid = [dead, active, denied, process.pid][mask % 4]!;
          const marker = join(path, ".testhistory-owner");
          if (!(mask & 4)) {
            await writeFile(
              marker,
              [name, info.dev, info.ino + (mask & 8 ? 1n : 0n), pid].join("\n")
            );
            if (!(mask & 16)) await utimes(marker, new Date(0), new Date(0));
          }
          await writeFile(join(path, "bytes"), "test");
          if (mask === 0) expected++;
          else keep.add(name);
        }
        const link = join(root, prefix + "Linked");
        await symlink(current, link, "junction");
        keep.add(basename(link));
        try {
          expect(await sweepPrivateScratch([root, root])).toEqual({ removed: expected, failed: 0 });
          expect(await sweepPrivateScratch([root])).toEqual({ removed: 0, failed: 0 });
          expect(new Set(await readdir(root))).toEqual(keep);
        } finally {
          await unlink(link);
        }
      });
      const remaining = await readdir(root);
      await expect(
        withScratch(root, kind, async (path) => {
          await writeFile(join(path, "partial"), "x");
          throw new Error("interrupted");
        })
      ).rejects.toThrow("interrupted");
      expect(new Set(await readdir(root))).toEqual(new Set(remaining));
    }
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
