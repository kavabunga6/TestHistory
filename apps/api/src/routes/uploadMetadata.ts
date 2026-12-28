import type { CompatibilityFileImport, UploadSource } from "./uploadTypes.js";

import { maxMetadataBytes, maxMetadataFileBytes } from "../uploadCapacity.js";
export const metadataError = "Allure metadata exceeds 8 MiB per file or 64 MiB per upload";

export function compatibilityKindFromPath(path: string): CompatibilityFileImport["kind"] {
  const normalizedPath = path.replaceAll("\\", "/").toLowerCase();
  const basename = normalizedPath.split("/").at(-1) ?? normalizedPath;
  if (basename.endsWith("-result.json")) {
    return "result";
  }
  if (basename.endsWith("-container.json")) {
    return "container";
  }
  if (basename === "environment.properties") {
    return "environment";
  }
  if (basename === "executor.json") {
    return "executor";
  }
  if (basename === "categories.json") {
    return "categories";
  }
  if (
    (normalizedPath.startsWith("history/") || normalizedPath.includes("/history/")) &&
    basename.endsWith(".json")
  ) {
    return "history";
  }
  return "unsupported";
}

// Declared sizes are checked before accepting a session. Sessions without totalBytes
// use the observed count before each write and again before allocating parser buffers.
type FileSize = {
  path: string;
  totalBytes?: number | undefined;
  receivedBytes?: number | undefined;
};
export function metadataUsage(
  files: Iterable<FileSize>,
  pending?: { file: FileSize; bytes: number }
) {
  let bytes = 0;
  for (const file of files) {
    if (compatibilityKindFromPath(file.path) === "unsupported") continue;
    const length =
      file.totalBytes ?? (file.receivedBytes ?? 0) + (file === pending?.file ? pending.bytes : 0);
    if (!Number.isSafeInteger(length) || length < 0 || length > maxMetadataFileBytes) return;
    bytes += length;
    if (bytes > maxMetadataBytes) return;
  }
  return bytes;
}

export function importMetadataUsage(files: UploadSource[]) {
  return metadataUsage(
    files.map((file) => ({
      path: file.path,
      totalBytes: "staged" in file ? 0 : Buffer.byteLength(file.content)
    }))
  );
}
