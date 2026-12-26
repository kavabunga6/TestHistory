import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { caseObjectKey, saveLocalCase } from "./caseObjectStorage.js";
import type { CaseRevision } from "@testhistory/domain";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore, TestCaseRecord } from "../store.js";
import { toPersistentTestCase } from "../storeMappers.js";
import { prepareFiles, type CaseFileInput } from "./caseFiles.js";
import { confirmCaseCommit, recoverCaseReads } from "./caseRecovery.js";

function snapshot(record: TestCaseRecord) {
  const omit = new Set([
    "historyVersions",
    "testRailImport",
    "createdAt",
    "updatedAt",
    "id",
    "projectId",
    "manual",
    "editedFields",
    "previousWorkflowStatus"
  ]);
  return structuredClone({
    ...Object.fromEntries(
      Object.entries(record).filter(([field, value]) => !omit.has(field) && value !== undefined)
    ),
    ...(record.testRailImport?.authoring
      ? { testRailAuthoring: record.testRailImport.authoring }
      : {})
  }) as Record<string, unknown>;
}

async function collectCaseRevisions(
  store: AppStore,
  record: TestCaseRecord,
  actorId: string,
  previous?: TestCaseRecord
) {
  const before = previous ? snapshot(previous) : {};
  const after = snapshot(record);
  const fields = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter(
    (key) => !isDeepStrictEqual(before[key], after[key])
  );
  if (!fields.length) return [];
  const common = { projectId: record.projectId, testCaseId: record.id };
  const items: CaseRevision[] = [];
  if (previous) {
    // Cases imported before their first edit have no authoring history yet.
    const repo = store.repositories.caseAuthoring;
    if (!(await repo.hasRevisions(record.projectId, record.id)))
      items.push({
        ...common,
        id: randomUUID(),
        action: "initial",
        actorId: "system",
        createdAt: previous.updatedAt,
        fields: [],
        snapshot: before
      });
  }
  const archived = (r: TestCaseRecord) =>
    r.workflowStatus === "archived" || r.workflowStatus === "deprecated";
  const action = !previous
    ? "created"
    : !archived(previous) && archived(record)
      ? "archived"
      : archived(previous) && !archived(record)
        ? "restored"
        : "edited";
  items.push({
    ...common,
    id: randomUUID(),
    action,
    actorId,
    createdAt: record.updatedAt,
    fields,
    snapshot: after
  });
  return items;
}

export async function saveTestCase(
  store: AppStore,
  record: TestCaseRecord,
  input: CaseFileInput[] | undefined,
  log: WarningLogger,
  actorId: string,
  previousCase?: TestCaseRecord
) {
  if (
    previousCase &&
    (previousCase.id !== record.id || previousCase.projectId !== record.projectId)
  ) {
    throw new Error("Cannot replace files from a different test case");
  }
  // An import can rebuild the draft from scratch. Only the committed version
  // owns existing IDs, including the ones to detach after a successful save.
  const currentFiles = previousCase?.caseFiles;
  if (input === undefined && currentFiles) {
    const previous = previousCase?.manualSteps;
    for (const { stepIndex } of currentFiles) {
      if (stepIndex === undefined) continue;
      const before = previous?.[stepIndex];
      const after = record.manualSteps?.[stepIndex];
      if (!after || before?.action !== after.action || before.expected !== after.expected) {
        return "Include caseFiles with updated stepIndex values when changing steps with files";
      }
    }
    record.caseFiles = currentFiles;
  } else if (input === undefined) {
    delete record.caseFiles;
  }
  const plan =
    input === undefined ? undefined : prepareFiles(input, record.manualSteps, currentFiles ?? []);
  if (typeof plan === "string") return plan;
  if (plan) record.caseFiles = plan.files;
  const revisions = await collectCaseRevisions(store, record, actorId, previousCase);

  if (store.driver === "postgres") {
    const persistent = toPersistentTestCase(record);
    let submitted = false;
    try {
      await store.transaction(async ({ testCases, caseAuthoring }) => {
        // A null expectation is insert-only. A stale importer cannot replace a
        // case edited on another API instance, even with the same external ID.
        if (record.testRailImport)
          await testCases.save(persistent, previousCase?.updatedAt ?? null);
        else await testCases.save(persistent);
        if (plan) {
          if (!testCases.files) throw new Error("Missing test case file repository");
          await testCases.files.replace(record.projectId, record.id, plan.files, plan.bodies);
        }
        await caseAuthoring.appendRevisions(revisions);
        submitted = true;
      });
    } catch {
      if (submitted && (await confirmCaseCommit(store, record, revisions.at(-1)?.id))) return;
      throw new Error("Cannot save test case and revision");
    }
    store.testCases.set(record.id, record);
  } else {
    await saveLocalCase(store, record, revisions, plan, log);
  }
  return undefined;
}

export async function readCaseFile(
  store: AppStore,
  projectId: string,
  testCaseId: string,
  fileId: string
) {
  if (store.unconfirmedCaseProjects.has(testCaseId)) {
    await recoverCaseReads(store, projectId, testCaseId);
  }
  const record = store.testCases.get(testCaseId);
  if (record?.projectId !== projectId) return;
  const file = record.caseFiles?.find((item) => item.id === fileId);
  if (!file) return;
  let data: Uint8Array | undefined;
  if (store.driver === "postgres") {
    data = await store.repositories.testCases.files?.read(projectId, testCaseId, fileId);
  } else {
    const object = await store.artifactObjects.getObject(caseObjectKey(fileId));
    if (object && createHash("sha256").update(object.body).digest("hex") === object.sha256) {
      data = object.body;
    }
  }
  return { file, data };
}
