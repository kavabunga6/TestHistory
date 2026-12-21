import { createHash } from "node:crypto";
import type { TestRailAsset } from "@testhistory/contracts";
import type { RailJobRecord } from "@testhistory/domain";

// Node's Base64 decoder also accepts padding, whitespace and the standard
// alphabet. Round-tripping each segment enforces the canonical base64url form.
export function validEncryptedConnection(value: unknown) {
  if (typeof value !== "string" || value.length > 32768) return false;
  const [version, iv, tag, cipher, extra] = value.split(".", 5);
  return (
    version === "v1" &&
    extra === undefined &&
    iv?.length === 16 &&
    tag?.length === 22 &&
    !!cipher &&
    [iv, tag, cipher].every((part) => Buffer.from(part, "base64url").toString("base64url") === part)
  );
}

// Keep connection data out of public job reports, issue logs and cursors.
function rejectCredentials(value: unknown, root = false): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) if (typeof item === "object") rejectCredentials(item);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (root && key === "encryptedConnection") continue;
    if (
      /^(apiKey|baseUrl|email|password|credentials|connection|authorization|token|encryptedConnection)$/i.test(
        key
      )
    )
      throw new Error("Unexpected TestRail credentials");
    rejectCredentials(child);
  }
}

export function validateLeaseQuery(before: string, limit: number) {
  const cutoff = Date.parse(before);
  if (!Number.isFinite(cutoff) || !Number.isSafeInteger(limit) || limit < 0)
    throw new Error("Invalid TestRail lease query");
  return cutoff;
}

export function validateJobWrite(value: RailJobRecord, expected: number | null) {
  if (
    !Number.isSafeInteger(value.version) ||
    value.version < 1 ||
    value.version !== (expected ?? 0) + 1 ||
    expected === 0
  )
    throw new Error("Job version conflict");

  const { job, position } = value;
  if (
    Object.hasOwn(value, "encryptedConnection") &&
    (job.status === "completed" ||
      job.status === "partial" ||
      !validEncryptedConnection(value.encryptedConnection))
  )
    throw new Error("Invalid encrypted TestRail credentials");
  const { extras } = position;
  if (
    !job.id ||
    !job.projectId ||
    !value.sourceId ||
    !value.actorId ||
    !Number.isFinite(Date.parse(job.updatedAt)) ||
    (value.leaseUntil !== undefined && !Number.isFinite(Date.parse(value.leaseUntil))) ||
    position.stage !== job.stage ||
    !Number.isSafeInteger(position.offset) ||
    position.offset < 0 ||
    (extras &&
      extras.phase !== "runs" &&
      (extras.caseIds.length > 1_000_000 || extras.sectionIds.length > 1_000_000))
  )
    throw new Error("Invalid TestRail job");
  rejectCredentials(value, true);
}

export function validateAssetWrite(items: TestRailAsset[], body?: Uint8Array) {
  const seen = new Set<string>();
  for (const item of items) {
    if (
      !item.projectId ||
      item.projectId !== items[0]!.projectId ||
      !item.sourceId ||
      !item.kind ||
      !item.sourceKey ||
      item.id !== item.sourceId + "-" + item.kind + "-" + item.sourceKey ||
      seen.has(item.id) ||
      (item.kind === "file") !== (body !== undefined) ||
      (body === undefined ? item.size !== undefined : !matchesBlob(item, body))
    )
      throw new Error("Invalid TestRail asset batch");
    seen.add(item.id);
  }
}

export function matchesBlob(item: TestRailAsset, body: Uint8Array) {
  return (
    item.size === body.byteLength && item.digest === createHash("sha256").update(body).digest("hex")
  );
}

export function validateInventoryId(id: string) {
  if (!id.startsWith("tr-")) throw new Error("Invalid TestRail inventory ID");
}
