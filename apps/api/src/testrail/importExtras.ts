import { createHash } from "node:crypto";
import type {
  TestRailAsset,
  TestRailExtrasReport,
  TestRailExtrasCursor
} from "@testhistory/contracts";
import type { AppStore } from "../store.js";
import {
  invalidFileName,
  maxFileBytes,
  maxFiles,
  maxTotalBytes
} from "../testManagement/limits.js";
import {
  attachmentId,
  numeric,
  object,
  RailError,
  type Row,
  type TestRailReader
} from "./client.js";
import { Catalog, catalogAsset } from "./catalogAssets.js";
import { importCatalogs, importRunCatalogs } from "./importCatalogs.js";
import { checkSource } from "./importBatch.js";

type Issue = Partial<TestRailExtrasReport["issues"][number]>;
type Kind = "run" | "plan" | "plan_entry" | "section";
const hash = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

export function extrasReport(mode: "preview" | "apply"): TestRailExtrasReport {
  const count = () => ({ created: 0, updated: 0, unchanged: 0 });
  return {
    mode,
    status: "complete",
    processed: 0,
    conflicts: 0,
    failed: 0,
    skipped: 0,
    issues: [],
    suites: count(),
    baselines: count(),
    configurations: count(),
    caseTypes: count(),
    priorities: count(),
    statuses: count(),
    resultFields: count(),
    changes: count(),
    files: count(),
    sections: count(),
    caseMetadata: count(),
    resultValues: count(),
    runMetadata: count(),
    planEntries: count()
  };
}

function validateData(reader: TestRailReader, data: Row) {
  let bytes = 0;
  function check(value: unknown, depth: number) {
    if (depth > 16) throw new RailError("invalid-response");
    if (typeof value === "string") {
      if (reader.containsSecret(value) || value.includes("\0"))
        throw new RailError("invalid-response");
      bytes += Buffer.byteLength(value);
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        check(key, depth + 1);
        check(child, depth + 1);
      }
    }
    if (++bytes > 1024 * 1024) throw new RailError("import_limit");
  }
  check(data, 0);
  return bytes;
}

// Source edits are immutable history in the archive. They must never be
// applied as new local revisions of an already imported case.
async function history(ctx: Catalog, caseId: number) {
  const { projectId, reader, sourceId, report } = ctx;
  const owner = sourceId + "-C" + caseId;
  const seen = new Set<number>();
  const pending: TestRailAsset[] = [];
  let bytes = 0;
  for await (const row of reader.list("get_history_for_case/" + caseId, "history")) {
    try {
      checkSource(row, ctx.sourceProjectId);
      const id = numeric(row.id);
      if ((row.case_id != null && row.case_id !== caseId) || !Array.isArray(row.changes))
        throw new RailError("invalid_history");
      if (seen.has(id)) throw new RailError("duplicate");
      const data = {
        id,
        caseId,
        created_on: numeric(row.created_on),
        type_id: numeric(row.type_id),
        user_id: row.user_id == null ? null : numeric(row.user_id),
        changes: row.changes.map(object)
      };
      bytes += validateData(reader, data);
      pending.push(catalogAsset(projectId, sourceId, "change", caseId + "-" + id, data, owner));
      seen.add(id);
      if (pending.length >= 100 || bytes >= 2 * 1024 * 1024) {
        await ctx.save(report.changes, pending);
        pending.length = 0;
        bytes = 0;
      }
    } catch (error) {
      ctx.problem(error, { caseId });
    }
  }
  await ctx.save(report.changes, pending);
}

async function attachments(
  ctx: Catalog,
  kind: Kind,
  id: number,
  ownerId: string,
  issue: Issue,
  entryId?: string
) {
  const { reader, report, sourceId, projectId, mode } = ctx;
  const repo = ctx.store.repositories.railMigration;
  const path = "get_attachments_for_" + kind + "/" + id + (entryId ? "/" + entryId : "");
  let total = 0;
  const seen = new Set<string>();
  for await (const row of reader.list(path, "attachments")) {
    try {
      const attachment = attachmentId(row.id ?? row.attachment_id);
      const raw = row.name ?? row.filename;
      const name = typeof raw === "string" ? raw.trim() : "";
      const size = numeric(row.size);
      const target = entryId ?? id;
      if (
        row.result_id != null ||
        row.case_id != null ||
        row.test_id != null ||
        (row.project_id != null && String(row.project_id) !== String(ctx.sourceProjectId)) ||
        (row.entity_id != null && String(row.entity_id) !== String(target)) ||
        (row.entity_type != null && row.entity_type !== kind) ||
        (row[kind + "_id"] != null && String(row[kind + "_id"]) !== String(target)) ||
        (entryId && row.plan_id != null && String(row.plan_id) !== String(id)) ||
        (entryId && row.entry_id != null && row.entry_id !== entryId) ||
        !name ||
        name === "." ||
        name === ".." ||
        name.length > 255 ||
        invalidFileName.test(String(raw)) ||
        reader.containsSecret(name) ||
        reader.containsSecret(attachment)
      )
        throw new RailError("invalid-attachment");
      if (seen.has(attachment)) throw new RailError("duplicate");
      if (size > maxFileBytes || seen.size >= maxFiles || total + size > maxTotalBytes)
        throw new RailError("attachment-limit");
      seen.add(attachment);
      total += size;
      const key = hash(JSON.stringify([ownerId, attachment]));
      const data = { attachmentId: attachment, kind, id, ...(entryId ? { entryId } : {}) };
      const asset = {
        ...catalogAsset(projectId, sourceId, "file", key, data, ownerId),
        name,
        size
      };
      const previous = await repo.findAsset(projectId, asset.id);
      if (previous && (previous.ownerId !== ownerId || previous.data.attachmentId !== attachment))
        throw new RailError("local_changes");
      let changed = previous?.name !== name || previous.size !== size;
      if (!changed && !(await repo.readBlob(projectId, asset.id))) changed = true;
      if (mode === "apply") {
        ctx.active();
        const body = Buffer.alloc(size);
        await reader.readAttachmentInto(attachment, body);
        ctx.active();
        if (reader.containsSecret(body)) throw new RailError("invalid-attachment");
        asset.digest = hash(body);
        changed ||= asset.digest !== previous?.digest;
        if (changed) await repo.saveBlob(asset, body);
      }
      report.files[!previous ? "created" : changed ? "updated" : "unchanged"]++;
      report.processed++;
    } catch (error) {
      ctx.problem(error, issue);
    }
  }
}

