import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { CliError, identifier, requireTrue, sha256 } from "./testhistory-cli-input.mjs";

function saveCheckpoint(path, value, initial) {
  const temp = initial ? path : path + "." + randomUUID() + ".partial";
  const fd = openSync(
    temp,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0),
    0o600
  );
  try {
    try {
      writeFileSync(fd, JSON.stringify(value) + "\n");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (!initial) renameSync(temp, path);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      /* Refuse to reuse a partial checkpoint. */
    }
    throw error;
  }
}

function readCheckpoint(path) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  requireTrue(stat.isFile() && stat.size <= 4096 && stat.nlink === 1, "UNSAFE_RESUME_FILE");
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const current = fstatSync(fd);
    requireTrue(
      current.isFile() &&
        current.ino === stat.ino &&
        current.dev === stat.dev &&
        current.size === stat.size,
      "UNSAFE_RESUME_FILE"
    );
    return JSON.parse(readFileSync(fd, "utf8"));
  } catch {
    throw new CliError("INVALID_RESUME_FILE");
  } finally {
    closeSync(fd);
  }
}

// The key is durable before the first POST. A missing acknowledgement can therefore be replayed
// without writing a token, report data, server URL or a list of local paths to disk.
export function uploadCheckpoint(options, client, projectId, metadata, files) {
  const root = realpathSync(resolve(options.resultsDir));
  const scope = sha256(JSON.stringify([client.base, projectId, metadata, basename(root)]));
  const path = resolve(
    options.resumeFile ?? join(dirname(root), ".testhistory-" + scope.slice(0, 20) + ".resume.json")
  );
  requireTrue(
    realpathSync(dirname(path)) === dirname(path) &&
      (!options.output || path !== resolve(options.output)),
    "UNSAFE_RESUME_FILE"
  );
  const fingerprint = sha256(
    JSON.stringify([
      scope,
      options.plannedResults,
      options.allowIncomplete === true,
      files.map((file) => [file.path, file.size, file.sha256])
    ])
  );
  let state = readCheckpoint(path);
  if (options.previousResumeId !== undefined)
    requireTrue(
      typeof state?.key === "string" && sha256(state.key) === options.previousResumeId,
      "RESUME_IDENTITY_MISMATCH"
    );
  if (state === undefined) {
    state = { version: 1, key: randomUUID(), fingerprint };
    saveCheckpoint(path, state, true);
  }
  requireTrue(
    state?.version === 1 &&
      /^[a-f0-9-]{36}$/.test(state.key) &&
      (state.launchId === undefined || identifier(state.launchId)) &&
      (state.sessionId === undefined || identifier(state.sessionId)) &&
      (state.chunkBytes === undefined ||
        (Number.isSafeInteger(state.chunkBytes) && state.chunkBytes > 0)) &&
      Object.keys(state).every((key) =>
        ["version", "key", "fingerprint", "chunkBytes", "launchId", "sessionId"].includes(key)
      ),
    "INVALID_RESUME_FILE"
  );
  requireTrue(state.fingerprint === fingerprint, "RESUME_INPUT_MISMATCH");
  return {
    id: sha256(state.key),
    headers: { "idempotency-key": state.key },
    state,
    save(field, value) {
      if (state[field] !== undefined) {
        requireTrue(state[field] === value, "RESUME_IDENTITY_MISMATCH");
        return;
      }
      state[field] = value;
      saveCheckpoint(path, state, false);
    }
  };
}
