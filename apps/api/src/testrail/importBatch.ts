import type { TestRailCaseCursor } from "@testhistory/contracts";
import type { AppStore } from "../store.js";
import { projectOf } from "./analyze.js";
import { numeric, RailError, type Row, type TestRailReader } from "./client.js";
import { mapSections, mapSuiteNames } from "./mapping.js";

export type CaseInput = {
  row: Row;
  suiteId?: number;
  sections: Map<number, string>;
  duplicate: boolean;
};

// Field system names are configurable. Only request the field catalog when
// a batch actually has populated nonstandard fields.
export async function readScenarioFields(reader: TestRailReader, cases: CaseInput[]) {
  const keys = new Set<string>();
  for (const { row } of cases)
    for (const [key, value] of Object.entries(row)) {
      if (
        key.startsWith("custom_") &&
        value != null &&
        value !== "" &&
        !/^custom_(?:case_)?(?:preconds|expected|steps|steps_separated)$/.test(key)
      )
        keys.add(key);
    }
  const fields = new Map<string, number>();
  if (keys.size) {
    try {
      for await (const field of reader.list("get_case_fields", "case_fields")) {
        if (
          typeof field.system_name === "string" &&
          keys.has(field.system_name) &&
          (field.type_id === 10 || field.type_id === 13)
        )
          fields.set(field.system_name, field.type_id);
      }
    } catch (error) {
      if (!(error instanceof RailError) || !["http-403", "http-404"].includes(error.reason))
        throw error;
    }
  }
  return fields;
}

export function checkSource(row: Row, projectId: number, suiteId?: number) {
  if (
    (row.project_id != null && row.project_id !== projectId) ||
    (suiteId !== undefined && row.suite_id != null && row.suite_id !== suiteId)
  )
    throw new RailError("project_mismatch");
}

async function suiteNames(reader: TestRailReader, projectId: number) {
  const project = projectOf(reader, await reader.single("get_project", projectId));
  if (project.suiteMode === 1) return [{ suffix: "", suiteId: undefined, prefix: undefined }];
  const suites: Row[] = [];
  for await (const row of reader.list("get_suites/" + projectId, "suites")) {
    checkSource(row, projectId);
    if (typeof row.name !== "string" || row.name.length > 200)
      throw new RailError("invalid-folder");
    suites.push({ id: numeric(row.id), name: row.name });
    if (suites.length > 10000) throw new RailError("row-limit");
  }
  return [...mapSuiteNames(suites)].map(([suiteId, prefix]) => ({
    suiteId,
    prefix,
    suffix: "&suite_id=" + suiteId
  }));
}

// Read the complete tree once at offset zero, including suites with no cases.
// For subsequent batches only resolve the folders of cases in this window.
// Use source row offsets (including skips), so a failure never shifts the cursor.
export async function readCaseBatch(
  reader: TestRailReader,
  projectId: number,
  offset: number,
  limit: number,
  cursor?: TestRailCaseCursor,
  includeFolders = true
) {
  const suites = await suiteNames(reader, projectId);
  const resumeSuite = cursor?.suiteId;
  const start = cursor ? suites.findIndex((s) => (s.suiteId ?? 0) === resumeSuite) : 0;
  if (start < 0 || (cursor && (!offset || cursor.pageOffset + cursor.skip > offset)))
    throw new RailError("pagination");
  const folders = new Set<string>();
  const cases: CaseInput[] = [];
  const seen = new Set<number>();
  let index = cursor ? offset - cursor.skip : 0;
  let nextOffset: number | undefined;
  let nextCursor: TestRailCaseCursor | undefined;
  let bytes = 0;
  for (const { suiteId, prefix, suffix } of suites.slice(start)) {
    if ((offset || !includeFolders) && nextOffset !== undefined) break;
    const path = projectId + suffix;
    const selected: { row: Row; duplicate: boolean }[] = [];
    if (nextOffset === undefined) {
      // Re-read at most the last partial API page when resuming. Legacy
      // arrays have a single page at zero and use the same in-page skip.
      let pageOffset = 0,
        skip = 0;
      const startPage = cursor?.pageOffset ?? 0;
      const onPage = (value: number) => {
        pageOffset = value;
        skip = 0;
      };
      for await (const row of reader.list("get_cases/" + path, "cases", startPage, onPage)) {
        const pageIndex = skip++;
        const duplicate = typeof row.id === "number" && seen.has(row.id);
        if (typeof row.id === "number") seen.add(row.id);
        if (index++ < offset) continue;
        bytes += Buffer.byteLength(JSON.stringify(row));
        if (
          cases.length + selected.length >= limit ||
          (cases.length + selected.length > 0 && bytes > 16 * 1024 * 1024)
        ) {
          nextOffset = index - 1;
          nextCursor = { suiteId: suiteId ?? 0, pageOffset, skip: pageIndex };
          break;
        }
        selected.push({ row, duplicate });
      }
      if (cursor && !selected.length) throw new RailError("pagination");
      cursor = undefined;
    }
    if (offset && !selected.length) continue;
    if (!includeFolders) {
      const sections = new Map<number, string>();
      for (const entry of selected)
        cases.push({ ...entry, sections, ...(suiteId === undefined ? {} : { suiteId }) });
      continue;
    }
    const rows: Row[] = [];
    for await (const row of reader.list("get_sections/" + path, "sections")) {
      checkSource(row, projectId, suiteId);
      if (typeof row.name !== "string" || row.name.length > 200)
        throw new RailError("invalid-folder");
      rows.push({
        id: numeric(row.id),
        name: row.name,
        parent_id: row.parent_id == null ? null : numeric(row.parent_id)
      });
      if (rows.length + folders.size > 50000) throw new RailError("row-limit");
    }
    const sections = mapSections(rows, prefix);
    if (prefix) folders.add(prefix);
    for (const folder of sections.values()) folders.add(folder);
    for (const item of selected) {
      cases.push({ ...item, sections, ...(suiteId === undefined ? {} : { suiteId }) });
    }
  }
  for (const path of folders)
    if (reader.containsSecret(path)) throw new RailError("invalid-folder");
  return { cases, nextOffset, nextCursor, paths: [...folders].sort() };
}

export async function syncFolderSet(
  store: AppStore,
  projectId: string,
  sourceId: string,
  paths: string[],
  apply: boolean
) {
  const repo = store.repositories.caseAuthoring;
  const previous = (await repo.listFolderSets(projectId)).find(
    (item) => item.sourceId === sourceId
  );
  const existing = new Set(previous?.paths);
  let changes = 0;
  for (const path of paths) if (!existing.delete(path)) changes++;
  changes += existing.size;
  if (changes && apply) {
    const key = JSON.stringify([projectId, sourceId]);
    const old = store.caseFolderSets.get(key);
    try {
      await repo.saveFolderSet(projectId, sourceId, paths);
      store.flushPersistence?.();
    } catch {
      if (old) store.caseFolderSets.set(key, old);
      else store.caseFolderSets.delete(key);
      throw new RailError("save_failed");
    }
  }
  return changes;
}
