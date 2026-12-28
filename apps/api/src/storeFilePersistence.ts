import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { dirname, resolve } from "node:path";
import { createAppStore, type AppStore } from "./store.js";
import { fileStoreObjects } from "./artifactObjectStore.js";
import { createMemoryDashboardPreferences } from "./inMemoryRepositories.js";
import { createMemoryInventory } from "./memoryInventory.js";
import { createMemoryLaunchRepositories } from "./memoryLaunchRepositories.js";
import { createMemoryRailMigration } from "./memoryRailMigration.js";
import { seedDefaultUsers } from "./storeUsers.js";

export const SNAPSHOT_VERSION = 1;
const MAP_MARKER = "__testhistoryMap";
export const MAX_SNAPSHOT_BYTES = 256 * 1024 * 1024;

type StoreSnapshot = {
  version: typeof SNAPSHOT_VERSION;
  savedAt: string;
  maps: Record<string, unknown>;
  arrays: Record<string, unknown[]>;
};

export type FileBackedAppStoreOptions = {
  autosaveMs?: number;
  remoteObjects?: AppStore["artifactObjects"] | undefined;
};

export function createFileBackedAppStore(
  filePath: string,
  options: FileBackedAppStoreOptions = {}
): AppStore {
  const store = createAppStore();
  const resolvedPath = resolve(filePath);

  loadSnapshot(store, resolvedPath);
  seedDefaultUsers(store);

  let savedDigest: string | undefined;
  let writeFailed = false;
  let lastWriteFailureAt: string | undefined;
  const flush = () => {
    try {
      const data = serializeStoreData(store);
      const digest = createHash("sha256").update(data).digest("hex");
      if (digest !== savedDigest || writeFailed) {
        persistSnapshot(resolvedPath, snapshotPayload(data));
        savedDigest = digest;
      }
      writeFailed = false;
    } catch (error) {
      writeFailed = true;
      lastWriteFailureAt = new Date().toISOString();
      throw error;
    }
  };
  flush();

  const autosaveMs = options.autosaveMs ?? 1000;
  const timer = setInterval(() => {
    const alreadyFailed = writeFailed;
    try {
      flush();
    } catch {
      // Report degraded readiness until a full snapshot succeeds. Explicit
      // commits still throw so their callers can roll back the mutation.
      if (!alreadyFailed)
        console.error("TestHistory autosave failed. Retrying on the next interval.");
    }
  }, autosaveMs);
  timer.unref?.();

  store.repositories.dashboardPreferences = createMemoryDashboardPreferences(
    store.dashboardPreferences,
    flush
  );

  // server.ts drains Fastify on SIGINT/SIGTERM before closing persistence.
  // A second signal handler here could throw before that shutdown even starts.
  process.once("beforeExit", flush);

  let closed = false;
  const closePersistence = () => {
    if (closed) {
      return;
    }
    clearInterval(timer);
    process.removeListener("beforeExit", flush);
    flush();
    closed = true;
  };

  const baseHealth = store.health;
  store.artifactObjects = fileStoreObjects(`${resolvedPath}.objects`, options.remoteObjects);
  store.repositories.uploadJobs = createMemoryLaunchRepositories(store, flush).uploadJobs;
  store.repositories.testInventory = createMemoryInventory(store);
  store.repositories.railMigration = createMemoryRailMigration(store, flush);
  return {
    ...store,
    flushPersistence: flush,
    persistenceFile: resolvedPath,
    lastWriteFailureAt: () => lastWriteFailureAt,
    closePersistence,
    driver: "file",
    health: async () => ({
      ...(await baseHealth()),
      driver: "file",
      writable: !writeFailed,
      migrationVersion: `file-snapshot-v${SNAPSHOT_VERSION}`,
      persistenceFile: resolvedPath
    })
  };
}

