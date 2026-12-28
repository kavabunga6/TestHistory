import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isDeepStrictEqual } from "node:util";
import { createGunzip } from "node:zlib";
import { MAX_SNAPSHOT_BYTES } from "../storeFilePersistence.js";
import { check, snapshotReferences } from "./snapshotReferences.js";

const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const hashPattern = /^[0-9a-f]{64}$/;
const privateFile = { flag: "wx", mode: 0o600, flush: true } as const;

export async function directory(path: string) {
  const stat = await lstat(path);
  check(
    stat.isDirectory() && !stat.isSymbolicLink() && relative(path, await realpath(path)) === "",
    "UNSAFE_DIRECTORY"
  );
}

export async function fileSize(path: string) {
  const stat = await lstat(path);
  check(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1, "UNSAFE_FILE");
  return stat.size;
}

export async function boundedRead(path: string, limit: number) {
  check((await fileSize(path)) <= limit, "FILE_TOO_LARGE");
  const raw = await readFile(path);
  check(raw.length <= limit, "FILE_TOO_LARGE");
  return raw;
}

// Never merge a recovery with a working store or with a previous backup.
export async function newDirectory(path: string, forbidden: string) {
  const rel = relative(forbidden, path);
  check(isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep), "NESTED_DESTINATION");
  await directory(dirname(path));
  await mkdir(path, { mode: 0o700 });
  await directory(path);
}