async function plan(ctx: Catalog, planId: number) {
  const { sourceId, projectId, reader, report } = ctx;
  const owner = sourceId + "-P" + planId;
  const data = await reader.single("get_plan", planId);
  checkSource(data, ctx.sourceProjectId);
  if (!Array.isArray(data.entries)) throw new RailError("invalid_plan");
  try {
    await attachments(ctx, "plan", planId, owner, { planId });
  } catch (error) {
    ctx.problem(error, { planId });
  }
  const seen = new Set<string>();
  for (const entry of data.entries) {
    try {
      const row = object(entry);
      checkSource(row, ctx.sourceProjectId);
      const key = attachmentId(row.id);
      if (
        seen.has(key) ||
        reader.containsSecret(key) ||
        !Array.isArray(row.runs) ||
        (row.plan_id != null && row.plan_id !== planId)
      )
        throw new RailError("invalid_plan");
      seen.add(key);
      const runIds = row.runs.map((value) => {
        const run = object(value);
        checkSource(run, ctx.sourceProjectId);
        if (run.plan_id != null && run.plan_id !== planId) throw new RailError("project_mismatch");
        return numeric(run.id);
      });
      const value = {
        planId,
        entryId: key,
        runIds,
        name: row.name ?? null,
        description: row.description ?? null,
        suiteId: row.suite_id ?? null,
        configIds: row.config_ids ?? []
      };
      validateData(reader, value);
      const item = catalogAsset(projectId, sourceId, "planEntry", planId + "-" + key, value, owner);
      await ctx.save(report.planEntries, [item]);
      await attachments(ctx, "plan_entry", planId, item.id, { planId }, key);
    } catch (error) {
      ctx.problem(error, { planId });
    }
  }
}

export async function importExtras(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  sourceProjectId: number,
  mode: "preview" | "apply",
  offset: number,
  cursor?: TestRailExtrasCursor
) {
  const report = extrasReport(mode);
  const ctx = new Catalog(store, projectId, reader, sourceProjectId, mode, report);
  let next: TestRailExtrasCursor | undefined;
  if (!cursor || cursor.phase === "catalogs") {
    const { caseIds, sectionIds, nextIndex, master } = await importCatalogs(
      store,
      projectId,
      reader,
      sourceProjectId,
      mode,
      report,
      cursor
    );
    if (nextIndex !== undefined && nextIndex <= (cursor?.index ?? 0))
      throw new RailError("pagination");
    next =
      nextIndex === undefined
        ? { phase: "changes", index: 0, caseIds, sectionIds }
        : {
            phase: "catalogs",
            index: nextIndex,
            caseIds,
            sectionIds,
            ...(master ? { master } : {})
          };
  } else if (cursor.phase === "runs") {
    const { planIds, runIds, nextOffset } = await importRunCatalogs(
      store,
      projectId,
      reader,
      sourceProjectId,
      mode,
      report,
      cursor.index
    );
    for (const planId of planIds) {
      try {
        await plan(ctx, planId);
      } catch (error) {
        ctx.problem(error, { planId });
      }
    }
    for (const runId of runIds) {
      try {
        await attachments(ctx, "run", runId, ctx.sourceId + "-R" + runId, { runId });
      } catch (error) {
        ctx.problem(error, { runId });
      }
    }
    if (nextOffset !== undefined) {
      if (nextOffset <= cursor.index) throw new RailError("pagination");
      next = { phase: "runs", index: nextOffset };
    }
  } else {
    const changes = cursor.phase === "changes";
    const ids = changes ? cursor.caseIds : cursor.sectionIds;
    const window = ids.slice(cursor.index, cursor.index + 25);
    for (const id of window) {
      ctx.active();
      try {
        if (changes) await history(ctx, id);
        else
          await attachments(ctx, "section", id, ctx.sourceId + "-section-" + id, { sectionId: id });
      } catch (error) {
        ctx.problem(error, changes ? { caseId: id } : { sectionId: id });
      }
      report.processed++;
    }
    next = { ...cursor, index: cursor.index + window.length };
    if (next.index >= ids.length)
      next = changes
        ? { ...cursor, phase: "sections", caseIds: [], index: 0 }
        : { phase: "runs", index: 0 };
  }
  if (next?.phase === "changes" && !next.caseIds.length) next = { ...next, phase: "sections" };
  if (next?.phase === "sections" && !next.sectionIds.length) next = { phase: "runs", index: 0 };
  if (next) report.nextOffset = offset + Math.max(1, report.processed);
  return { report, cursor: next };
}
