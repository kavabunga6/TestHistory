import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdtemp, open, opendir, realpath, rm, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const machine = createHash("sha256").update(hostname()).digest("hex").slice(0, 16);
const ownerFile = ".testhistory-owner";
const startedAt = Date.now() - process.uptime() * 1000;
const grace = 10 * 60_000;
const prefix = (kind: "spool" | "recovery") => "testhistory-" + kind + "-v1-" + machine + "-";
const cleanupOptions = { force: true, recursive: true, maxRetries: 3, retryDelay: 50 } as const;

export async function withScratch<T>(
  root: string,
  kind: "spool" | "recovery",
  work: (path: string) => Promise<T>
) {
  const base = await realpath(root);
  const path = await mkdtemp(join(base, prefix(kind)));
  const identity = await lstat(path, { bigint: true });
  try {
    await writeFile(
      join(path, ownerFile),
      [basename(path), identity.dev, identity.ino, process.pid].join("\n"),
      { flag: "wx", mode: 0o600 }
    );
    return await work(path);
  } finally {
    await removeOwned(base, path, identity);
  }
}

async function removeOwned(base: string, path: string, identity: { dev: bigint; ino: bigint }) {
  const info = await lstat(path, { bigint: true });
  if (
    !info.isDirectory() ||
    info.ino !== identity.ino ||
    info.dev !== identity.dev ||
    dirname(path) !== base ||
    (await realpath(path)) !== path
  )
    throw new Error("Scratch location changed");
  await rm(path, cleanupOptions);
}

// Signal 0 only queries existence. Missing permissions and PID reuse must
// conservatively keep a directory. PID 1 can also restart inside a container.
function ownerGone(pid: number, modified: number, born: number) {
  // A stale or copied marker alone is not proof of a restart. Require the
  // directory itself to predate this process, even for containers reusing PID 1.
  if (pid === process.pid) return born > 0 && Math.max(born, modified) + grace < startedAt;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

async function sweepOne(root: string, name: string) {
  const path = join(root, name);
  const info = await lstat(path, { bigint: true });
  if (
    !info.isDirectory() ||
    (process.getuid && (Number(info.uid) !== process.getuid() || (info.mode & 0o077n) !== 0n))
  )
    return false;
  const marker = join(path, ownerFile);
  const meta = await lstat(marker);
  if (!meta.isFile() || meta.size > 256 || meta.mtimeMs + grace > Date.now()) return false;
  const handle = await open(marker, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  const content = Buffer.alloc(257);
  try {
    const { bytesRead } = await handle.read(content);
    if (bytesRead !== meta.size) return false;
  } finally {
    await handle.close();
  }
  const [folder, dev, ino, pid, ...extra] = content.toString("utf8", 0, meta.size).split("\n");
  if (
    folder !== name ||
    dev !== String(info.dev) ||
    ino !== String(info.ino) ||
    extra.length ||
    !pid ||
    !/^[1-9]\d{0,9}$/.test(pid) ||
    Number(pid) > 2147483647 ||
    !ownerGone(Number(pid), meta.mtimeMs, Number(info.birthtimeMs))
  )
    return false;
  await removeOwned(root, path, info);
  return true;
}

export async function sweepPrivateScratch(
  roots = [tmpdir(), process.env.TESTHISTORY_UPLOAD_SPOOL_DIR?.trim() || tmpdir()]
) {
  let removed = 0,
    failed = 0;
  const names = [prefix("spool"), prefix("recovery")];
  for (const root of new Set(roots)) {
    try {
      const base = await realpath(root);
      for await (const entry of await opendir(base)) {
        if (
          !entry.isDirectory() ||
          !names.some(
            (start) =>
              entry.name.startsWith(start) &&
              /^[A-Za-z0-9]{6}$/.test(entry.name.slice(start.length))
          )
        )
          continue;
        try {
          if (await sweepOne(base, entry.name)) removed++;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") failed++;
        }
      }
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}
