import { isDeepStrictEqual } from "node:util";
import type {
  TestRailCaseAuthoring,
  TestRailAuthoringImportReport as Report
} from "@testhistory/contracts";
import { saveTestCase } from "../testManagement/casePersistence.js";
import { currentCaseForWrite } from "../testManagement/caseRecovery.js";
import { caseContentError } from "../testManagement/caseContent.js";
import { serializeWrites } from "../serializeWrites.js";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore, TestCaseRecord } from "../store.js";
import {
  numeric,
  railBase,
  railSourceId,
  RailError,
  type TestRailReader,
  type Row
} from "./client.js";
import { checkSource, readCaseBatch } from "./importBatch.js";
import { caseFingerprint, type ImportOptions } from "./importCases.js";
import { railFieldValue } from "./railFields.js";
import { authoringCatalog, checkReader, scenarioKey, type Catalog } from "./authoringCatalog.js";
import { recordIssue } from "./importIssues.js";
import { matchGroups, rebaseGroups } from "./authoringSteps.js";

function resolveTemplate(
  row: Row,
  catalog: Catalog,
  sourceId: string,
  previous?: TestRailCaseAuthoring
) {
  if (!Object.hasOwn(row, "template_id")) return previous?.template;
  if (row.template_id == null) return;
  const templateId = numeric(row.template_id);
  const template = catalog.templates.get(templateId);
  if (!template)
    throw new RailError(
      catalog.conflicts.has(sourceId + "-T" + templateId) ? "local_changes" : "missing_template"
    );
  return { id: template.id, templateId, name: template.name };
}

function mapFields(
  reader: TestRailReader,
  row: Row,
  current: TestCaseRecord,
  catalog: Catalog,
  templateId: number | undefined,
  report: Report
) {
  const { caseId, authoring } = current.testRailImport!;
  const known = catalog.fields;
  const customFields = { ...current.customFields };
  const fields: TestRailCaseAuthoring["fields"] = [];
  // Release previous keys together so that two fields can swap labels. Never
  // clear a value when the source omitted the corresponding definition or key.
  for (const previous of authoring?.fields ?? []) {
    const field = known.get(previous.fieldId);
    if (!field?.key || !Object.hasOwn(row, field.systemName)) {
      fields.push(previous);
      recordIssue(report, { caseId, fieldId: previous.fieldId, reason: "missing_field" });
    } else delete customFields[previous.key];
  }
  const occupied = new Set(
    Object.keys(customFields).map((k) => k.trim().normalize().toLowerCase())
  );
  for (const [key, value] of Object.entries(row)) {
    if (
      key.startsWith("custom_") &&
      !scenarioKey(key) &&
      !catalog.types.has(key) &&
      value != null &&
      value !== ""
    ) {
      recordIssue(report, { caseId, reason: "missing_field" });
      break;
    }
  }
  for (const field of known.values()) {
    const { systemName, key, fieldId, id, typeId, templateIds } = field;
    if (!Object.hasOwn(row, systemName) || (templateIds && !templateIds.includes(templateId ?? 0)))
      continue;
    const value = row[systemName];
    if (!key) {
      if (
        !scenarioKey(systemName) &&
        typeId !== 10 &&
        typeId !== 13 &&
        value != null &&
        value !== ""
      )
        recordIssue(report, { caseId, fieldId, reason: "unsupported_field" });
      continue;
    }
    const display = railFieldValue(reader, field, value);
    if (display === undefined) continue;
    const normalized = key.normalize().toLowerCase();
    if (occupied.has(normalized)) throw new RailError("local_changes");
    if (occupied.size >= 100) throw new RailError("field_limit");
    occupied.add(normalized);
    customFields[key] = display;
    // Keep distinct options with identical labels distinguishable in revisions.
    if (typeId === 6 || typeId === 12) {
      const selected = new Set((Array.isArray(value) ? value : [value]).map(Number));
      const optionIds = field.options!.filter((o) => selected.has(o.id)).map((o) => o.id);
      fields.push({ id, fieldId, key, optionIds });
    } else fields.push({ id, fieldId, key });
  }
  fields.sort((a, b) => a.fieldId - b.fieldId);
  return { fields, customFields };
}

function linkCase(
  reader: TestRailReader,
  row: Row,
  current: TestCaseRecord,
  catalog: Catalog,
  sourceId: string,
  report: Report
) {
  const last = current.testRailImport!;
  const previous = last.authoring;
  const template = resolveTemplate(row, catalog, sourceId, previous);
  const { fields, customFields } = mapFields(
    reader,
    row,
    current,
    catalog,
    template?.templateId,
    report
  );
  const { links, manualSteps } = matchGroups(row, last.caseId, catalog, sourceId);
  const files = rebaseGroups(current, links, manualSteps, catalog);
  const authoring: TestRailCaseAuthoring = {
    ...(template ? { template } : {}),
    fields,
    sharedSteps: links
  };
  if (!previous && !template && !fields.length && !links.length) return;
  if (
    !files &&
    isDeepStrictEqual(previous, authoring) &&
    isDeepStrictEqual(current.customFields, customFields)
  )
    return;
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
  const testRailImport = { ...last, updatedAt, authoring };
  const record = { ...current, customFields, updatedAt, testRailImport };
  if (files) {
    record.manualSteps = manualSteps;
    record.scenario = manualSteps.map((step) => step.action).join("\n");
    testRailImport.digest = caseFingerprint(last, record, last.fileDigests, files);
  }
  if (caseContentError(record)) throw new RailError("invalid_case");
  return { record, files };
}

