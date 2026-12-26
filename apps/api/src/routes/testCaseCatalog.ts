import {
  buildTestCaseSummaries,
  getTestCaseIdentity,
  type Launch,
  type TestCaseSummary
} from "@testhistory/domain";
import type { FastifyRequest } from "fastify";
import type { AppStore, TestCaseRecord } from "../store.js";
import { buildHistoryPoints } from "./testCaseHistory.js";
import { automationIds } from "../testManagement/caseContent.js";
import { combinedSummaries } from "./testCaseAutomations.js";
import { authorizeTestCaseReadQuery, findScopedLaunches } from "./testCaseRouteSupport.js";

export type TestCaseListItem = Pick<
  TestCaseSummary,
  | "id"
  | "name"
  | "fullName"
  | "historyIds"
  | "totalResults"
  | "lastStatus"
  | "passRate"
  | "flakyScore"
  | "lastSeenAt"
> & {
  projectId: string;
  identity?: TestCaseSummary["identity"];
  canEdit?: boolean;
  testCase?: TestCaseRecord;
};

// Keep the full payload for older clients that do not request a catalog view.
export function compactTestCaseItem(item: TestCaseListItem) {
  if (!item.testCase) return item;
  const metadata: Partial<TestCaseRecord> = { ...item.testCase };
  delete metadata.historyVersions;
  delete metadata.manualSteps;
  delete metadata.scenario;
  delete metadata.expectedResult;
  delete metadata.precondition;
  delete metadata.description;
  return { ...item, testCase: metadata };
}

function summarizeRecord(record: TestCaseRecord, automation?: TestCaseSummary): TestCaseListItem {
  const metadata = { ...record };
  if (record.manual && record.automationId) metadata.automationIds = automationIds(record);
  delete metadata.caseFiles;
  delete metadata.testRailImport;
  return {
    ...(automation ?? {
      historyIds: [],
      totalResults: 0,
      lastStatus: "unknown" as const,
      passRate: 0,
      flakyScore: 0
    }),
    projectId: record.projectId,
    id: record.id,
    name: record.name,
    testCase: metadata
  };
}

function summarizeAutomation(
  store: AppStore,
  projectId: string,
  summary: TestCaseSummary
): TestCaseListItem {
  const record = store.testCases.get(summary.id);
  if (record?.projectId === projectId) return summarizeRecord(record, summary);
  // An existing foreign record prevents a write under the global primary key.
  return { ...summary, projectId, ...(record ? { canEdit: false } : {}) };
}

// Two projects may import the same identity. Group before aggregating their runs.
export function readTestCaseList(store: AppStore, request: FastifyRequest, projectId?: string) {
  const projectIds = projectId === undefined ? [...store.projects.keys()] : [projectId];
  return readCaseCatalog(
    store,
    projectIds.filter((id) => !authorizeTestCaseReadQuery(store, request, id))
  );
}

// Callers must authorize the projects before reading their catalog.
export function readCaseCatalog(store: AppStore, projectIds: string[]) {
  const groups = new Map<string, { launches: Launch[]; authored: TestCaseRecord[] }>();
  for (const id of projectIds) groups.set(id, { launches: [], authored: [] });
  for (const launch of store.launches.values()) groups.get(launch.projectId)?.launches.push(launch);
  for (const record of store.testCases.values()) {
    if (record.manual || record.editedFields?.length || record.workflowStatus !== "active") {
      groups.get(record.projectId)?.authored.push(record);
    }
  }

  const items: TestCaseListItem[] = [];
  for (const [id, { launches, authored }] of groups) {
    const automated = new Map<string, TestCaseSummary>();
    for (const summary of buildTestCaseSummaries(launches)) {
      const record = store.testCases.get(summary.id);
      if (record?.projectId === id && record.manual) continue;
      automated.set(summary.id, summary);
      items.push(summarizeAutomation(store, id, summary));
    }
    const combined = combinedSummaries(launches, authored);
    for (const record of authored) {
      if (!record.manual && automated.has(record.id)) continue;
      items.push(
        summarizeRecord(
          record,
          combined.get(record.id) ??
            (record.automationId ? automated.get(record.automationId) : undefined)
        )
      );
    }
  }
  return items;
}

export function readTestCase(
  store: AppStore,
  request: FastifyRequest,
  id: string,
  projectId?: string
) {
  const existing = store.testCases.get(id);
  const scope = projectId ?? existing?.projectId;
  const record = existing?.projectId === scope ? existing : undefined;
  const targets = new Set(record?.manual ? automationIds(record) : [id]);
  const projects = scope === undefined ? store.projects.keys() : [scope];

  for (const project of projects) {
    if (authorizeTestCaseReadQuery(store, request, project)) continue;
    // Never mix results for matching automation identities across projects.
    const launches: Launch[] = [];
    for (const launch of targets.size ? findScopedLaunches(store, project) : []) {
      const results = launch.results.filter((item) => targets.has(getTestCaseIdentity(item)));
      if (results.length) launches.push({ ...launch, results });
    }
    const sources = buildTestCaseSummaries(launches);
    const source =
      targets.size > 1 && record ? combinedSummaries(launches, [record]).get(id) : sources[0];
    const summary = record
      ? summarizeRecord(record, source)
      : source && summarizeAutomation(store, project, source);
    if (!summary) continue;
    const automations = record?.manual
      ? [...targets].map((targetId) => {
          const result = sources.find((item) => item.id === targetId);
          const stored = store.testCases.get(targetId);
          const target = stored?.projectId === project && !stored.manual ? stored : undefined;
          return {
            id: targetId,
            name: target?.name ?? result?.name ?? targetId,
            workflowStatus: target?.workflowStatus ?? "active",
            totalResults: result?.totalResults ?? 0,
            lastStatus: result?.lastStatus ?? "unknown",
            passRate: result?.passRate ?? 0,
            ...(result?.lastSeenAt ? { lastSeenAt: result.lastSeenAt } : {}),
            ...(!target && !result ? { unavailable: true } : {})
          };
        })
      : undefined;
    const primary = automations?.[0];
    const automation =
      primary && !primary.unavailable
        ? { id: primary.id, name: primary.name, workflowStatus: primary.workflowStatus }
        : undefined;
    return { summary, history: buildHistoryPoints(launches, targets), automation, automations };
  }
  return undefined;
}

export function linkedManualCases(store: AppStore, projectId: string, id: string) {
  return Array.from(store.testCases.values())
    .filter(
      (record) =>
        record.projectId === projectId && record.manual && automationIds(record).includes(id)
    )
    .map(({ id, name, workflowStatus }) => ({ id, name, workflowStatus }));
}

export function findAutomationTarget(store: AppStore, projectId: string, id: string) {
  const target = store.testCases.get(id);
  if (target?.projectId === projectId && target.manual) return undefined;
  for (const launch of findScopedLaunches(store, projectId).sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt)
  )) {
    for (let index = launch.results.length - 1; index >= 0; index--) {
      const result = launch.results[index]!;
      if (getTestCaseIdentity(result) === id) return result;
    }
  }
  return undefined;
}
