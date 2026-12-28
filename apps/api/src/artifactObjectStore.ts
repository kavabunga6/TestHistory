import { defaultArtifactPolicy, mapWithConcurrency } from "@testhistory/artifacts";
import type {
  ArtifactObject,
  ArtifactObjectMetadata,
  ArtifactObjectStorePort,
  ArtifactStorageKey
} from "@testhistory/artifacts";
import type { Readable } from "node:stream";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, readFile, rename, rm, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

type StoredObject = ArtifactObject & { updatedAt: string };

// A provider may finish a timed-out PUT after DELETE first reports it missing.
// Store an absolute deadline so restarting the process cannot extend the wait.
export const interruptedWriteWindowMs = 15 * 60_000;

export function createMemoryArtifactObjectStore(): ArtifactObjectStorePort {
  const objects = new Map<ArtifactStorageKey, StoredObject>();
  return {
    async putObject(object) {
      const updatedAt = new Date().toISOString();
      objects.set(object.key, { ...object, body: Buffer.from(object.body), updatedAt });
      return {
        key: object.key,
        etag: object.sha256,
        storedBytes: object.storedBytes,
        writtenAt: updatedAt
      };
    },
    async getObject(key) {
      const object = objects.get(key);
      return object === undefined ? undefined : { ...object, body: Buffer.from(object.body) };
    },
    async headObject(key) {
      const object = objects.get(key);
      return object === undefined ? undefined : toMetadata(object);
    },
    async deleteObjects(keys) {
      const deleted: ArtifactStorageKey[] = [];
      const missing: ArtifactStorageKey[] = [];
      for (const key of keys) {
        (objects.delete(key) ? deleted : missing).push(key);
      }
      return { deleted, missing };
    }
  };
}

// Older file+S3 installations wrote manual and TestRail inventory through local
// repositories even when other objects went to S3. New writes have one destination.
// Only an explicit miss for one of those legacy keys may fall back to local bytes.
export function fileStoreObjects(
  rootPath: string,
  remote?: ArtifactObjectStorePort
): ArtifactObjectStorePort {
  const local = createFileArtifactObjectStore(rootPath);
  if (!remote) return local;
  const legacy = (key: string) =>
    /^(?:manual-results|testrail-archive|testrail-results)\/[a-f0-9]{64}$/.test(key);
  return {
    ...remote,
    async getObject(key, destination) {
      return (
        (await remote.getObject(key, destination)) ??
        (legacy(key) ? local.getObject(key, destination) : undefined)
      );
    },
    async headObject(key) {
      return (await remote.headObject(key)) ?? (legacy(key) ? local.headObject(key) : undefined);
    },
    async openObjectStream(key, range) {
      if (!remote.openObjectStream) throw new Error("OBJECT_STREAM_REQUIRED");
      return (
        (await remote.openObjectStream(key, range)) ??
        (legacy(key) ? local.openObjectStream!(key, range) : undefined)
      );
    }
  };
}

export function createFileArtifactObjectStore(rootPath: string): ArtifactObjectStorePort {
  const root = resolve(rootPath);

  async function put({
    body,
    ...object
  }: Omit<ArtifactObject, "body"> & { body: Buffer | Readable }) {
    const pendingError = () => undefined;
    if (!Buffer.isBuffer(body)) body.once("error", pendingError);
    try {
      const paths = await objectPaths(root, object.key);
      const writtenAt = new Date().toISOString();
      await mkdir(dirname(paths.body), { recursive: true, mode: 0o700 });
      await atomicWrite(paths.body, body, object.storedBytes);
      await atomicWrite(
        paths.metadata,
        Buffer.from(JSON.stringify({ ...object, updatedAt: writtenAt }), "utf8")
      );
      return { key: object.key, etag: object.sha256, storedBytes: object.storedBytes, writtenAt };
    } finally {
      if (!Buffer.isBuffer(body)) {
        body.destroy();
        body.off("error", pendingError);
      }
    }
  }

  return {
    putObject: put,
    putObjectStream: put,
    async getObject(key, destination) {
      const paths = await objectPaths(root, key);
      const metadata = await readMetadata(paths.metadata, key);
      if (metadata === undefined || !(await isRegularFile(paths.body))) {
        return undefined;
      }
      const body = destination
        ? await readFileInto(paths.body, destination)
        : await readFile(paths.body);
      if (body.byteLength !== metadata.storedBytes) {
        throw new Error("Artifact object size does not match its metadata");
      }
      return { ...metadata, key, body };
    },
    async openObjectStream(key, range) {
      const paths = await objectPaths(root, key);
      const metadata = await readMetadata(paths.metadata, key);
      if (!metadata || !(await isRegularFile(paths.body, metadata.storedBytes))) return;
      const file = await open(paths.body, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const info = await file.stat();
        if (!info.isFile() || info.size !== metadata.storedBytes) {
          await file.close();
          return;
        }
        return { ...metadata, body: file.createReadStream({ autoClose: true, ...range }) };
      } catch (error) {
        await file.close();
        throw error;
      }
    },
    async headObject(key) {
      const paths = await objectPaths(root, key);
      const metadata = await readMetadata(paths.metadata, key);
      if (!metadata || !(await isRegularFile(paths.body, metadata.storedBytes))) return undefined;
      return metadata;
    },
    async deleteObjects(keys) {
      const seen = new Set<ArtifactStorageKey>();
      const results = await mapWithConcurrency(
        keys,
        defaultArtifactPolicy().maxUploadConcurrency,
        async (key) => {
          if (seen.has(key)) return false;
          seen.add(key);
          const paths = await objectPaths(root, key);
          const exists = (await isRegularFile(paths.body)) || (await isRegularFile(paths.metadata));
          if (!exists) return false;
          await unlinkIfPresent(paths.body);
          await unlinkIfPresent(paths.metadata);
          return true;
        }
      );
      return {
        deleted: keys.filter((_, index) => results[index]),
        missing: keys.filter((_, index) => !results[index])
      };
    }
  };
}