export async function importAuthoring(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  { sourceProjectId, mode, limit = 100, offset = 0, cursor }: ImportOptions,
  actorId: string,
  log: WarningLogger,
  skipUnavailableCatalog = false
): Promise<Report> {
  const base = railBase(reader.connection);
  if (reader.containsSecret(base)) throw new RailError("invalid-url");
  const sourceId = railSourceId(projectId, base, sourceProjectId);
  const { cases, nextOffset, nextCursor } = await readCaseBatch(
    reader,
    sourceProjectId,
    offset,
    limit,
    cursor,
    false
  );
  const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
  const report: Report = {
    mode,
    status: "complete",
    processed: 0,
    fields: counts(),
    templates: counts(),
    sharedSteps: counts(),
    cases: counts(),
    missingCases: 0,
    conflicts: 0,
    failed: 0,
    skipped: 0,
    issues: []
  };
  checkReader(reader);
  let catalog: Catalog;
  try {
    catalog = await authoringCatalog(
      store,
      reader,
      projectId,
      sourceProjectId,
      sourceId,
      actorId,
      report,
      offset === 0,
      new Set(cases.flatMap(({ row }) => (typeof row.id === "number" ? [row.id] : [])))
    );
  } catch (error) {
    // Both catalog rejection paths replace the entire set of batch issues.
    delete report.omitted;
    // Older Server installations may omit one of the case catalog endpoints.
    // This does not prevent importing linked runs and results in a full move.
    if (
      skipUnavailableCatalog &&
      error instanceof RailError &&
      ["http-400", "http-403", "http-404"].includes(error.reason)
    ) {
      const unavailable: Report = { ...report, failed: 0, issues: [] };
      recordIssue(unavailable, { reason: "authoring_unavailable" }, "failed");
      return unavailable;
    }
    if (
      !(error instanceof RailError) ||
      ![
        "invalid_field",
        "invalid_field_value",
        "invalid_template",
        "invalid_shared_step",
        "invalid-step",
        "catalog_changed",
        "import_limit",
        "save_failed",
        "local_changes",
        "project_mismatch"
      ].includes(error.reason)
    )
      throw error;
    const rejected: Report = {
      ...report,
      fields: counts(),
      templates: counts(),
      sharedSteps: counts(),
      failed: 0,
      conflicts: 0,
      issues: []
    };
    recordIssue(
      rejected,
      { reason: error.reason },
      error.reason === "local_changes" ? "conflicts" : "failed"
    );
    return rejected;
  }
  if (nextOffset !== undefined) report.nextOffset = nextOffset;
  if (nextCursor) report.nextCursor = nextCursor;
  for (const { row, suiteId, duplicate } of cases) {
    checkReader(reader);
    let caseId: number | undefined;
    try {
      caseId = numeric(row.id);
      checkSource(row, sourceProjectId, suiteId);
      if (duplicate || row.is_deleted === true || row.is_deleted === 1) {
        recordIssue(report, { caseId, reason: duplicate ? "duplicate" : "deleted" }, "skipped");
        continue;
      }
      if (row.is_deleted != null && row.is_deleted !== 0 && row.is_deleted !== false)
        throw new RailError("invalid_case");
      const id = sourceId + "-C" + caseId;
      await serializeWrites(store.testCases, [id], async () => {
        const current = await currentCaseForWrite(store, id);
        checkReader(reader);
        const last = current?.testRailImport;
        if (!current) {
          report.missingCases++;
          recordIssue(report, { caseId: numeric(row.id), reason: "missing_case" }, "skipped");
          return;
        }
        if (
          !current.manual ||
          current.projectId !== projectId ||
          !last ||
          last.caseId !== caseId ||
          last.sourceProjectId !== sourceProjectId ||
          last.updatedAt !== current.updatedAt
        )
          throw new RailError("local_changes");
        const change = linkCase(reader, row, current, catalog, sourceId, report);
        if (!change) {
          report.cases.unchanged++;
          return;
        }
        if (mode === "apply") {
          checkReader(reader);
          const failure = await saveTestCase(
            store,
            change.record,
            change.files,
            log,
            actorId,
            current
          );
          if (failure) throw new RailError("save_failed");
        }
        report.cases.updated++;
      });
    } catch (error) {
      const reason = error instanceof RailError ? error.reason : "save_failed";
      if (["deadline", "request-limit", "http-429", "http-401"].includes(reason)) throw error;
      const conflict = ["local_changes", "ambiguous_step", "scenario_changed"].includes(reason);
      recordIssue(
        report,
        { ...(caseId === undefined ? {} : { caseId }), reason },
        conflict ? "conflicts" : "failed"
      );
    } finally {
      report.processed++;
    }
  }
  return report;
}
