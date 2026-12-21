import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type {
  CaseLibraryItem,
  TestRailAuthoringImportReport as Report,
  TestRailField
} from "@testhistory/contracts";
import { createSecurityAuditEvent } from "@testhistory/domain";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore } from "../store.js";
import { RailError, type TestRailReader } from "./client.js";
import { recordIssue } from "./importIssues.js";
import { readRailFields, readRailSteps, readRailTemplates } from "./readAuthoring.js";

type Template = Awaited<ReturnType<typeof readRailTemplates>>[number];
type Group = Awaited<ReturnType<typeof readRailSteps>>[number];
export type Catalog = {
  fields: Map<number, TestRailField>;
  types: Map<string, number>;
  withCaseIds: Set<number>;
  templates: Map<number, CaseLibraryItem>;
  groups: Map<number, CaseLibraryItem>;
  reverse: Map<number, number[]>;
  conflicts: Set<string>;
};
export function checkReader(reader: TestRailReader) {
  if (reader.signal.aborted) throw new RailError("deadline");
}
export function scenarioKey(key: string) {
  return /^custom_(?:case_)?(?:steps_separated|steps|preconds|expected|bdd_scenarios?)$/.test(key);
}
function fieldKeys(fields: TestRailField[]) {
  const used = new Set(["testrail id", "__proto__", "constructor", "prototype"]);
  for (const field of fields) {
    if (scenarioKey(field.systemName) || (field.typeId > 9 && field.typeId !== 12)) continue;
    let key = field.label;
    for (let i = 0; used.has(key.normalize().toLowerCase()); i++) {
      const suffix = " [F" + field.fieldId + (i ? "-" + i : "") + "]";
      key =
        field.label
          .slice(0, 120 - suffix.length)
          .replace(/[\uD800-\uDBFF]$/, "")
          .trimEnd() + suffix;
    }
    field.key = key;
    used.add(key.normalize().toLowerCase());
  }
}

