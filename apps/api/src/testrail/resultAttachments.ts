import { isDeepStrictEqual } from "node:util";
import type { ManualResult, RailFile } from "@testhistory/domain";
import { invalidFileName } from "../testManagement/limits.js";
import { attachmentId, numeric, RailError, type Row, type TestRailReader } from "./client.js";

type Scope = {
  sourceProjectId: number;
  runId: number;
  caseId: number;
  testId: number;
  results: readonly ManualResult[];
};
type File = Pick<RailFile, "attachmentId" | "resultId" | "name" | "size">;
type Metadata = Omit<File, "resultId"> & { resultId?: number; aliases: string[] };
const maxResultBytes = 2 * 1024 * 1024;

function id(value: unknown) {
  const n = typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1)
    throw new RailError("invalid-attachment");
  return n;
}

function resultId(row: Row, scope: Scope) {
  for (const [field, expected] of [
    ["project_id", scope.sourceProjectId],
    ["case_id", scope.caseId],
    ["run_id", scope.runId],
    ["test_id", scope.testId]
  ] as const)
    if (row[field] != null && id(row[field]) !== expected)
      throw new RailError("invalid-attachment");

  const direct = row.result_id == null ? undefined : id(row.result_id);
  const entity = row.entity_id == null ? undefined : id(row.entity_id);
  if (row.entity_type === "test") {
    if (entity !== undefined && entity !== scope.testId) throw new RailError("invalid-attachment");
    return direct;
  }
  if (row.entity_type != null && row.entity_type !== "result")
    throw new RailError("invalid-attachment");
  if (entity !== undefined && direct !== undefined && entity !== direct)
    throw new RailError("invalid-attachment");
  return direct ?? (row.entity_type === "result" ? entity : undefined);
}

function metadata(reader: TestRailReader, row: Row, scope: Scope): Metadata {
  const result = resultId(row, scope);
  const key = attachmentId(row.id ?? row.attachment_id);
  const raw = row.name ?? row.filename;
  if (typeof raw !== "string" || invalidFileName.test(raw))
    throw new RailError("invalid-attachment");
  const name = raw.trim();
  const login = reader.connection.email.trim();
  if (
    !name ||
    name === "." ||
    name === ".." ||
    name.length > 200 ||
    (login.includes("@") && name.includes(login)) ||
    [key, name].some((value) => reader.containsSecret(value) || value === login)
  )
    throw new RailError("invalid-attachment");
  const size = row.size;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > maxResultBytes)
    throw new RailError("attachment-size");
  const aliases = new Set([key]);
  for (const alias of [row.data_id, row.legacy_id])
    if (alias != null && alias !== 0 && alias !== "0") aliases.add(attachmentId(alias));
  return {
    attachmentId: key,
    name,
    size,
    aliases: [...aliases].sort(),
    ...(result !== undefined ? { resultId: result } : {})
  };
}

// A link is a fallback only for old manifests without a result ID. Never
// follow it, or use a case-level link copied into an expected step.
function resultLinks(files: Map<string, Metadata>, scope: Scope) {
  const owners = new Map<string, string | null>();
  for (const file of files.values())
    for (const alias of file.aliases)
      owners.set(alias, owners.has(alias) ? null : file.attachmentId);
  const linked = new Map<string, number | null>();
  function track(text: string | undefined, result: number) {
    if (!text) return;
    const pattern =
      /(?:^|[\s("'=<>])(?:\/?index\.php)?\?\/(?:attachments\/(?:get|download)|api\/v2\/get_attachment)\/([\w-]{1,128})(?![\w-])/gi;
    for (const match of text.matchAll(pattern)) {
      const file = owners.get(match[1]!);
      if (!file) continue;
      const previous = linked.get(file);
      linked.set(file, previous === undefined || previous === result ? result : null);
    }
  }
  for (const result of scope.results) {
    const source = result.testRail;
    if (source?.testId !== scope.testId) continue;
    track(result.comment, source.resultId);
    for (const step of source.steps ?? []) track(step.actual, source.resultId);
  }
  return linked;
}

export async function readResultAttachments(reader: TestRailReader, scope: Scope) {
  const records = new Map<string, Metadata>();
  let total = 0;
  const path = "get_attachments_for_test/" + numeric(scope.testId);
  for await (const row of reader.list(path, "attachments")) {
    const file = metadata(reader, row, scope);
    const previous = records.get(file.attachmentId);
    if (previous) {
      if (!isDeepStrictEqual(previous, file)) throw new RailError("invalid-attachment");
      continue;
    }
    total += file.size;
    if (records.size >= 100 || total > 16 * 1024 * 1024) throw new RailError("attachment-limit");
    records.set(file.attachmentId, file);
  }

  const counts = new Map<number, { count: number; bytes: number }>();
  for (const item of scope.results)
    if (item.testRail?.testId === scope.testId)
      counts.set(item.testRail.resultId, { count: 0, bytes: 0 });
  const links = [...records.values()].some((file) => file.resultId === undefined)
    ? resultLinks(records, scope)
    : undefined;
  const files: File[] = [];
  for (const key of [...records.keys()].sort()) {
    const file = records.get(key)!;
    const resultId = file.resultId ?? links?.get(key);
    if (!resultId) continue;
    const count = counts.get(resultId);
    if (!count) continue;
    count.count++;
    count.bytes += file.size;
    if (count.count > 10 || count.bytes > maxResultBytes) throw new RailError("attachment-limit");
    files.push({ attachmentId: key, resultId, name: file.name, size: file.size });
  }
  return { files, unlinked: records.size - files.length };
}
