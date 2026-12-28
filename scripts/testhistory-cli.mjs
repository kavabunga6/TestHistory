#!/usr/bin/env node
import { createHash } from "node:crypto";
import { verifyLaunch } from "./testhistory-cli-verify.mjs";
import { uploadCheckpoint } from "./testhistory-cli-checkpoint.mjs";
import {
  encodeUpload,
  planTransfer,
  transferReport,
  uploadWithRetry
} from "./testhistory-cli-resume.mjs";
import {
  closeSync,
  constants,
  fsyncSync,
  fstatSync,
  readFileSync,
  ftruncateSync,
  lstatSync,
  openSync,
  realpathSync,
  writeSync
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CliError,
  MAX_BATCH,
  MAX_FILES,
  STATUSES,
  identifier,
  loadCatalog,
  requireTrue,
  text
} from "./testhistory-cli-input.mjs";
export { CliError, loadCatalog, safeRelativePath, validatePng } from "./testhistory-cli-input.mjs";
function endpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new CliError("INVALID_ENDPOINT");
  }
  requireTrue(
    ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      /^\/*$/.test(url.pathname),
    "INVALID_ENDPOINT"
  );
  return url.origin;
}

function jsonResponseLimit(method, path) {
  // Result details include raw and normalized data. Chunk sessions can echo
  // 10,000 paths twice (file metadata and accepted parts) on a resumed upload.
  const details = method === "GET" && /^\/api\/v1\/launches\/[^/]+\/results\/[^/]+$/.test(path);
  const session =
    (method === "GET" &&
      /^\/api\/v1\/uploads\/[^/]+\/session(?:\?includeParts=true)?$/.test(path)) ||
    (method === "POST" &&
      /^\/api\/v1\/(?:launches\/[^/]+\/uploads\/chunked|uploads\/[^/]+\/complete)$/.test(path));
  return details || session ? 4 * MAX_BATCH : MAX_BATCH;
}

export function createClient(env, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const base = endpoint(env.TESTHISTORY_BASE_URL);
  requireTrue(env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "TLS_VERIFICATION_REQUIRED");
  const token = env.TESTHISTORY_TOKEN;
  const request = async (
    method,
    path,
    payload,
    binary = false,
    authenticated = true,
    extraHeaders = {}
  ) => {
    requireTrue(path.startsWith("/api/v1/") || path === "/health", "INVALID_API_PATH");
    if (authenticated)
      requireTrue(
        typeof token === "string" &&
          token.trim() === token &&
          token.length > 0 &&
          token.length <= 4096 &&
          !/[\x00-\x20\x7f]/.test(token),
        "TOKEN_REQUIRED"
      );
    const streaming = typeof binary === "number";
    const controller = new AbortController();
    const idle = setTimeout(() => controller.abort(), timeoutMs);
    idle.unref();
    const deadline = streaming ? setTimeout(() => controller.abort(), 3600000) : undefined;
    deadline?.unref();
    try {
      let response;
      try {
        response = await fetchImpl(base + path, {
          method,
          redirect: "error",
          signal: controller.signal,
          headers: {
            ...(authenticated ? { authorization: `Bearer ${token}` } : {}),
            ...(payload !== undefined ? { "content-type": "application/json" } : {}),
            ...extraHeaders
          },
          ...(payload !== undefined
            ? { body: Buffer.isBuffer(payload) ? payload : JSON.stringify(payload) }
            : {})
        });
      } catch {
        throw new CliError("TRANSPORT_FAILED");
      }
      const digest = typeof binary === "number" ? createHash("sha256") : undefined;
      const maxLength = digest ? binary : jsonResponseLimit(method, path);
      const declared = Number(response.headers.get("content-length"));
      const failed = response.status < 200 || response.status >= 300 || response.status === 207;
      if (failed || (Number.isFinite(declared) && declared > maxLength)) {
        // Do not leave an unread body holding a connection until the fetch timeout.
        await response.body?.cancel().catch(() => undefined);
        throw new CliError(failed ? "HTTP_" + response.status : "RESPONSE_TOO_LARGE");
      }
      const chunks = [];
      let length = 0;
      try {
        for await (const chunk of response.body ?? []) {
          length += chunk.length;
          requireTrue(
            length <= maxLength,
            digest ? "REMOTE_ATTACHMENT_BYTES_MISMATCH" : "RESPONSE_TOO_LARGE"
          );
          if (digest) {
            if (chunk.length) idle.refresh();
            digest.update(chunk);
          } else chunks.push(chunk);
        }
      } catch (error) {
        throw error instanceof CliError ? error : new CliError("RESPONSE_READ_FAILED");
      }
      if (digest) return { length, sha256: digest.digest("hex") };
      const bytes = Buffer.concat(chunks, length);
      if (binary) return bytes;
      try {
        return JSON.parse(bytes.toString("utf8"));
      } catch {
        throw new CliError("INVALID_API_JSON");
      }
    } finally {
      clearTimeout(idle);
      clearTimeout(deadline);
    }
  };
  return { base, request };
}
function receiptWriter(path, resumeId) {
  if (!path) return { save() {}, close() {} };
  const resolved = resolve(path),
    parent = realpathSync(dirname(resolved));
  requireTrue(
    parent === dirname(resolved) && !lstatSync(parent).isSymbolicLink(),
    "UNSAFE_RECEIPT_PATH"
  );
  const nofollow = constants.O_NOFOLLOW ?? 0;
  let fd;
  try {
    fd = openSync(
      resolved,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | nofollow,
      0o600
    );
  } catch (error) {
    if (!resumeId || error.code !== "EEXIST") throw error;
    const stat = lstatSync(resolved);
    requireTrue(stat.isFile() && stat.nlink === 1 && stat.size <= 16384, "UNSAFE_RECEIPT_PATH");
    fd = openSync(resolved, constants.O_RDWR | nofollow);
    try {
      const current = fstatSync(fd);
      requireTrue(
        current.isFile() &&
          stat.ino === current.ino &&
          stat.dev === current.dev &&
          current.size === stat.size,
        "UNSAFE_RECEIPT_PATH"
      );
      const previous = JSON.parse(readFileSync(fd, "utf8"));
      requireTrue(
        previous.operation === "upload" &&
          previous.resumeId === resumeId &&
          previous.status === "FAILED",
        "RECEIPT_EXISTS"
      );
    } catch (cause) {
      closeSync(fd);
      throw cause;
    }
  }
  return {
    save(value) {
      const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
      ftruncateSync(fd, 0);
      let offset = 0;
      while (offset < bytes.length) {
        const written = writeSync(fd, bytes, offset, bytes.length - offset, offset);
        requireTrue(written > 0, "RECEIPT_WRITE_FAILED");
        offset += written;
      }
      fsyncSync(fd);
    },
    close() {
      closeSync(fd);
    }
  };
}
export async function upload(options, { env = process.env, fetchImpl = fetch } = {}) {
  let receipt = { schemaVersion: 1, operation: "upload", status: "FAILED", stage: "preflight" },
    writer;
  try {
    const catalog = loadCatalog(options.resultsDir, options);
    requireTrue(
      options.plannedResults === undefined ||
        (Number.isInteger(options.plannedResults) &&
          options.plannedResults >= catalog.results.length &&
          options.plannedResults <= MAX_FILES),
      "INVALID_PLANNED_RESULTS"
    );
    const projectId = env.TESTHISTORY_PROJECT_ID;
    requireTrue(
      identifier(projectId) && text(options.launchName, 160),
      "PROJECT_AND_LAUNCH_REQUIRED"
    );
    for (const key of ["branch", "commit", "buildNumber"])
      requireTrue(options[key] === undefined || text(options[key], 200), "INVALID_LAUNCH_METADATA");
    const client = createClient(env, { fetchImpl, timeoutMs: options.timeoutMs });
    requireTrue(
      typeof env.TESTHISTORY_TOKEN === "string" && env.TESTHISTORY_TOKEN.length > 0,
      "TOKEN_REQUIRED"
    );
    const webBase = endpoint(env.TESTHISTORY_WEB_URL ?? env.TESTHISTORY_BASE_URL);
    requireTrue(
      ["auto", "none", "gzip"].includes(options.compression ?? "none"),
      "INVALID_COMPRESSION"
    );
    requireTrue(
      options.waitMs === undefined ||
        (Number.isSafeInteger(options.waitMs) &&
          options.waitMs >= 1000 &&
          options.waitMs <= 3600000),
      "INVALID_LIMIT"
    );
    const metadata = {
      name: options.launchName,
      ...(options.branch !== undefined ? { branch: options.branch } : {}),
      ...(options.commit !== undefined ? { commitSha: options.commit } : {}),
      ...(options.buildNumber !== undefined ? { buildNumber: options.buildNumber } : {})
    };
    const checkpoint = catalog.chunked
      ? uploadCheckpoint(options, client, projectId, metadata, catalog.transferFiles)
      : undefined;
    writer = receiptWriter(options.output, checkpoint?.id);
    const launchReference = (launchId) => ({
      launchId,
      launchUrl: webBase + "/#launch/" + encodeURIComponent(launchId)
    });
    receipt = {
      ...receipt,
      projectId,
      expectedResults: catalog.results.length,
      plannedResults: options.plannedResults ?? catalog.results.length,
      allowIncomplete: options.allowIncomplete === true,
      incompleteResults: catalog.results.filter((item) => item.timing.incomplete).length,
      unknownTimingResults: catalog.results.filter((item) => !item.timing.known).length,
      nonpositiveTimingResults: catalog.results.filter(
        (item) => item.timing.known && !item.timing.positive
      ).length,
      screenshotCount: catalog.pngCount,
      batchCount: catalog.chunked ? 1 : catalog.batches.length,
      ...(checkpoint ? { resumeId: checkpoint.id, transport: "chunked" } : {}),
      ...(checkpoint?.state.launchId ? launchReference(checkpoint.state.launchId) : {}),
      ...(checkpoint?.state.sessionId ? { sessionId: checkpoint.state.sessionId } : {}),
      stage: checkpoint ? "preflight" : "create_launch"
    };
    writer.save(receipt);
    const transfer = checkpoint
      ? await planTransfer(client, catalog, checkpoint, {
          compression: options.compression,
          projectId
        })
      : undefined;
    receipt.stage = checkpoint?.state.launchId ? "resume_launch" : "create_launch";
    const created = checkpoint?.state.launchId
      ? await client.request(
          "GET",
          "/api/v1/launches/" + encodeURIComponent(checkpoint.state.launchId)
        )
      : await client.request(
          "POST",
          "/api/v1/projects/" + encodeURIComponent(projectId) + "/launches",
          metadata,
          false,
          true,
          checkpoint?.headers
        );
    requireTrue(
      identifier(created.id) &&
        created.projectId === projectId &&
        (created.status === "open" || (!!checkpoint && created.status === "closed")),
      "INVALID_CREATED_LAUNCH"
    );
    const launchId = created.id;
    checkpoint?.save("launchId", launchId);
    receipt = {
      ...receipt,
      ...launchReference(launchId),
      stage: "upload",
      importedResults: 0
    };
    writer.save(receipt);
    function recordImport(job) {
      requireTrue(
        job?.status === "completed" &&
          Array.isArray(job.errors) &&
          job.errors.length === 0 &&
          Number.isInteger(job.importedResults) &&
          job.duplicateResults === 0,
        "IMPORT_INCOMPLETE"
      );
      receipt.importedResults += job.importedResults;
      writer.save(receipt);
    }
    if (transfer) {
      recordImport(
        await transferReport(
          client,
          created,
          catalog,
          checkpoint,
          transfer,
          (fields) => {
            Object.assign(receipt, fields);
            writer.save(receipt);
          },
          options.waitMs
        )
      );
    } else {
      let gzipAllowed;
      for (const files of catalog.batches) {
        const body = JSON.stringify({ files });
        const compress =
          options.compression === "gzip" ||
          (options.compression === "auto" && body.length >= 16384);
        if (compress && gzipAllowed === undefined) {
          gzipAllowed =
            (await client.request("GET", "/api/v1/artifacts/upload-policy")).gzipUploads === true;
          requireTrue(gzipAllowed || options.compression !== "gzip", "COMPRESSION_UNSUPPORTED");
        }
        const encoded =
          compress && gzipAllowed
            ? await encodeUpload(Buffer.from(body), options.compression)
            : undefined;
        const imported = await client.request(
          "POST",
          "/api/v1/launches/" + encodeURIComponent(launchId) + "/results/json",
          encoded?.body ?? Buffer.from(body),
          false,
          true,
          encoded?.encoding ? { "content-encoding": "gzip" } : {}
        );
        recordImport(imported.job);
      }
    }
    requireTrue(receipt.importedResults === catalog.results.length, "IMPORT_COUNT_MISMATCH");
    receipt.stage = "verify";
    writer.save(receipt);
    const artifactsVerified = await verifyLaunch(client, projectId, launchId, catalog);
    receipt.stage = "close";
    writer.save(receipt);
    const closed =
      created.status === "closed"
        ? { ...created, errors: created.closePipeline?.errors }
        : await client.request(
            "POST",
            `/api/v1/launches/${encodeURIComponent(launchId)}/close`,
            {}
          );
    requireTrue(
      closed.id === launchId &&
        closed.projectId === projectId &&
        closed.status === "closed" &&
        Array.isArray(closed.errors) &&
        closed.errors.length === 0 &&
        closed.closePipeline?.status === "closed",
      "LAUNCH_CLOSE_INCOMPLETE"
    );
    const confirmed =
      created.status === "closed"
        ? created
        : await client.request("GET", `/api/v1/launches/${encodeURIComponent(launchId)}`);
    requireTrue(
      confirmed.id === launchId &&
        confirmed.projectId === projectId &&
        confirmed.status === "closed",
      "LAUNCH_CLOSE_INCOMPLETE"
    );
    const statusCounts = Object.fromEntries(
      STATUSES.map((status) => [
        status,
        catalog.results.filter((item) => item.result.status === status).length
      ])
    );
    receipt = {
      ...receipt,
      status: "UPLOADED_AND_VERIFIED",
      stage: "completed",
      verifiedResults: catalog.results.length,
      verifiedAttachments: artifactsVerified,
      verifiedTiming: catalog.results.every((item) => item.timing.known),
      allTimingKnown: catalog.results.every((item) => item.timing.known),
      allTimingPositive: catalog.results.every((item) => item.timing.positive),
      verifiedMetadata: true,
      verifiedAttachmentBytes: true,
      closed: true,
      testStatusCounts: statusCounts,
      testRunPassed:
        statusCounts.passed === catalog.results.length &&
        catalog.results.every((item) => item.timing.positive) &&
        (options.plannedResults === undefined || options.plannedResults === catalog.results.length),
      checkedAt: new Date().toISOString()
    };
    writer.save(receipt);
    return receipt;
  } catch (error) {
    const failure = error instanceof CliError ? error.code : "LOCAL_IO_OR_VALIDATION_FAILED";
    receipt = { ...receipt, status: "FAILED", error: failure, closed: false };
    try {
      writer?.save(receipt);
    } catch {
      receipt.receiptWriteFailed = true;
    }
    const wrapped = new CliError(failure);
    wrapped.receipt = receipt;
    throw wrapped;
  } finally {
    try {
      writer?.close();
    } catch {
      /* Written checkpoints and the original upload outcome remain authoritative. */
    }
  }
}
export async function runCli(argv, { env = process.env, fetchImpl = fetch } = {}) {
  const [command, ...args] = argv;
  if (command === "--help" || command === "help")
    return {
      usage:
        "testhistory-cli.mjs upload --results-dir DIR --launch-name NAME --expected-results N [--min-screenshots N] [--planned-results N] [--allow-incomplete] [--branch NAME] [--commit SHA] [--build-number N] [--output FILE] [--transport auto|json|chunked] [--resume-file FILE] [--compression auto|gzip|none] [--wait-ms N] [--retries 0..5] | status --launch-id ID | check",
      environment: [
        "TESTHISTORY_BASE_URL",
        "TESTHISTORY_PROJECT_ID",
        "TESTHISTORY_TOKEN",
        "TESTHISTORY_WEB_URL (optional)"
      ]
    };
  requireTrue(["upload", "status", "check"].includes(command), "INVALID_COMMAND");
  const names = {
    "--results-dir": "resultsDir",
    "--launch-name": "launchName",
    "--expected-results": "expectedResults",
    "--min-screenshots": "minScreenshots",
    "--batch-bytes": "batchBytes",
    "--branch": "branch",
    "--commit": "commit",
    "--build-number": "buildNumber",
    "--output": "output",
    "--transport": "transport",
    "--compression": "compression",
    "--resume-file": "resumeFile",
    "--wait-ms": "waitMs",
    "--retries": "retries",
    "--launch-id": "launchId",
    "--timeout-ms": "timeoutMs",
    "--planned-results": "plannedResults"
  };
  const allowed =
    command === "upload"
      ? Object.keys(names).filter((name) => name !== "--launch-id")
      : command === "status"
        ? ["--launch-id", "--timeout-ms"]
        : ["--timeout-ms"];
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    if (args[index] === "--allow-incomplete") {
      requireTrue(
        command === "upload" && options.allowIncomplete === undefined,
        "INVALID_ARGUMENTS"
      );
      options.allowIncomplete = true;
      index--;
      continue;
    }
    requireTrue(
      allowed.includes(args[index]) &&
        typeof args[index + 1] === "string" &&
        args[index + 1].length > 0 &&
        options[names[args[index]]] === undefined,
      "INVALID_ARGUMENTS"
    );
    options[names[args[index]]] = args[index + 1];
  }
  for (const key of [
    "expectedResults",
    "minScreenshots",
    "batchBytes",
    "timeoutMs",
    "retries",
    "waitMs",
    "plannedResults"
  ])
    if (options[key] !== undefined) {
      requireTrue(/^\d+$/.test(options[key]), "INVALID_LIMIT");
      options[key] = Number(options[key]);
    }
  if (options.timeoutMs !== undefined)
    requireTrue(options.timeoutMs >= 1000 && options.timeoutMs <= 60000, "INVALID_LIMIT");
  if (command === "upload")
    return uploadWithRetry({ transport: "auto", compression: "auto", ...options }, (values) =>
      upload(values, { env, fetchImpl })
    );
  const client = createClient(env, { fetchImpl, timeoutMs: options.timeoutMs });
  if (command === "check") {
    const health = await client.request("GET", "/health", undefined, false, false);
    requireTrue(
      health.status === "ok" &&
        health.service === "testhistory-api" &&
        health.persistence?.writable === true &&
        health.persistence?.migrated === true &&
        ["file", "postgres"].includes(health.persistence.driver),
      "HEALTH_INCOMPLETE"
    );
    return {
      status: "HEALTHY",
      persistence: { driver: health.persistence.driver, writable: true, migrated: true },
      scope: "Metadata health only; uploads and attachment bytes require upload verification"
    };
  }
  requireTrue(identifier(options.launchId), "LAUNCH_ID_REQUIRED");
  const launch = await client.request(
    "GET",
    `/api/v1/launches/${encodeURIComponent(options.launchId)}`
  );
  requireTrue(
    launch.id === options.launchId &&
      identifier(launch.projectId) &&
      ["open", "processing", "closed", "failed", "archived"].includes(launch.status) &&
      Number.isInteger(launch.resultsPage?.total),
    "INVALID_LAUNCH_STATUS"
  );
  return {
    status: launch.status,
    launchId: launch.id,
    projectId: launch.projectId,
    resultCount: launch.resultsPage.total,
    scope: "Read-only launch status; full input/evidence matching is performed by upload"
  };
}
function isEntryPoint() {
  try {
    return (
      process.argv[1] !== undefined &&
      realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}
if (isEntryPoint()) {
  runCli(process.argv.slice(2))
    .then((receipt) => console.log(JSON.stringify(receipt, null, 2)))
    .catch((error) => {
      console.error(
        JSON.stringify(
          error.receipt ?? {
            status: "FAILED",
            error: error instanceof CliError ? error.code : "LOCAL_IO_OR_VALIDATION_FAILED"
          }
        )
      );
      process.exitCode = 1;
    });
}
