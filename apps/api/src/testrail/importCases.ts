import { createHash } from "node:crypto";
import type { TestRailCaseImportReport, TestRailCaseCursor } from "@testhistory/contracts";
import type { CaseFileInput } from "../testManagement/caseFiles.js";
import { saveTestCase } from "../testManagement/casePersistence.js";
import { currentCaseForWrite } from "../testManagement/caseRecovery.js";
import { caseContentError } from "../testManagement/caseContent.js";
import { serializeWrites } from "../serializeWrites.js";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore, TestCaseRecord } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import {
  numeric,
  object,
  railBase,
  railSourceId,
  RailError,
  type Row,
  type TestRailReader
} from "./client.js";
import { readCaseAttachments } from "./attachments.js";
import { recordIssue, recordSkip } from "./importIssues.js";
import {
  checkSource,
  readCaseBatch,
  readScenarioFields,
  syncFolderSet,
  type CaseInput
} from "./importBatch.js";
import { mapScenario, scenarioField, sharedStepIds, withScenarioFields } from "./mapping.js";
import { retainAuthoring } from "./authoringSteps.js";

export type ImportOptions = {
  sourceProjectId: number;
  mode: "apply" | "preview";
  offset?: number;
  limit?: number;
  cursor?: TestRailCaseCursor;
};

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Keep the original importer fingerprint and key order across JSONB round trips.
// Field values and template links are synchronized independently of the scenario.
export function caseFingerprint(
  {
    sourceProjectId,
    caseId,
    sectionId,
    suiteId
  }: Pick<
    NonNullable<TestCaseRecord["testRailImport"]>,
    "sourceProjectId" | "caseId" | "sectionId" | "suiteId"
  >,
  {
    name,
    caseProperties,
    precondition,
    expectedResult,
    manualSteps,
    scenario
  }: Pick<
    TestCaseRecord,
    "name" | "caseProperties" | "precondition" | "expectedResult" | "manualSteps" | "scenario"
  >,
  fileDigests: string[],
  files: readonly { stepIndex?: number }[]
) {
  const source = { sourceProjectId, caseId, sectionId, suiteId };
  const fields = {
    name,
    caseProperties: { section: caseProperties?.section, template: caseProperties?.template },
    precondition,
    expectedResult,
    manualSteps: manualSteps?.map(({ action, expected }) => ({ action, expected })),
    scenario
  };
  return digest([source, fields, fileDigests, files.map((file) => file.stepIndex)]);
}

function checkActive(reader: TestRailReader) {
  if (reader.signal.aborted) throw new RailError("deadline");
}

type StepCache = { groups: Map<number, { value: Row; size: number }>; bytes: number };

async function loadSteps(reader: TestRailReader, projectId: number, row: Row, cache: StepCache) {
  const shared = new Map<number, Row>();
  let total = 0;
  for (const id of sharedStepIds(row)) {
    let entry = cache.groups.get(id);
    if (!entry) {
      const group = await reader.single("get_shared_step", id);
      checkSource(group, projectId);
      const steps = scenarioField(withScenarioFields(group, new Map()), "steps_separated");
      if (!Array.isArray(steps) || !steps.length || steps.length > 500)
        throw new RailError("missing-shared-step");
      const value = {
        id,
        custom_steps_separated: steps.map((item) => {
          const { content, expected, additional_info, refs } = object(item);
          if (
            [content, expected, additional_info, refs].some(
              (field) => field != null && typeof field !== "string"
            )
          )
            throw new RailError("invalid-step");
          return { content, expected, additional_info, refs };
        })
      };
      const size = Buffer.byteLength(JSON.stringify(value));
      entry = { value, size };
      if (cache.bytes + size <= 4 * 1024 * 1024) {
        cache.bytes += size;
        cache.groups.set(id, entry);
      }
    }
    total += entry.size;
    if (total > 16 * 1024 * 1024) throw new RailError("scenario-too-long");
    shared.set(id, entry.value);
  }
  return shared;
}

async function prepare(
  reader: TestRailReader,
  sourceProjectId: number,
  caseId: number,
  { row, sections, suiteId }: CaseInput,
  cache: StepCache
) {
  checkSource(row, sourceProjectId, suiteId);
  if (
    typeof row.title !== "string" ||
    !row.title.trim() ||
    row.title.length > 500 ||
    (row.is_deleted != null && row.is_deleted !== false && row.is_deleted !== 0)
  )
    throw new RailError("invalid_case");
  const sectionId = numeric(row.section_id);
  const section = sections.get(sectionId);
  if (!section) throw new RailError("invalid_section");
  const shared = await loadSteps(reader, sourceProjectId, row, cache);
  const { template, attachmentSteps, attachmentIds, ...content } = mapScenario(row, shared);
  const fields = { name: row.title.trim(), caseProperties: { section, template }, ...content };
  if (
    caseContentError(fields) ||
    reader.containsSecret(fields.name) ||
    [
      content.expectedResult,
      content.precondition,
      content.scenario,
      ...(content.manualSteps ?? []).map((step) => step.expected)
    ].some((value) => value && reader.containsSecret(value))
  )
    throw new RailError("invalid_case");
  const files = await readCaseAttachments(
    reader,
    caseId,
    attachmentSteps,
    true,
    sourceProjectId,
    attachmentIds
  );
  const fileDigests = files.map((file) => {
    if (!file.bytes) throw new RailError("invalid-attachment");
    const sha = createHash("sha256").update(file.bytes).digest("hex");
    return digest([file.sourceId, file.name, file.mediaType, sha]);
  });
  const suite = suiteId ?? (row.suite_id == null ? undefined : numeric(row.suite_id));
  const source = {
    sourceProjectId,
    caseId,
    sectionId,
    ...(suite !== undefined ? { suiteId: suite } : {})
  };
  const fingerprint = caseFingerprint(source, fields, fileDigests, files);
  return { fields, files, metadata: { ...source, digest: fingerprint, fileDigests } };
}

