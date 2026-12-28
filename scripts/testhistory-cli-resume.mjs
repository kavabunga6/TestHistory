import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import {
  CliError,
  MAX_BATCH,
  metadataInput,
  equal,
  identifier,
  requireTrue,
  sha256
} from "./testhistory-cli-input.mjs";

const compressBody = promisify(gzip);
export async function encodeUpload(body, mode, limit = Infinity) {
  if (mode === "none" || mode === undefined || (mode === "auto" && body.length < 1024))
    return { body };
  const compressed = await compressBody(body, { level: 1 });
  if (compressed.length > limit || (mode === "auto" && compressed.length >= body.length))
    return { body };
  return { body: compressed, encoding: "gzip" };
}

export async function planTransfer(client, catalog, checkpoint, { compression, projectId }) {
  const query = new URLSearchParams({
    resumableProjectId: projectId,
    verifyAttachments: String(catalog.referenced.size > 0)
  });
  const policy = await client.request("GET", "/api/v1/artifacts/upload-policy?" + query);
  requireTrue(
    policy.binaryChunks === true && policy.resumableUploads === true,
    "RESUME_UNSUPPORTED"
  );
  requireTrue(compression !== "gzip" || policy.gzipUploads === true, "COMPRESSION_UNSUPPORTED");
  const chunkBytes = checkpoint.state.chunkBytes ?? Math.min(MAX_BATCH, policy.chunkBytes);
  requireTrue(
    Number.isSafeInteger(chunkBytes) &&
      chunkBytes > 0 &&
      chunkBytes <= policy.chunkBytes &&
      chunkBytes <= MAX_BATCH,
    "INVALID_CHUNK_SIZE"
  );
  const files = catalog.transferFiles.map((file) => ({
    path: file.path,
    totalBytes: file.size,
    totalChunks: Math.max(1, Math.ceil(file.size / chunkBytes))
  }));
  const metadata = files.filter((file) => metadataInput(file.path));
  requireTrue(
    metadata.every((file) => file.totalBytes <= (policy.maxMetadataFileBytes ?? MAX_BATCH)) &&
      metadata.reduce((sum, file) => sum + file.totalBytes, 0) <=
        (policy.maxMetadataBytes ?? Infinity),
    "SERVER_UPLOAD_LIMIT"
  );
  const totalChunks = files.reduce((sum, file) => sum + file.totalChunks, 0);
  requireTrue(
    files.every((file) => file.totalBytes <= policy.maxArtifactBytes) &&
      files.reduce((sum, file) => sum + file.totalBytes, 0) <= policy.maxUploadSessionBytes &&
      totalChunks <= policy.maxUploadChunks,
    "SERVER_UPLOAD_LIMIT"
  );
  checkpoint.save("chunkBytes", chunkBytes);
  return {
    files,
    chunkBytes,
    totalChunks,
    compression: policy.gzipUploads ? (compression ?? "auto") : "none"
  };
}

function* localParts(file, chunkBytes) {
  if (file.readParts) yield* file.readParts(chunkBytes);
  else
    for (let offset = 0; offset < file.size || offset === 0; offset += chunkBytes)
      yield file.bytes.subarray(offset, offset + chunkBytes);
}

async function sendMissing(client, session, plan, catalog, progress) {
  requireTrue(
    Array.isArray(session.parts) && session.parts.length === session.receivedChunks,
    "INVALID_RESUME_RESPONSE"
  );
  const key = (path, index) => JSON.stringify([path, index]);
  const accepted = new Map(session.parts.map((part) => [key(part.path, part.index), part]));
  requireTrue(accepted.size === session.receivedChunks, "INVALID_RESUME_RESPONSE");
  let sent = 0,
    skipped = 0,
    wireBytes = 0;
  for (const file of catalog.transferFiles) {
    const hash = createHash("sha256");
    const compression =
      plan.compression === "auto" &&
      /\.(?:png|webp|gif|jpe?g|mp4|mov|webm|gz|zip|pdf)$/i.test(file.path)
        ? "none"
        : plan.compression;
    let index = 0;
    for (const part of localParts(file, plan.chunkBytes)) {
      hash.update(part);
      const digest = sha256(part);
      const id = key(file.path, index);
      const previous = accepted.get(id);
      if (previous) {
        requireTrue(
          previous.bytes === part.length && previous.sha256 === digest,
          "RESUME_CHECKSUM_MISMATCH"
        );
        accepted.delete(id);
        skipped++;
      } else {
        const { body, encoding } = await encodeUpload(part, compression, plan.chunkBytes);
        const ack = await client.request(
          "PUT",
          "/api/v1/uploads/" +
            encodeURIComponent(session.id) +
            "/chunks/" +
            index +
            "?compact=true",
          body,
          false,
          true,
          {
            "content-type": "application/octet-stream",
            "x-testhistory-path": encodeURIComponent(file.path),
            "x-testhistory-sha256": digest,
            ...(encoding ? { "content-encoding": encoding } : {})
          }
        );
        requireTrue(ack.id === session.id, "RESUME_IDENTITY_MISMATCH");
        sent++;
        wireBytes += body.length;
      }
      index++;
      if ((sent + skipped) % 32 === 0)
        progress({ sentChunks: sent, reusedChunks: skipped, wireBytes });
    }
    requireTrue(hash.digest("hex") === file.sha256, "INPUT_CHANGED");
  }
  requireTrue(!accepted.size && sent + skipped === plan.totalChunks, "INVALID_RESUME_RESPONSE");
  progress({ sentChunks: sent, reusedChunks: skipped, wireBytes });
}