// JSONB can reorder object keys. Hash only the editable state of a library item.
function digest(item: Pick<CaseLibraryItem, "name" | "kind" | "archived" | "content">) {
  const text = JSON.stringify(
    [item.name, item.kind, item.archived, item.content],
    (_, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : v
  );
  return createHash("sha256").update(text).digest("hex");
}
function layout(template: Template, fields: TestRailField[]) {
  const customFields = Object.fromEntries(
    fields.flatMap((f) => (f.key ? [[f.key, f.defaultValue ?? ""]] : []))
  );
  if (Object.keys(customFields).length > 100) throw new RailError("field_limit");
  const scenario = template.scenario ?? (fields.some((f) => f.typeId === 10) ? "steps" : "text");
  return {
    manualSteps: [],
    caseProperties: { template: scenario },
    ...(Object.keys(customFields).length ? { customFields } : {})
  };
}

async function commit(
  store: AppStore,
  projectId: string,
  sourceProjectId: number,
  actorId: string,
  fields: TestRailField[],
  changes: { item: CaseLibraryItem; before?: CaseLibraryItem }[],
  reader: TestRailReader
) {
  if (!fields.length && !changes.length) return;
  const event = createSecurityAuditEvent({
    projectId,
    type: "testrail.imported",
    outcome: "allowed",
    occurredAt: new Date().toISOString(),
    actor: { type: "actor", actorId },
    resource: { type: "project", id: projectId },
    metadata: { sourceProjectId, fields: fields.length, library: changes.length }
  });
  const restore: (() => void)[] = [];
  function capture<T>(map: Map<string, T>, id: string) {
    if (store.driver === "postgres") return;
    const previous = map.get(id);
    restore.push(() => {
      if (previous === undefined) map.delete(id);
      else map.set(id, previous);
    });
  }
  try {
    await store.transaction(async ({ caseAuthoring, securityAudit }) => {
      checkReader(reader);
      for (const field of fields) capture(store.railFields, field.id);
      if (fields.length) await caseAuthoring.saveRailFields(fields);
      for (const { item, before } of changes) {
        checkReader(reader);
        capture(store.caseLibrary, item.id);
        await caseAuthoring.saveLibrary(item, before?.updatedAt ?? null);
      }
      checkReader(reader);
      await securityAudit.append({
        ...event,
        version: 1,
        createdAt: event.occurredAt,
        updatedAt: event.occurredAt
      });
      store.flushPersistence?.();
    });
    if (store.driver === "postgres") store.securityAuditEvents.push(event);
  } catch (error) {
    for (const undo of restore.reverse()) undo();
    const index = store.securityAuditEvents.findIndex((e) => e.id === event.id);
    if (index >= 0) store.securityAuditEvents.splice(index, 1);
    if (error instanceof RailError) throw error;
    if (error instanceof Error && error.message === "Library version conflict")
      throw new RailError("local_changes");
    throw new RailError("save_failed");
  }
}

export async function authoringCatalog(
  store: AppStore,
  reader: TestRailReader,
  projectId: string,
  sourceProjectId: number,
  sourceId: string,
  actorId: string,
  report: Report,
  first: boolean,
  caseIdsInBatch: ReadonlySet<number>
) {
  const fields = (await readRailFields(reader, sourceProjectId)).map((row) => ({
    ...row,
    projectId,
    sourceProjectId,
    id: sourceId + "-F" + row.fieldId
  }));
  fieldKeys(fields);
  const catalog: Catalog = {
    fields: new Map(fields.map((f) => [f.fieldId, f])),
    types: new Map(fields.map((f) => [f.systemName, f.typeId])),
    withCaseIds: new Set(),
    templates: new Map(),
    groups: new Map(),
    reverse: new Map(),
    conflicts: new Set()
  };
  const templates = await readRailTemplates(reader, sourceProjectId);
  let groups: Group[] = [];
  try {
    groups = await readRailSteps(reader, sourceProjectId, (sharedStepId, reason) => {
      if (first) recordIssue(report, { sharedStepId, reason }, "failed");
    });
  } catch (error) {
    if (
      !(error instanceof RailError) ||
      !["http-400", "http-404", "http-403"].includes(error.reason)
    )
      throw error;
    recordIssue(report, {
      reason: error.reason === "http-403" ? error.reason : "unsupported_steps"
    });
  }
  const candidates: CaseLibraryItem[] = [];
  let bytes = 0;
  function add(
    name: string,
    kind: CaseLibraryItem["kind"],
    content: CaseLibraryItem["content"],
    ref: NonNullable<CaseLibraryItem["testRail"]>
  ) {
    const id = sourceId + (kind === "step" ? "-S" : "-T") + ref.sourceId;
    bytes += Buffer.byteLength(JSON.stringify([name, content, ref]));
    if (bytes > 32 * 1024 * 1024) throw new RailError("import_limit");
    const item = {
      id,
      projectId,
      name,
      kind,
      content,
      actorId,
      updatedAt: "",
      archived: false,
      testRail: ref
    };
    ref.digest = digest(item);
    candidates.push(item);
  }
  const global: TestRailField[] = [];
  const scoped = new Map<number, TestRailField[]>();
  for (const field of fields) {
    if (!field.templateIds) global.push(field);
    else
      for (const id of field.templateIds) {
        const list = scoped.get(id) ?? [];
        list.push(field);
        scoped.set(id, list);
      }
  }
  const globalKeys = global.filter((f) => f.key).length;
  let associations = 0;
  for (const template of templates) {
    const { templateId, isDefault, name } = template;
    const specific = scoped.get(templateId) ?? [];
    try {
      if (globalKeys > 100 || globalKeys + specific.filter((f) => f.key).length > 100)
        throw new RailError("field_limit");
      associations += global.length + specific.length;
      if (associations > 1_000_000) throw new RailError("import_limit");
      const applicable = [...global, ...specific].sort((a, b) => a.fieldId - b.fieldId);
      add(name, "template", layout(template, applicable), {
        sourceProjectId,
        sourceId: templateId,
        digest: "",
        isDefault,
        fieldIds: applicable.map((f) => f.fieldId)
      });
    } catch (error) {
      if (!(error instanceof RailError) || error.reason !== "field_limit") throw error;
      if (first) recordIssue(report, { templateId, reason: error.reason }, "failed");
    }
  }
  for (const { sharedStepId, name, manualSteps, caseIds } of groups) {
    if (caseIds) catalog.withCaseIds.add(sharedStepId);
    add(name, "step", { manualSteps }, { sourceProjectId, sourceId: sharedStepId, digest: "" });
    for (const id of caseIds ?? []) {
      if (!caseIdsInBatch.has(id)) continue;
      const refs = catalog.reverse.get(id) ?? [];
      refs.push(sharedStepId);
      catalog.reverse.set(id, refs);
    }
  }
  checkReader(reader);
  await serializeWrites(
    store.caseLibrary,
    candidates.map((item) => item.id),
    async () => {
      const repo = store.repositories.caseAuthoring;
      const known = new Map((await repo.listLibrary(projectId)).map((item) => [item.id, item]));
      const changes: { item: CaseLibraryItem; before?: CaseLibraryItem }[] = [];
      const definitions = new Map(
        (await repo.listRailFields(projectId)).map((item) => [item.id, item])
      );
      const updated = fields.filter((field) => {
        const previous = definitions.get(field.id);
        const same = isDeepStrictEqual(previous, field);
        if (first) report.fields[same ? "unchanged" : previous ? "updated" : "created"]++;
        return !same;
      });
      for (const item of candidates) {
        const ref = item.testRail!;
        const before = known.get(item.id);
        const group = item.kind === "step";
        const counts = group ? report.sharedSteps : report.templates;
        if (
          before &&
          (before.kind !== item.kind ||
            before.testRail?.sourceProjectId !== sourceProjectId ||
            before.testRail.sourceId !== ref.sourceId ||
            digest(before) !== before.testRail.digest)
        ) {
          catalog.conflicts.add(item.id);
          if (first) {
            recordIssue(
              report,
              {
                reason: "local_changes",
                ...(group ? { sharedStepId: ref.sourceId } : { templateId: ref.sourceId })
              },
              "conflicts"
            );
          }
          continue;
        }
        if (isDeepStrictEqual(before?.testRail, ref)) {
          if (first) counts.unchanged++;
        } else {
          if (first) counts[before ? "updated" : "created"]++;
          item.updatedAt = new Date(
            Math.max(Date.now(), before ? Date.parse(before.updatedAt) + 1 : 0)
          ).toISOString();
          changes.push({ item, ...(before ? { before } : {}) });
        }
        (group ? catalog.groups : catalog.templates).set(ref.sourceId, item);
      }
      if (report.mode === "apply") {
        if (!first && (changes.length || updated.length)) throw new RailError("catalog_changed");
        if (first)
          await commit(store, projectId, sourceProjectId, actorId, updated, changes, reader);
      }
    }
  );
  return catalog;
}
