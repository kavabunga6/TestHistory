import { summarizeStoredLaunch, type Launch } from "../store.js";
import {
  jsonBatchSyncByteLimit,
  jsonBatchSyncFileLimit,
  type JsonBatchBackpressureResponse
} from "./uploadTypes.js";

export function ensureLaunchAcceptsUploads(launch: Launch) {
  if (launch.status === "open") {
    return undefined;
  }

  return {
    message: `Launch does not accept uploads while ${launch.status}`,
    launch: summarizeStoredLaunch(launch)
  };
}

export function validateJsonBatchUploadSize(
  files: Array<{ path: string; content: string }>
): JsonBatchBackpressureResponse | undefined {
  const observedBytes = files.reduce(
    (sum, file) => sum + Buffer.byteLength(file.content, "utf8"),
    0
  );

  if (files.length <= jsonBatchSyncFileLimit && observedBytes <= jsonBatchSyncByteLimit) {
    return undefined;
  }

  return {
    kind: "upload-backpressure",
    code: "upload.backpressure.batch_too_large",
    accepted: false,
    retryable: true,
    redacted: true,
    limits: {
      files: jsonBatchSyncFileLimit,
      bytes: jsonBatchSyncByteLimit
    },
    observed: {
      files: files.length,
      bytes: observedBytes
    },
    recommendation:
      "Use chunked upload or archive upload for high-volume result sets; JSON batch upload is reserved for small synchronous imports."
  };
}
