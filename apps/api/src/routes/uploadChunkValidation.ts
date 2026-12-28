import { normalizeArtifactSourcePath, type ArtifactPolicy } from "@testhistory/artifacts";
import type { UploadSession, UploadSessionFile } from "../store.js";
import type { ChunkEncoding, ChunkedUploadFileInput } from "./uploadTypes.js";
import { metadataUsage, metadataError } from "./uploadMetadata.js";

export function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function normalizeChunkedUploadFiles(body: {
  path?: string;
  totalChunks?: number;
  totalBytes?: number;
  files?: ChunkedUploadFileInput[];
}): ChunkedUploadFileInput[] {
  if (body.files !== undefined) {
    return body.files;
  }

  if (body.path !== undefined && body.totalChunks !== undefined) {
    return [
      {
        path: body.path,
        totalChunks: body.totalChunks,
        ...(body.totalBytes !== undefined ? { totalBytes: body.totalBytes } : {})
      }
    ];
  }

  return [];
}

export function validateChunkedUploadFiles(
  files: ChunkedUploadFileInput[],
  policy: ArtifactPolicy
): string | undefined {
  if (files.length === 0) {
    return "Upload session must include either path/totalChunks or files";
  }

  const paths = new Set<string>();
  let totalChunks = 0;
  let totalBytes = 0;

  for (const file of files) {
    const normalizedPath = normalizeChunkedUploadPath(file.path);
    if (normalizedPath === undefined) {
      return "Upload file path must be a safe relative path";
    }
    file.path = normalizedPath;
    if (paths.has(normalizedPath)) {
      return `Duplicate upload file path: ${normalizedPath}`;
    }
    if (!Number.isInteger(file.totalChunks) || file.totalChunks < 1) {
      return `Invalid chunk count for ${normalizedPath}`;
    }
    if (file.totalChunks > policy.maxUploadChunks) {
      return `${normalizedPath} exceeds max chunk count of ${policy.maxUploadChunks}`;
    }
    if (
      file.totalBytes !== undefined &&
      (!Number.isInteger(file.totalBytes) || file.totalBytes < 0)
    ) {
      return `Invalid byte count for ${normalizedPath}`;
    }
    if (file.totalBytes !== undefined && file.totalBytes > policy.maxArtifactBytes) {
      return `${normalizedPath} exceeds max artifact size of ${policy.maxArtifactBytes} bytes`;
    }
    paths.add(normalizedPath);
    totalChunks += file.totalChunks;
    totalBytes += file.totalBytes ?? 0;
  }

  if (totalChunks > policy.maxUploadChunks) {
    return `Upload session exceeds max chunk count of ${policy.maxUploadChunks}`;
  }
  if (totalBytes > policy.maxUploadSessionBytes) {
    return `Upload session exceeds max size of ${policy.maxUploadSessionBytes} bytes`;
  }
  if (metadataUsage(files) === undefined) return metadataError;

  return undefined;
}

export function resolveSessionFile(
  session: UploadSession,
  requestedPath: string | undefined
): UploadSessionFile | undefined {
  if (requestedPath !== undefined) {
    return session.files.get(requestedPath);
  }

  return session.files.size === 1 ? Array.from(session.files.values())[0] : undefined;
}

export function normalizeOptionalChunkedPath(path: string | undefined): string | undefined | false {
  if (path === undefined) {
    return undefined;
  }

  return normalizeChunkedUploadPath(path) ?? false;
}

function normalizeChunkedUploadPath(path: string): string | undefined {
  try {
    return normalizeArtifactSourcePath(path);
  } catch {
    return undefined;
  }
}

export function decodeChunk(content: string, encoding: ChunkEncoding): Buffer {
  return Buffer.from(content, encoding);
}

export function getIncompleteFiles(session: UploadSession) {
  return Array.from(session.files.values())
    .filter(
      (file) =>
        file.totalChunks < 1 ||
        file.chunks.size !== file.totalChunks ||
        file.receivedChunks !== file.totalChunks ||
        file.receivedBytes !== (file.totalBytes ?? file.receivedBytes) ||
        !hasContiguousChunks(file)
    )
    .map((file) => ({
      path: file.path,
      receivedChunks: file.receivedChunks,
      totalChunks: file.totalChunks,
      ...(file.totalBytes !== undefined ? { totalBytes: file.totalBytes } : {}),
      receivedBytes: file.receivedBytes
    }));
}

function hasContiguousChunks(file: UploadSessionFile): boolean {
  let bytes = 0;
  for (const [index, chunk] of file.chunks) {
    if (!Number.isInteger(index) || index < 0 || index >= file.totalChunks) return false;
    if (!Number.isSafeInteger(chunk.bytes) || chunk.bytes < 0) return false;
    bytes += chunk.bytes;
  }
  return bytes === file.receivedBytes;
}
