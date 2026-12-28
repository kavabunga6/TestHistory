import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { stat, statfs, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import {
  chooseArtifactCompressionStrategy,
  describeStoredArtifact,
  detectArtifactContentType,
  type ArtifactPolicy
} from "@testhistory/artifacts";
import { withScratch } from "../privateScratch.js";
import type { AppStore, UploadSession, UploadSessionFile } from "../store.js";
import { planSessionAssembly, readUploadChunk } from "./uploadChunked.js";
import type { UploadSource } from "./uploadTypes.js";

import { compatibilityKindFromPath } from "./uploadMetadata.js";
const mib = 1024 ** 2;

// Only compatibility files need parsing. Bound other in-memory files even for a
// large collection of small attachments. Retain the original order in the draft.
export async function withSessionSources<T>(
  store: AppStore,
  session: UploadSession,
  projectId: string,
  policy: ArtifactPolicy,
  plan: ReturnType<typeof planSessionAssembly>,
  commit: (files: UploadSource[]) => Promise<T>
) {
  const files = [...session.files.values()];
  const streamed = new Set<UploadSessionFile>();
  let buffered = 0;
  if (store.artifactObjects.putObjectStream) {
    for (const file of files) {
      if (compatibilityKindFromPath(file.path) !== "unsupported") continue;
      if (file.receivedBytes >= mib || buffered + file.receivedBytes > 16 * mib) streamed.add(file);
      else buffered += file.receivedBytes;
    }
  }
  if (!streamed.size) return commit(await plan.assemble(store.artifactObjects, session.id));
  const root = process.env.TESTHISTORY_UPLOAD_SPOOL_DIR?.trim() || tmpdir();
  const space = await statfs(root);
  // One raw copy plus a possible compression candidate and room for the final object.
  if (space.bavail * space.bsize < plan.bytes * 3 + mib)
    throw new Error("Insufficient upload scratch space");
  return withScratch(root, "spool", async (directory) => {
    const inline = files.filter((file) => !streamed.has(file));
    const small = inline.length
      ? await planSessionAssembly(inline, policy).assemble(store.artifactObjects, session.id)
      : [];
    const sources: UploadSource[] = [];
    let next = 0;
    for (const file of files) {
      if (streamed.has(file)) {
        const path = join(directory, String(sources.length));
        sources.push(await stageAttachment(store, session, projectId, policy, file, path));
      } else sources.push(small[next++]!);
    }
    return await commit(sources);
  });
}

async function stageAttachment(
  store: AppStore,
  session: UploadSession,
  projectId: string,
  policy: ArtifactPolicy,
  file: UploadSessionFile,
  path: string
) {
  const digest = createHash("sha256");
  const originalBytes = file.receivedBytes;
  async function* verifiedParts() {
    let size = 0;
    for (let i = 0; i < file.totalChunks; i++) {
      const bytes = await readUploadChunk(
        file.chunks.get(i)!,
        store.artifactObjects,
        undefined,
        session.id
      );
      digest.update(bytes);
      size += bytes.length;
      yield bytes;
    }
    if (size !== originalBytes) throw new Error("Invalid attachment size");
  }
  const output = (name: string) => createWriteStream(name, { flags: "wx", mode: 0o600 });
  await pipeline(verifiedParts(), output(path));
  let storedPath = path;
  let storedBytes = originalBytes;
  const contentType = detectArtifactContentType(file.path);
  const strategy = chooseArtifactCompressionStrategy({
    originalBytes,
    policy,
    resultStatus: "other",
    ...(contentType ? { contentType } : {})
  });
  if (strategy.shouldAttemptCompression) {
    const candidate = path + ".gz";
    await pipeline(createReadStream(path), createGzip(), output(candidate));
    const size = (await stat(candidate)).size;
    if (size < originalBytes) {
      storedPath = candidate;
      storedBytes = size;
      await unlink(path);
    } else await unlink(candidate);
  }
  const descriptor = describeStoredArtifact({
    launchId: session.launchId,
    projectId,
    path: file.path,
    originalBytes,
    storedBytes,
    compression: storedPath === path ? "none" : "gzip",
    sha256: digest.digest("hex"),
    policy
  });
  return {
    path: file.path,
    staged: { ...descriptor, openBody: () => createReadStream(storedPath) }
  };
}