function loadSnapshot(store: AppStore, filePath: string) {
  if (!existsSync(filePath)) {
    return;
  }

  assertSafeSnapshotFile(filePath);
  const size = statSync(filePath).size;
  if (size > MAX_SNAPSHOT_BYTES) {
    throw new Error(
      `TestHistory store snapshot exceeds the ${MAX_SNAPSHOT_BYTES} byte safety limit: ${filePath}`
    );
  }

  let snapshot: StoreSnapshot;
  try {
    snapshot = JSON.parse(readFileSync(filePath, "utf8"), reviveMaps) as StoreSnapshot;
  } catch {
    throw new Error(`TestHistory store snapshot is not valid JSON: ${filePath}`);
  }
  if (snapshot.version !== SNAPSHOT_VERSION) {
    throw new Error(
      `Unsupported TestHistory store snapshot version ${String(snapshot.version)}: ${filePath}`
    );
  }
  for (const [key, value] of Object.entries(snapshot.maps ?? {})) {
    const target = (store as unknown as Record<string, unknown>)[key];
    if (!(target instanceof Map) || !(value instanceof Map)) {
      continue;
    }

    target.clear();
    for (const [entryKey, entryValue] of value.entries()) {
      target.set(entryKey, entryValue);
    }
  }

  for (const [key, value] of Object.entries(snapshot.arrays ?? {})) {
    const target = (store as unknown as Record<string, unknown>)[key];
    if (!Array.isArray(target)) {
      continue;
    }
    target.length = 0;
    for (const event of value) target.push(event);
  }
}

function serializeStoreData(store: AppStore): string {
  const maps: Record<string, unknown> = {};
  const arrays: Record<string, unknown[]> = {};

  for (const [key, value] of Object.entries(store as unknown as Record<string, unknown>)) {
    if (value instanceof Map) {
      maps[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      arrays[key] = value;
    }
  }

  return JSON.stringify({ maps, arrays }, replaceMaps);
}

function snapshotPayload(dataSnapshot: string): string {
  // Both fragments are serialized objects. Keep the v1 envelope flat without
  // rebuilding the entire graph, reviving maps and serializing everything again.
  const header = JSON.stringify({ version: SNAPSHOT_VERSION, savedAt: new Date().toISOString() });
  return header.slice(0, -1) + "," + dataSnapshot.slice(1);
}

function persistSnapshot(filePath: string, payload: string) {
  // Never replace a readable snapshot with one the next startup will reject.
  if (Buffer.byteLength(payload) > MAX_SNAPSHOT_BYTES) {
    throw new Error(
      `TestHistory store snapshot exceeds the ${MAX_SNAPSHOT_BYTES} byte safety limit: ${filePath}`
    );
  }
  if (existsSync(filePath)) {
    assertSafeSnapshotFile(filePath);
  }
  mkdirSync(dirname(filePath), { mode: 0o700, recursive: true });
  const tempPath = `${filePath}.${randomUUID()}.tmp`;
  const fd = openSync(tempPath, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, payload, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tempPath, filePath);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function assertSafeSnapshotFile(filePath: string) {
  if (lstatSync(filePath).isSymbolicLink()) {
    throw new Error(`Refusing to use a symbolic link as the TestHistory store: ${filePath}`);
  }
}

function replaceMaps(_key: string, value: unknown) {
  if (value instanceof Map) {
    return {
      [MAP_MARKER]: true,
      entries: Array.from(value.entries())
    };
  }
  // A raw result can contain arbitrary JSON, including our v1 marker. Encode the
  // properties as tuples so nested user objects round-trip without reviving as Maps.
  if (value && typeof value === "object" && Object.hasOwn(value, MAP_MARKER)) {
    return { [MAP_MARKER]: "literal", entries: Object.entries(value) };
  }
  return value;
}

export function reviveMaps(_key: string, value: unknown) {
  if (!value || typeof value !== "object" || !Object.hasOwn(value, MAP_MARKER)) return value;
  const { [MAP_MARKER]: marker, entries } = value as { [MAP_MARKER]: unknown; entries?: unknown };
  if (!Array.isArray(entries) || !entries.every((item) => Array.isArray(item) && item.length === 2))
    return value;
  if (marker === "literal") return Object.fromEntries(entries);
  if (marker === true) return new Map(entries);
  return value;
}
