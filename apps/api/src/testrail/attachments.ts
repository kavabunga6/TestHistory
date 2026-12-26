import {
  invalidFileName,
  maxFileBytes,
  maxFiles,
  maxTotalBytes,
  mime
} from "../testManagement/limits.js";
import { attachmentId, numeric, RailError, type TestRailReader } from "./client.js";

type CaseAttachment = {
  sourceId: string;
  name: string;
  mediaType: string;
  size: number;
  stepIndex?: number;
  bytes?: Buffer;
};

function mediaType(value: unknown) {
  const type = typeof value === "string" ? value.split(";", 1)[0]?.trim() : undefined;
  return type && type.length <= 127 && mime.test(type) ? type : undefined;
}

function matchesId(value: unknown, id: number) {
  return value === undefined || value === id || value === String(id);
}

export async function readCaseAttachments(
  reader: TestRailReader,
  caseId: number,
  attachmentSteps: ReadonlyMap<string, number>,
  download: boolean,
  sourceProjectId?: number,
  attachmentIds?: ReadonlySet<string>
): Promise<CaseAttachment[]> {
  const files = new Map<string, CaseAttachment>();
  // TestRail 7.1+ links may use the data UUID or a pre-migration ID.
  // An alias shared by several attachments cannot identify a step unambiguously.
  const references = new Map<string, Set<CaseAttachment>>();
  let total = 0;
  const path = "get_attachments_for_case/" + numeric(caseId);
  for await (const row of reader.list(path, "attachments")) {
    if (
      (sourceProjectId !== undefined && !matchesId(row.project_id, sourceProjectId)) ||
      !matchesId(row.case_id, caseId) ||
      !matchesId(row.entity_id, caseId) ||
      (row.entity_type !== undefined && row.entity_type !== "case") ||
      row.result_id != null
    )
      throw new RailError("invalid-attachment");
    const sourceId = attachmentId(row.id ?? row.attachment_id);
    const raw = row.name ?? row.filename;
    if (typeof raw !== "string" || invalidFileName.test(raw))
      throw new RailError("invalid-attachment");
    const name = raw.trim();
    const type =
      mediaType(row.content_type) ??
      mediaType(row.mime_type) ??
      mediaType(row.filetype) ??
      "application/octet-stream";
    if (
      !name ||
      name === "." ||
      name === ".." ||
      name.length > 255 ||
      [sourceId, name, type].some(
        (value) => reader.containsSecret(value) || value === reader.connection.email
      )
    )
      throw new RailError("invalid-attachment");
    const size = row.size;
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > maxFileBytes)
      throw new RailError("attachment-size");
    let file = files.get(sourceId);
    if (file) {
      if (file.size !== size || file.name !== name || file.mediaType !== type)
        throw new RailError("invalid-attachment");
    } else {
      total += size;
      if (files.size >= maxFiles || total > maxTotalBytes) throw new RailError("attachment-limit");
      file = { sourceId, name, mediaType: type, size };
      files.set(sourceId, file);
    }
    for (const id of [sourceId, row.data_id, row.legacy_id]) {
      if (!id || id === "0") continue;
      const ref = attachmentId(id);
      if (!attachmentIds?.has(ref) && !attachmentSteps.has(ref)) continue;
      const owners = references.get(ref) ?? new Set<CaseAttachment>();
      owners.add(file);
      references.set(ref, owners);
      // Repeated rows cannot expand the manifest beyond three IDs per file.
      if (references.size > maxFiles * 3) throw new RailError("invalid-attachment");
    }
  }
  // Shared steps may refer to a different manifest. Only case links are required.
  for (const id of attachmentIds ?? attachmentSteps.keys()) {
    if (!references.has(id)) throw new RailError("missing-attachment");
  }

  // Validate the entire manifest before downloading any file. Stable order also
  // keeps reordered pages from introducing a new revision on repeat imports.
  const result = [...files.keys()].sort().map((id) => files.get(id)!);
  for (const file of result) {
    const indexes = new Set<number | undefined>();
    for (const [id, owners] of references) {
      if (owners.has(file)) indexes.add(owners.size === 1 ? attachmentSteps.get(id) : undefined);
    }
    const [index] = indexes;
    if (indexes.size === 1 && index !== undefined) file.stepIndex = index;
    if (download) {
      const bytes = Buffer.alloc(file.size);
      const type = mediaType(await reader.readAttachmentInto(file.sourceId, bytes));
      if (type && type !== "application/octet-stream" && !reader.containsCredentials(type))
        file.mediaType = type;
      file.bytes = bytes;
    }
  }
  return result;
}
