import type { TestRailAsset, TestRailExtrasReport } from "@testhistory/contracts";
import type { BaselineCase, TestSuite } from "@testhistory/domain";
import { automationIds } from "../testManagement/caseContent.js";
import type { AppStore, TestCaseRecord } from "../store.js";
import { projectOf } from "./analyze.js";
import { Catalog } from "./catalogAssets.js";
import {
  description,
  importDictionaries,
  nameOf,
  readSuites,
  type Suite
} from "./catalogDictionaries.js";
import { numeric, object, RailError, type Row, type TestRailReader } from "./client.js";
import { checkSource } from "./importBatch.js";
import { recordSkip } from "./importIssues.js";
import { mapSections, mapSuiteNames } from "./mapping.js";
import { checkedText, flag } from "./railFields.js";
import { railTime } from "./readRun.js";

export { importRunCatalogs } from "./runCatalogs.js";

type Targets = { cases: Set<number>; sections: Set<number> };

function displayOrder(row: Row) {
  if (row.display_order == null) return {};
  if (!Number.isSafeInteger(row.display_order)) throw new RailError("invalid_field");
  return { displayOrder: row.display_order };
}

async function sections(
  ctx: Catalog,
  targets: Targets,
  path: string,
  suiteId?: number,
  prefix?: string
) {
  const rows: Row[] = [];
  let bytes = 0;
  for await (const row of ctx.reader.list("get_sections/" + path, "sections")) {
    checkSource(row, ctx.sourceProjectId, suiteId);
    const id = numeric(row.id);
    if (targets.sections.has(id)) throw new RailError("duplicate");
    const suite = suiteId ?? (row.suite_id == null ? undefined : numeric(row.suite_id));
    const data = {
      id,
      name: nameOf(ctx, row.name),
      parent_id: row.parent_id == null ? null : numeric(row.parent_id),
      ...(suite ? { suiteId: suite } : {}),
      ...description(ctx, row),
      ...displayOrder(row)
    };
    bytes += Buffer.byteLength(JSON.stringify(data));
    if (bytes > 32 * 1024 * 1024 || rows.length + targets.sections.size >= 50000)
      throw new RailError("row-limit");
    rows.push(data);
  }
  const paths = mapSections(rows, prefix);
  for (let offset = 0; offset < rows.length; offset += 250) {
    const assets = rows.slice(offset, offset + 250).map((row) => {
      const id = numeric(row.id);
      return ctx.asset(
        "section",
        id,
        { ...row, path: paths.get(id) },
        row.suiteId ? ctx.sourceId + "-SU" + row.suiteId : undefined
      );
    });
    await ctx.save(ctx.report.sections, assets);
    for (const entry of assets) targets.sections.add(Number(entry.sourceKey));
  }
  return paths;
}

function caseData(ctx: Catalog, record: TestCaseRecord, row: Row, suiteId?: number) {
  const source = record.testRailImport!;
  const data: Row = { caseId: source.caseId, sectionId: source.sectionId, ...displayOrder(row) };
  if (suiteId ?? source.suiteId) data.suiteId = suiteId ?? source.suiteId;
  for (const [key, dest] of [
    ["type_id", "typeId"],
    ["priority_id", "priorityId"],
    ["status_id", "statusId"],
    ["milestone_id", "milestoneId"],
    ["template_id", "templateId"],
    ["created_by", "createdBy"],
    ["updated_by", "updatedBy"],
    ["assignedto_id", "assignedTo"]
  ] as const)
    if (row[key] != null) data[dest] = numeric(row[key]);
  for (const key of ["refs", "estimate", "estimate_forecast"])
    if (row[key] != null) data[key] = checkedText(ctx.reader, row[key], 50000, "invalid_field");
  if (row.created_on != null) data.createdAt = railTime(row.created_on);
  if (row.updated_on != null) data.updatedAt = railTime(row.updated_on);
  if (row.labels != null) {
    if (!Array.isArray(row.labels) || row.labels.length > 1000)
      throw new RailError("invalid_field");
    data.labels = row.labels
      .map((value) => {
        const label = object(value);
        return { id: numeric(label.id), title: nameOf(ctx, label.title) };
      })
      .sort((a, b) => a.id - b.id);
  }
  return ctx.asset("caseMetadata", source.caseId, data, record.id);
}

function freeze(row: TestCaseRecord): BaselineCase {
  if (row.updatedAt !== row.testRailImport?.updatedAt) throw new RailError("local_changes");
  const links = automationIds(row);
  const item: BaselineCase = { id: row.id, name: row.name };
  if (links[0]) item.automationId = links[0];
  if (links.length > 1) item.automationIds = links;
  for (const key of [
    "manualSteps",
    "precondition",
    "caseProperties",
    "caseFiles",
    "scenario",
    "expectedResult",
    "description",
    "customFields",
    "updatedAt"
  ] as const)
    if (row[key] !== undefined) Object.assign(item, { [key]: row[key] });
  return item;
}

