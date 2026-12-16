import {
  buildTestCaseSummaries,
  getTestCaseIdentity,
  type Launch,
  type TestCaseAuthoring,
  type TestCaseSummary
} from "@testhistory/domain";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppStore, TestCaseRecord } from "../store.js";

type Links = Pick<TestCaseAuthoring, "automationId" | "automationIds">;

export function automationIds(record: Links) {
  return record.automationIds ?? (record.automationId ? [record.automationId] : []);
}

// Check every new link in a single pass over project results. Existing links
// can be reordered or removed even after retention has pruned their last run.
export function validAutomationTargets(
  store: AppStore,
  projectId: string,
  patch: Links,
  previous?: Links
) {
  const missing = new Set(automationIds(patch));
  if (previous) for (const id of automationIds(previous)) missing.delete(id);
  if (!missing.size) return true;
  for (const id of missing) {
    const target = store.testCases.get(id);
    if (target?.manual && target.projectId === projectId) return false;
  }
  for (const launch of store.launches.values()) {
    if (launch.projectId !== projectId) continue;
    for (const result of launch.results) {
      missing.delete(getTestCaseIdentity(result));
      if (!missing.size) return true;
    }
  }
  return false;
}

export async function validateAutomationInputs(request: FastifyRequest, reply: FastifyReply) {
  const raw = request.body as Links | undefined;
  const ids = raw?.automationIds;
  if (raw?.automationId !== undefined && typeof raw.automationId !== "string") {
    return reply.code(400).send({ message: "automationId must be a string" });
  }
  if (
    ids !== undefined &&
    (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id.trim()))
  ) {
    return reply.code(400).send({ message: "automationIds must be an array of nonblank IDs" });
  }
}

// Single-link cases reuse their existing automation summary.
export function combinedSummaries(launches: Launch[], records: TestCaseRecord[]) {
  const casesByTarget = new Map<string, string[]>();
  const summaries = new Map<string, TestCaseSummary>();
  for (const record of records) {
    if (!record.manual || (record.automationIds?.length ?? 0) < 2) continue;
    for (const target of automationIds(record)) {
      const cases = casesByTarget.get(target) ?? [];
      cases.push(record.id);
      casesByTarget.set(target, cases);
    }
  }
  if (!casesByTarget.size) return summaries;
  for (const summary of buildTestCaseSummaries(launches, casesByTarget)) {
    summaries.set(summary.id, summary);
  }
  return summaries;
}