export async function transferReport(
  client,
  launch,
  catalog,
  checkpoint,
  plan,
  progress,
  waitMs = 300000
) {
  let sessionId = checkpoint.state.sessionId;
  if (!sessionId) {
    requireTrue(launch.status === "open", "RESUME_LAUNCH_NOT_OPEN");
    const opened = await client.request(
      "POST",
      "/api/v1/launches/" + encodeURIComponent(launch.id) + "/uploads/chunked",
      { files: plan.files },
      false,
      true,
      checkpoint.headers
    );
    requireTrue(opened.launchId === launch.id && identifier(opened.id), "INVALID_UPLOAD_SESSION");
    sessionId = opened.id;
    checkpoint.save("sessionId", sessionId);
  }
  progress({ sessionId, totalChunks: plan.totalChunks });
  const url = "/api/v1/uploads/" + encodeURIComponent(sessionId);
  const session = await client.request("GET", url + "/session?includeParts=true");
  requireTrue(
    session.id === sessionId &&
      session.launchId === launch.id &&
      Array.isArray(session.files) &&
      equal(
        session.files
          .map(({ path, totalBytes, totalChunks }) => ({ path, totalBytes, totalChunks }))
          .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
        plan.files
      ),
    "RESUME_IDENTITY_MISMATCH"
  );
  let jobId = session.completedJobId;
  if (session.status === "open" && launch.status === "open") {
    await sendMissing(client, session, plan, catalog, progress);
    const result = await client.request("POST", url + "/complete", {});
    requireTrue(
      result.accepted === true &&
        result.session?.id === sessionId &&
        result.job?.launchId === launch.id,
      "INVALID_UPLOAD_JOB"
    );
    jobId = result.job.id;
  } else {
    requireTrue(
      session.status === "completed",
      session.status === "expired" ? "UPLOAD_SESSION_EXPIRED" : "RESUME_SESSION_NOT_OPEN"
    );
    progress({ sentChunks: 0, reusedChunks: plan.totalChunks, wireBytes: 0 });
  }
  requireTrue(identifier(jobId), "INVALID_UPLOAD_JOB");
  progress({ jobId, stage: "processing" });
  const deadline = Date.now() + waitMs;
  let interval = 250;
  while (true) {
    const job = await client.request("GET", "/api/v1/uploads/" + encodeURIComponent(jobId));
    requireTrue(job.id === jobId && job.launchId === launch.id, "INVALID_UPLOAD_JOB");
    if (!["queued", "processing"].includes(job.status)) return job;
    if (Date.now() >= deadline) throw new CliError("UPLOAD_WORKER_TIMEOUT");
    await delay(Math.min(interval, Math.max(0, deadline - Date.now())));
    interval = Math.min(interval * 2, 3000);
  }
}

const transientErrors = new Set([
  "TRANSPORT_FAILED",
  "RESPONSE_READ_FAILED",
  "UPLOAD_WORKER_TIMEOUT",
  "HTTP_408",
  "HTTP_429",
  "HTTP_502",
  "HTTP_503",
  "HTTP_504"
]);

export async function uploadWithRetry(options, attempt, sleep = delay) {
  const retries = options.retries ?? 0;
  requireTrue(Number.isSafeInteger(retries) && retries >= 0 && retries <= 5, "INVALID_LIMIT");
  requireTrue(
    retries === 0 || (!!options.resumeFile && options.transport !== "json"),
    "RETRIES_REQUIRE_CHECKPOINT"
  );
  let previousResumeId;
  for (let n = 0; ; n++) {
    try {
      return await attempt({ ...options, previousResumeId });
    } catch (error) {
      const id = error.receipt?.resumeId;
      if (
        n >= retries ||
        !id ||
        !transientErrors.has(error.code) ||
        error.receipt?.receiptWriteFailed ||
        (previousResumeId !== undefined && id !== previousResumeId)
      )
        throw error;
      previousResumeId = id;
      await sleep(1000 * 2 ** n);
    }
  }
}