async function importSuite(
  ctx: Catalog,
  targets: Targets,
  path: string,
  suite: Suite | undefined,
  prefix: string | undefined,
  master?: string
) {
  const { store, projectId, sourceId, sourceProjectId, report } = ctx;
  const paths = await sections(ctx, targets, path, suite?.id, prefix);
  const pending: TestRailAsset[] = [];
  const linked = new Map<number, TestCaseRecord>();
  let bytes = 0;
  for await (const row of ctx.reader.list("get_cases/" + path, "cases")) {
    ctx.active();
    try {
      const caseId = numeric(row.id);
      checkSource(row, sourceProjectId, suite?.id);
      if (flag(row.is_deleted ?? false)) {
        recordSkip(report, { caseId, reason: "deleted" });
        continue;
      }
      if (targets.cases.has(caseId)) throw new RailError("duplicate");
      const key = sourceId + "-C" + caseId;
      const item = store.testCases.get(key);
      const ref = item?.testRailImport;
      if (
        !item?.manual ||
        item.id !== key ||
        item.projectId !== projectId ||
        ref?.caseId !== caseId ||
        ref.sourceProjectId !== sourceProjectId
      )
        throw new RailError("missing_case");
      const suiteId = suite?.id ?? (row.suite_id == null ? undefined : numeric(row.suite_id));
      if (
        (ref.suiteId != null && suiteId != null && ref.suiteId !== suiteId) ||
        ref.sectionId !== numeric(row.section_id) ||
        !paths.has(ref.sectionId)
      )
        throw new RailError("project_mismatch");
      linked.set(caseId, item);
      targets.cases.add(caseId);
      const asset = caseData(ctx, item, row, suiteId);
      bytes += Buffer.byteLength(JSON.stringify(asset));
      pending.push(asset);
      if (pending.length >= 250 || bytes >= 4 * 1024 * 1024) {
        await ctx.save(report.caseMetadata, pending);
        pending.length = 0;
        bytes = 0;
      }
    } catch (error) {
      ctx.problem(error, Number.isSafeInteger(row.id) ? { caseId: Number(row.id) } : {});
    }
  }
  await ctx.save(report.caseMetadata, pending);
  if (!suite) return;
  const records = [...linked].sort(([a], [b]) => a - b).map(([, row]) => row);
  const repo = store.repositories.testInventory;
  const item: TestSuite = {
    id: sourceId + "-SU" + suite.id,
    projectId,
    name: suite.name,
    createdAt: new Date().toISOString(),
    caseIds: records.map((row) => row.id)
  };
  await ctx.inventory(
    report.suites,
    "suite",
    suite.id,
    suite.data,
    item,
    await repo.findSuite(projectId, item.id)
  );
  if (suite.baseline) {
    const id = sourceId + "-B" + suite.id;
    let size = 0;
    const cases = records.map((record) => {
      const value = freeze(record);
      size += Buffer.byteLength(JSON.stringify(value));
      if (size > 16 * 1024 * 1024) throw new RailError("import_limit");
      return value;
    });
    const previous = await repo.findBaseline(projectId, id);
    // An incomplete master response must not re-parent a frozen baseline.
    const suiteId = master ?? previous?.suiteId ?? item.id;
    await ctx.inventory(
      report.baselines,
      "baseline",
      suite.id,
      { ...suite.data, parentSuiteId: suiteId },
      { id, projectId, name: suite.name, createdAt: item.createdAt, suiteId, cases },
      previous
    );
  }
  return item.id;
}

type CatalogCursor = { caseIds: number[]; sectionIds: number[]; index: number; master?: string };

export async function importCatalogs(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  sourceProjectId: number,
  mode: "preview" | "apply",
  report: TestRailExtrasReport,
  cursor?: CatalogCursor
): Promise<{ caseIds: number[]; sectionIds: number[]; nextIndex?: number; master?: string }> {
  const project = projectOf(reader, await reader.single("get_project", sourceProjectId));
  const ctx = new Catalog(store, projectId, reader, sourceProjectId, mode, report);
  const targets: Targets = {
    cases: new Set(cursor?.caseIds),
    sections: new Set(cursor?.sectionIds)
  };
  if (!cursor) await importDictionaries(ctx);
  let nextIndex: number | undefined;
  let master = cursor?.master;
  let suites: Suite[] = [];
  try {
    suites = await readSuites(ctx);
  } catch (error) {
    ctx.problem(error);
  }
  if (project.suiteMode === 1) {
    if (cursor) throw new RailError("source_changed");
    // Older single-repository installations expose cases/sections without a
    // suite list. Preserve those IDs even when there is no native suite ID.
    try {
      if (suites.length > 1) throw new RailError("invalid_suite");
      await importSuite(ctx, targets, String(sourceProjectId), suites[0], undefined);
    } catch (error) {
      ctx.problem(error);
    }
  } else {
    const prefixes = mapSuiteNames(suites.map(({ id, name }) => ({ id, name })));
    // Persist the target IDs at suite boundaries. Independent API pages may
    // arrive in a different order, so use the same master-first ID sort on
    // every resume. Never replay the global dictionaries on continuation.
    const start = cursor?.index ?? 0;
    if (cursor && (start < 1 || start >= suites.length)) throw new RailError("source_changed");
    const end = Math.min(start + 5, suites.length);
    if (end < suites.length) nextIndex = end;
    for (const suite of suites.slice(start, end)) {
      try {
        const path = sourceProjectId + "&suite_id=" + suite.id;
        const id = await importSuite(ctx, targets, path, suite, prefixes.get(suite.id), master);
        if (suite.master && project.suiteMode === 2) master = id;
      } catch (error) {
        ctx.problem(error, { suiteId: suite.id });
      }
    }
  }
  return {
    caseIds: [...targets.cases].sort((a, b) => a - b),
    sectionIds: [...targets.sections].sort((a, b) => a - b),
    ...(nextIndex === undefined ? {} : { nextIndex, ...(master ? { master } : {}) })
  };
}