type Prepared = Awaited<ReturnType<typeof prepare>>;

function fileInputs(current: TestCaseRecord | undefined, prepared: Prepared): CaseFileInput[] {
  return prepared.files.map(({ name, mediaType, stepIndex, bytes }, index) => {
    const step = stepIndex === undefined ? {} : { stepIndex };
    const position =
      current?.testRailImport?.fileDigests.indexOf(prepared.metadata.fileDigests[index]!) ?? -1;
    const previous = current?.caseFiles?.[position];
    if (previous) return { id: previous.id, ...step };
    return { name, mediaType, base64: bytes!.toString("base64"), ...step };
  });
}

export async function importCases(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  { sourceProjectId, mode, offset = 0, limit = 50, cursor }: ImportOptions,
  actorId: string,
  log: WarningLogger,
  projectCase?: (record: TestCaseRecord) => void
): Promise<TestRailCaseImportReport> {
  const base = railBase(reader.connection);
  if (reader.containsSecret(base)) throw new RailError("invalid-url");
  const sourceId = railSourceId(projectId, base, sourceProjectId);
  const report: TestRailCaseImportReport = {
    mode,
    status: "complete",
    processed: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    conflicts: 0,
    skipped: 0,
    files: 0,
    issues: []
  };
  let batch;
  try {
    batch = await readCaseBatch(reader, sourceProjectId, offset, limit, cursor);
  } catch (error) {
    if (
      error instanceof RailError &&
      [
        "invalid-folder",
        "folder-too-long",
        "project_mismatch",
        "pagination",
        "row-limit",
        "oversized-page"
      ].includes(error.reason)
    )
      return { ...report, status: "partial", issues: [{ reason: error.reason }] };
    throw error;
  }
  checkActive(reader);
  const { cases, nextOffset, nextCursor, paths } = batch;
  const fields = await readScenarioFields(reader, cases);
  checkActive(reader);
  if (nextOffset !== undefined) report.nextOffset = nextOffset;
  if (nextCursor) report.nextCursor = nextCursor;
  if (offset === 0)
    report.folders = await syncFolderSet(store, projectId, sourceId, paths, mode === "apply");
  const cache: StepCache = { groups: new Map(), bytes: 0 };
  for (const item of cases) {
    checkActive(reader);
    let caseId: number | undefined;
    try {
      caseId = numeric(item.row.id);
      if (item.duplicate || item.row.is_deleted === 1 || item.row.is_deleted === true) {
        recordSkip(report, { caseId, reason: item.duplicate ? "duplicate" : "deleted" });
        continue;
      }
      const key = "C" + caseId;
      const id = sourceId + "-" + key;
      const prepared = await prepare(
        reader,
        sourceProjectId,
        caseId,
        { ...item, row: withScenarioFields(item.row, fields) },
        cache
      );
      // Downloads happen outside the case lock. Re-read the current local version
      // under the same lock used by PATCH and launch synchronization.
      await serializeWrites(store.testCases, [id], async () => {
        const current = await currentCaseForWrite(store, id);
        checkActive(reader);
        const last = current?.testRailImport;
        if (
          current &&
          (!current.manual ||
            current.projectId !== projectId ||
            !last ||
            last.updatedAt !== current.updatedAt ||
            last.caseId !== caseId ||
            last.sourceProjectId !== sourceProjectId)
        ) {
          throw new RailError("local_changes");
        }
        if (last?.digest === prepared.metadata.digest) {
          report.unchanged++;
        } else {
          if (mode === "apply" || projectCase) {
            const updatedAt = new Date(
              Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)
            ).toISOString();
            const record: TestCaseRecord = {
              ...newTestCaseRecord(projectId, id, prepared.fields, updatedAt),
              ...prepared.fields,
              ...(current
                ? { createdAt: current.createdAt, caseFiles: current.caseFiles ?? [] }
                : {}),
              manual: true,
              testKeys: [key],
              customFields: { ...current?.customFields, "TestRail ID": key },
              links: [
                {
                  name: "TestRail " + key,
                  url: base.replace("?/api/v2/", "?/cases/view/") + caseId
                }
              ],
              testRailImport: { ...prepared.metadata, updatedAt }
            };
            if (current) retainAuthoring(current, record);
            if (mode === "preview") {
              // Only metadata is needed by the next phases. Never retain binary
              // content, credentials, or a request-scoped reader between batches.
              record.caseFiles = prepared.files.map(
                ({ sourceId: id, name, size, mediaType, stepIndex }) => ({
                  id,
                  name,
                  size,
                  mediaType,
                  ...(stepIndex === undefined ? {} : { stepIndex })
                })
              );
              projectCase!(record);
            } else {
              const error = await saveTestCase(
                store,
                record,
                fileInputs(current, prepared),
                log,
                actorId,
                current
              );
              if (error) throw new RailError("save_failed");
            }
          }
          if (current) report.updated++;
          else report.created++;
        }
        report.files += prepared.files.length;
      });
    } catch (error) {
      const reason = error instanceof RailError ? error.reason : "save_failed";
      if (
        ["deadline", "request-limit", "http-429", "http-401", "projection_limit"].includes(reason)
      )
        throw error;
      recordIssue(
        report,
        { ...(caseId === undefined ? {} : { caseId }), reason },
        reason === "local_changes" ? "conflicts" : "failed"
      );
    } finally {
      report.processed++;
    }
  }
  return report;
}
