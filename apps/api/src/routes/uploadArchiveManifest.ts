import type { AllureArchiveManifest } from "@testhistory/allure-parser";
import type { ArtifactPolicy } from "@testhistory/artifacts";
import {
  maxArchiveDiagnostics,
  maxArchiveManifestEntries,
  type ArchiveManifestDiagnostic,
  type ArchiveManifestUploadRequest
} from "./uploadTypes.js";

export function archiveProcessingContract(policy: ArtifactPolicy) {
  return {
    mode: "archive-manifest-intake",
    extraction: "deferred",
    storesArchivePayload: false,
    payloadsAcceptedOnThisEndpoint: false,
    queue: "ingestion.parse",
    workerBoundary: "archive-unpack-planned",
    bounded: {
      maxEntries: maxArchiveManifestEntries,
      maxDiagnostics: maxArchiveDiagnostics,
      maxUploadSessionBytes: policy.maxUploadSessionBytes,
      maxArtifactBytes: policy.maxArtifactBytes,
      maxUploadConcurrency: policy.maxUploadConcurrency,
      compression: "artifact-policy"
    }
  };
}

export function inspectArchiveManifest(
  manifest: Pick<AllureArchiveManifest, "entries" | "totalUncompressedBytes">,
  warnings: readonly string[],
  request: ArchiveManifestUploadRequest,
  maxUploadSessionBytes: number
) {
  // The parser has inspected the whole input. Give any unsafe path priority,
  // even when it came after thousands of valid entries.
  const diagnostics: ArchiveManifestDiagnostic[] = [];
  for (const warning of warnings) {
    if (!warning.includes("unsafe") && !warning.includes("malformed")) continue;
    diagnostics.push({
      scope: "entry",
      severity: "error",
      code: "archive_entry.unsafe_path",
      message: warning
    });
    if (diagnostics.length === maxArchiveDiagnostics) break;
  }
  // The parser caps its warnings and keeps even unsupported filenames as ignored
  // entries. Only unsafe or malformed paths are dropped from the normalized list.
  if (!diagnostics.length && manifest.entries.length !== request.entries.length) {
    diagnostics.push({
      scope: "entry",
      severity: "error",
      code: "archive_entry.unsafe_path",
      message: "Archive contains an unsafe or malformed path"
    });
  }
  const unsafe = diagnostics.length > 0;
  const advertisedBytes = Math.max(
    manifest.totalUncompressedBytes,
    request.advertisedCompressedBytes ?? 0
  );
  const oversized = advertisedBytes > maxUploadSessionBytes;
  if (oversized && diagnostics.length < maxArchiveDiagnostics) {
    diagnostics.push({
      scope: "archive",
      severity: "error",
      code: "archive_manifest.too_large",
      message: `Archive manifest advertises ${advertisedBytes} bytes, above max session size ${maxUploadSessionBytes}`
    });
  }
  const count = Math.min(manifest.entries.length, maxArchiveDiagnostics - diagnostics.length);
  for (let index = 0; index < count; index++) {
    const entry = manifest.entries[index]!;
    diagnostics.push({
      scope: "entry",
      severity: entry.ignored ? "warning" : "info",
      code: entry.ignored ? "archive_entry.ignored" : "archive_entry.accepted",
      index,
      path: entry.path,
      kind: entry.kind,
      message: entry.ignored
        ? (entry.reason ?? "Archive entry will be ignored")
        : "Archive entry is eligible for bounded async processing"
    });
  }
  return { unsafe, oversized, diagnostics };
}

export function redactArchiveName(name: string | undefined): string | undefined {
  if (name === undefined) {
    return undefined;
  }
  const normalized = name.replaceAll("\\", "/").split("/").at(-1)?.trim();
  return normalized === undefined || normalized.length === 0 ? undefined : normalized;
}
