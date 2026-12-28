import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { inspectArchive } from "./backupCatalog.js";
import type { StoredBackup } from "./backupHistory.js";
import { check } from "./snapshotReferences.js";

type Inventory = Awaited<ReturnType<typeof inspectArchive>>;
const block = 512;
const padding = (size: number) => (block - (size % block)) % block;

// Only the fixed ASCII slots accepted by inspectArchive can enter this flat
// tar. Keep the encrypted bytes intact and never stage a second copy on disk.
function header(name: string, size: number, modified: number) {
  check(/^[a-z0-9_.-]{1,100}$/.test(name) && Number.isSafeInteger(size), "INVALID_TAR_ENTRY");
  const data = Buffer.alloc(block);
  const octal = (at: number, width: number, value: number) =>
    data.write(value.toString(8).padStart(width - 1, "0"), at, width - 1, "ascii");
  data.write(name, 0, "ascii");
  octal(100, 8, 0o600);
  octal(108, 8, 0);
  octal(116, 8, 0);
  if (size <= 0o77777777777) octal(124, 12, size);
  else {
    // GNU/base-256 size for individual entries over the ustar limit.
    data[124] = 0x80;
    data.writeBigUInt64BE(BigInt(size), 128);
  }
  octal(136, 12, modified);
  data.fill(32, 148, 156);
  data.write("0", 156);
  data.write("ustar", 257);
  data.write("00", 263);
  octal(
    148,
    7,
    data.reduce((sum, byte) => sum + byte, 0)
  );
  data[154] = 0;
  return data;
}

async function* parts(
  record: StoredBackup,
  { entries }: Inventory,
  authorized: () => boolean,
  signal: AbortSignal
) {
  const modified = Math.floor(Date.parse(record.summary.createdAt) / 1000);
  for (const entry of entries) {
    signal.throwIfAborted();
    check(authorized(), "PERMISSION_DENIED");
    const file = await open(
      join(record.path, entry.name),
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
    );
    try {
      const current = await file.stat();
      check(
        current.isFile() &&
          current.nlink === 1 &&
          current.ino === entry.ino &&
          current.dev === entry.dev &&
          current.size === entry.size &&
          current.ctimeMs === entry.ctimeMs,
        "BACKUP_CHANGED"
      );
      yield header(entry.name, entry.size, modified);
      let sent = 0;
      const body = file.createReadStream({
        autoClose: false,
        start: 0,
        end: entry.size - 1,
        signal
      });
      for await (const chunk of body) {
        signal.throwIfAborted();
        check(authorized(), "PERMISSION_DENIED");
        sent += chunk.length;
        yield chunk;
      }
      check(sent === entry.size && (await file.stat()).ctimeMs === entry.ctimeMs, "BACKUP_CHANGED");
      if (padding(sent)) yield Buffer.alloc(padding(sent));
    } finally {
      await file.close();
    }
  }
  yield Buffer.alloc(block * 2);
}

export function backupTar(record: StoredBackup, inventory: Inventory) {
  const size = inventory.entries.reduce((n, f) => n + block + f.size + padding(f.size), 2 * block);
  check(Number.isSafeInteger(size), "INVALID_TAR_LENGTH");
  const time = new Date(record.summary.createdAt).toISOString().replace(/[-:]/g, "").split(".")[0];
  const filename = "testhistory-" + time + "Z-" + record.id.split("-")[1] + ".tar";

  return {
    size,
    filename,
    stream(allowed: () => boolean, signal: AbortSignal) {
      return Readable.from(parts(record, inventory, allowed, signal), {
        objectMode: false,
        signal
      });
    }
  };
}
