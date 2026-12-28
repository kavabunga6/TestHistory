import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { lstat, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { withScratch } from "../privateScratch.js";
import { boundedRead, directory, newDirectory } from "./fileBackup.js";
import { check } from "./snapshotReferences.js";

const privateFile = { mode: 0o600, flag: "wx", flush: true } as const;
const cipherName = "aes-256-gcm";
const tagBytes = 16;
const nonceBytes = 12;
const version = "testhistory-backup-v1";
export const archiveEntryOverhead = tagBytes + nonceBytes;

export async function createBackupKey(path: string) {
  const key = resolve(path);
  await directory(dirname(key));
  await writeFile(key, randomBytes(32).toString("base64") + "\n", privateFile);
}

function outside(root: string, path: string) {
  const rel = relative(root, path);
  return isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep);
}

export async function readBackupKey(path: string, root: string) {
  const key = resolve(path);
  await directory(dirname(key));
  check(outside(root, key), "KEY_INSIDE_BACKUP");
  const encoded = (await boundedRead(key, 128)).toString("utf8").trim();
  const bytes = Buffer.from(encoded, "base64");
  check(bytes.length === 32 && bytes.toString("base64") === encoded, "INVALID_BACKUP_KEY");
  return bytes;
}

// Only remove a directory this operation created. Never accept a cleanup path from archive metadata.
export async function inNewDirectory<T>(
  target: string,
  forbidden: string,
  action: (preserve: () => void) => Promise<T>
) {
  await newDirectory(target, forbidden);
  const own = await lstat(target);
  let protectedOutput = false;
  try {
    return await action(() => {
      protectedOutput = true;
    });
  } catch (error) {
    // A lost PostgreSQL COMMIT acknowledgement leaves the outcome unknown. The
    // new schema may already refer to these verified objects.
    if (protectedOutput) throw new Error("RECOVERY_OUTCOME_UNKNOWN", { cause: error });
    const current = await lstat(target).catch(() => undefined);
    if (current?.isDirectory() && current.ino === own.ino && current.dev === own.dev) {
      await rm(target, { recursive: true, force: true }).catch(() => undefined);
    }
    throw error;
  }
}

export async function privateScratch<T>(action: (dir: string) => Promise<T>) {
  return withScratch(tmpdir(), "recovery", action);
}

export type Archive = Awaited<ReturnType<typeof openArchive>>;

// Each archive gets a fresh salt. Each logical slot has a distinct derived key. Slot names
// are fixed by the reader, independent of user input and object keys. Never reuse a slot.
export async function openArchive(
  target: string,
  keyFile: string,
  create = false,
  signal?: AbortSignal
) {
  const root = resolve(target);
  await directory(root);
  const saltPath = join(root, "salt");
  if (create) await writeFile(saltPath, randomBytes(32), privateFile);
  const salt = await boundedRead(saltPath, 32);
  check(salt.length === 32, "INVALID_BACKUP_SALT");
  const master = await readBackupKey(keyFile, root);
  function slot(name: string) {
    signal?.throwIfAborted();
    check(/^[a-z0-9_-]{1,80}$/.test(name), "INVALID_BACKUP_SLOT");
    const aad = Buffer.from(version + "/" + name);
    return {
      path: join(root, name + ".thb"),
      aad,
      key: Buffer.from(hkdfSync("sha256", master, salt, aad, 32))
    };
  }
  async function write(name: string, input: Readable | Buffer) {
    const { path, key, aad } = slot(name);
    const iv = randomBytes(nonceBytes);
    const cipher = createCipheriv(cipherName, key, iv);
    cipher.setAAD(aad);
    let bytes = 0;
    async function* envelope(source: AsyncIterable<Buffer>) {
      yield iv;
      for await (const part of source) {
        bytes += part.length;
        yield part;
      }
      yield cipher.getAuthTag();
    }
    await pipeline(
      Buffer.isBuffer(input) ? Readable.from([input]) : input,
      cipher,
      envelope,
      createWriteStream(path, { flags: "wx", mode: 0o600, flush: true }),
      { signal }
    );
    return bytes;
  }

  async function extract(name: string, limit: number, destination?: string) {
    const { path, key, aad } = slot(name);
    const stat = await lstat(path);
    const size = stat.size - archiveEntryOverhead;
    check(stat.isFile() && stat.nlink === 1 && size >= 0 && size <= limit, "INVALID_BACKUP_LENGTH");
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const current = await handle.stat();
      check(
        current.isFile() &&
          current.ino === stat.ino &&
          current.dev === stat.dev &&
          current.size === stat.size,
        "INVALID_BACKUP_FILE"
      );
      const iv = Buffer.alloc(nonceBytes),
        tag = Buffer.alloc(tagBytes);
      check(
        (await handle.read(iv, 0, nonceBytes, 0)).bytesRead === nonceBytes &&
          (await handle.read(tag, 0, tagBytes, size + nonceBytes)).bytesRead === tagBytes,
        "INCOMPLETE_BACKUP"
      );
      const cipher = createDecipheriv(cipherName, key, iv);
      cipher.setAAD(aad);
      cipher.setAuthTag(tag);
      const parts: Buffer[] = [];
      const sink = destination
        ? createWriteStream(destination, { flags: "wx", mode: 0o600, flush: true })
        : new Writable({
            write(chunk, _encoding, done) {
              parts.push(chunk);
              done();
            }
          });
      const source = size
        ? handle.createReadStream({
            start: nonceBytes,
            end: size + nonceBytes - 1,
            autoClose: false
          })
        : Readable.from([]);
      // The caller only consumes a private temporary file after final tag verification.
      await pipeline(source, cipher, sink, { signal });
      return destination ? Buffer.alloc(0) : Buffer.concat(parts, size);
    } finally {
      await handle.close();
    }
  }

  return {
    root,
    // A replacement in the same directory must invalidate a previous selection.
    stamp: createHash("sha256").update(salt).digest("hex").slice(0, 32),
    write,
    extract,
    async readJson<T>(name: string, limit = 16384): Promise<T> {
      return JSON.parse((await extract(name, limit)).toString("utf8")) as T;
    },
    writeJson: (name: string, value: unknown) => write(name, Buffer.from(JSON.stringify(value))),
    close() {
      master.fill(0);
    }
  };
}