async function inventory(root: string, optional: boolean) {
  try {
    await directory(root);
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const ids: string[] = [];
  for (const shard of (await readdir(root)).sort()) {
    check(/^[0-9a-f]{2}$/.test(shard), "INVALID_SHARD");
    const dir = join(root, shard);
    await directory(dir);
    const files = new Set(await readdir(dir));
    for (const name of [...files].sort()) {
      const id = name.slice(0, -4);
      if (!name.endsWith(".bin")) continue;
      check(
        hashPattern.test(id) && id.startsWith(shard) && files.has(id + ".json"),
        "INVALID_OBJECT_PAIR"
      );
      files.delete(name);
      files.delete(id + ".json");
      ids.push(id);
    }
    check(files.size === 0, "INCOMPLETE_OBJECT_TREE");
  }
  return ids;
}

export async function bodyDigest(
  path: string,
  metadata: { compression: string; originalBytes: number; storedBytes: number; sha256: string }
) {
  check(
    Number.isSafeInteger(metadata.originalBytes) &&
      metadata.originalBytes >= 0 &&
      (metadata.compression === "gzip" || metadata.compression === "none") &&
      (await fileSize(path)) === metadata.storedBytes,
    "INVALID_OBJECT_LENGTH"
  );
  const stored = createHash("sha256");
  const original = createHash("sha256");
  let length = 0;
  const source = createReadStream(path, { flags: "r" });
  source.on("data", (chunk) => stored.update(chunk));
  const sink = new Writable({
    write(chunk, _encoding, done) {
      length += chunk.length;
      if (length > metadata.originalBytes) return done(new Error("INVALID_EXPANSION"));
      original.update(chunk);
      done();
    }
  });
  if (metadata.compression === "gzip") await pipeline(source, createGunzip(), sink);
  else await pipeline(source, sink);
  check(
    length === metadata.originalBytes && original.digest("hex") === metadata.sha256,
    "OBJECT_CHECKSUM_MISMATCH"
  );
  return stored.digest("hex");
}

async function inspect(snapshot: Buffer, root: string, optional = false) {
  const needed = snapshotReferences(snapshot);
  const ids = await inventory(root, optional);
  const digest = createHash("sha256");
  let storedBytes = 0;
  let originalBytes = 0;
  for (const id of ids) {
    const base = join(root, id.slice(0, 2), id);
    const bytes = await boundedRead(base + ".json", 64 * 1024);
    const meta = JSON.parse(bytes.toString("utf8"));
    check(typeof meta.key === "string" && sha(meta.key) === id, "INVALID_OBJECT_KEY");
    const expected = needed.get(meta.key);
    if (expected) {
      for (const [field, value] of Object.entries(expected))
        check(meta[field] === value, "OBJECT_REFERENCE_MISMATCH");
      needed.delete(meta.key);
    }
    const body = await bodyDigest(base + ".bin", meta);
    digest.update(id).update(sha(bytes)).update(body);
    storedBytes += meta.storedBytes;
    originalBytes += meta.originalBytes;
  }
  check(!needed.size, "MISSING_REFERENCED_OBJECT");
  const manifest = {
    format: "testhistory-file-backup-v1",
    snapshotSha256: sha(snapshot),
    snapshotBytes: snapshot.length,
    objectsSha256: digest.digest("hex"),
    objects: ids.length,
    storedBytes,
    originalBytes
  };
  return { manifest, ids };
}

async function copyTree(ids: string[], from: string, to: string) {
  await mkdir(to, { mode: 0o700 });
  let previous = "";
  for (const id of ids) {
    const shard = id.slice(0, 2);
    if (shard !== previous) {
      await directory(join(from, shard));
      await mkdir(join(to, shard), { mode: 0o700 });
      previous = shard;
    }
    for (const extension of [".json", ".bin"]) {
      const source = join(from, shard, id + extension);
      const target = join(to, shard, id + extension);
      await fileSize(source);
      await copyFile(source, target, constants.COPYFILE_EXCL);
      if (process.platform !== "win32") await chmod(target, 0o600);
    }
  }
}

async function verifiedBackup(path: string) {
  await directory(path);
  const manifest = JSON.parse(
    (await boundedRead(join(path, "manifest.json"), 4096)).toString("utf8")
  );
  const snapshot = await boundedRead(join(path, "snapshot.json"), MAX_SNAPSHOT_BYTES);
  const tree = join(path, "objects");
  const actual = await inspect(snapshot, tree);
  check(isDeepStrictEqual(manifest, actual.manifest), "BACKUP_CHECKSUM_MISMATCH");
  return { ...actual, snapshot, tree };
}

export async function verifyFileBackup(input: string) {
  return (await verifiedBackup(resolve(input))).manifest;
}

// Offline only. Check both ends of the copy, including all referenced chunks,
// before publishing the manifest. A partial directory is never a usable backup.
export async function createFileBackup(input: string, output: string) {
  const source = resolve(input);
  const root = source + ".objects";
  const dest = resolve(output);
  await directory(dirname(source));
  const snapshot = await boundedRead(source, MAX_SNAPSHOT_BYTES);
  const { manifest, ids } = await inspect(snapshot, root, true);
  await newDirectory(dest, root);
  const tree = join(dest, "objects");
  await copyTree(ids, root, tree);
  const saved = join(dest, "snapshot.json");
  await writeFile(saved, snapshot, privateFile);
  const copied = await inspect(await boundedRead(saved, MAX_SNAPSHOT_BYTES), tree);
  check(isDeepStrictEqual(copied.manifest, manifest), "COPY_MISMATCH");
  check(
    isDeepStrictEqual(ids, await inventory(root, true)) &&
      sha(await boundedRead(source, MAX_SNAPSHOT_BYTES)) === manifest.snapshotSha256,
    "SOURCE_CHANGED"
  );
  await writeFile(join(dest, "manifest.json"), JSON.stringify(manifest) + "\n", privateFile);
  return manifest;
}

export async function restoreFileBackup(input: string, output: string) {
  const source = resolve(input);
  const dest = resolve(output);
  const { snapshot, manifest, ids, tree } = await verifiedBackup(source);
  await newDirectory(dest, source);
  const target = join(dest, "store.json.objects");
  await copyTree(ids, tree, target);
  const recovered = await inspect(snapshot, target);
  check(isDeepStrictEqual(recovered.manifest, manifest), "RESTORE_MISMATCH");
  const file = join(dest, "store.json");
  await writeFile(file, snapshot, privateFile);
  check(
    sha(await boundedRead(file, MAX_SNAPSHOT_BYTES)) === manifest.snapshotSha256,
    "RESTORE_MISMATCH"
  );
  return manifest;
}