export async function unlinkIfPresent(path: string) {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

// Read directly into one slice of an assembled file. A short read or a file
// replaced with a longer one must never appear to be a complete chunk.
export async function readFileInto(path: string, destination: Buffer): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== destination.length) {
      throw new Error("Upload chunk size does not match its metadata");
    }
    let offset = 0;
    while (offset < destination.length) {
      const { bytesRead } = await file.read(
        destination,
        offset,
        destination.length - offset,
        offset
      );
      if (!bytesRead) throw new Error("Upload chunk ended early");
      offset += bytesRead;
    }
    if ((await file.stat()).size !== destination.length) {
      throw new Error("Upload chunk changed during read");
    }
    return destination;
  } finally {
    await file.close();
  }
}

function toMetadata(object: StoredObject | (ArtifactObject & { updatedAt: string })) {
  const { body: _body, ...metadata } = object;
  void _body;
  return metadata satisfies ArtifactObjectMetadata;
}

async function objectPaths(root: string, key: ArtifactStorageKey) {
  if (typeof key !== "string" || key.length === 0 || key.length > 2048 || key.includes("\0")) {
    throw new Error("Artifact storage key is invalid");
  }
  await ensureSafeRoot(root);
  const digest = createHash("sha256").update(key).digest("hex");
  const directory = join(root, digest.slice(0, 2));
  return {
    body: join(directory, `${digest}.bin`),
    metadata: join(directory, `${digest}.json`)
  };
}

async function ensureSafeRoot(root: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const info = await lstat(root);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error("Artifact object root must be a real directory");
  }
}

async function atomicWrite(path: string, body: Buffer | Readable, expectedBytes?: number) {
  const temporaryPath = path + "." + randomUUID() + ".tmp";
  const handle = await open(temporaryPath, "wx", 0o600);
  let renamed = false;
  try {
    try {
      await handle.writeFile(body);
      if (
        expectedBytes !== undefined &&
        (Buffer.isBuffer(body) ? body.length : (await handle.stat()).size) !== expectedBytes
      )
        throw new Error("Artifact body length mismatch");
    } finally {
      await handle.close();
    }
    await rename(temporaryPath, path);
    renamed = true;
    if (process.platform !== "win32") {
      await chmod(path, 0o600);
    }
  } finally {
    if (!renamed) {
      await rm(temporaryPath, { force: true });
    }
  }
}

async function isRegularFile(path: string, expectedBytes?: number) {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink()) {
      throw new Error("Artifact object path must not be a symbolic link");
    }
    return info.isFile() && (expectedBytes === undefined || info.size === expectedBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function readMetadata(
  path: string,
  expectedKey: ArtifactStorageKey
): Promise<(ArtifactObjectMetadata & { key: ArtifactStorageKey }) | undefined> {
  if (!(await isRegularFile(path))) {
    return undefined;
  }
  const value = JSON.parse(await readFile(path, "utf8")) as ArtifactObjectMetadata & {
    key: ArtifactStorageKey;
  };
  if (value.key !== expectedKey) {
    throw new Error("Artifact object metadata key mismatch");
  }
  return value;
}
