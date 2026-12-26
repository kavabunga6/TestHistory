import { catalogText } from "../i18n/catalogText.js";
import { getJson } from "../apiHttp.js";
import type {
  ApiTestCaseListReadModel,
  ApiTestCaseMetadataReadModel,
  ApiTestCaseSummaryReadModel
} from "../m1WorkspaceApiTypes.js";
import type { CaseProperties } from "../m1WorkspaceTypes.js";
import { caseListUrl } from "../m1WorkspaceCatalog.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import { writeCase } from "../workspaceMutations.js";
import type { CaseView } from "../workspaceRouting.js";

export type CaseRef = { id: string; name: string };
export type BatchAction = "edit" | "move" | "restore" | "archive";
export type BatchChanges = {
  folder?: string;
  priority?: CaseProperties["priority"] | "";
  assignee?: string;
  workflow?: "draft" | "active" | "restore" | "archive";
  addTags?: string[];
  removeTags?: string[];
};
export type BatchReport = {
  changed: number;
  skipped: number;
  failures: Array<CaseRef & { message: string }>;
  remaining: CaseRef[];
};
export type CaseScope = {
  projectId: string;
  caseView: CaseView;
  query: string;
  folder?: string | undefined;
};

export async function collectCases(scope: CaseScope, total: number, signal: AbortSignal) {
  const items = new Map<string, CaseRef>();
  const seen = new Set<string>();
  while (seen.size < total) {
    const url = caseListUrl(scope.projectId, 500, {
      caseView: scope.caseView,
      listPageCursor: String(seen.size),
      listQuery: scope.query,
      caseFolder: scope.folder
    });
    const page = await getJson<ApiTestCaseListReadModel>(url, { signal });
    if (page.page?.total !== total || !page.items.length || page.canWrite === false)
      throw new Error("Case set changed");
    for (const { id, name, canEdit } of page.items) {
      if (seen.has(id)) throw new Error("Case set changed");
      seen.add(id);
      if (canEdit !== false) items.set(id, { id, name });
    }
  }
  return items;
}

// PATCH replaces nested objects and arrays. Read current values for each case
// and submit its own timestamp so concurrent edits cannot be overwritten.
export function makeCasePatch(
  current: ApiTestCaseMetadataReadModel | undefined,
  changes: BatchChanges
) {
  const patch: Record<string, unknown> = {};
  if (changes.workflow) {
    const status =
      changes.workflow === "restore"
        ? (current?.previousWorkflowStatus ?? "active")
        : changes.workflow === "archive"
          ? "archived"
          : changes.workflow;
    if ((current?.workflowStatus ?? "active") !== status) patch.workflowStatus = status;
  }
  const properties = { ...current?.caseProperties };
  if (changes.folder !== undefined) {
    if (changes.folder) properties.section = changes.folder;
    else delete properties.section;
  }
  if (changes.priority !== undefined) {
    if (changes.priority) properties.priority = changes.priority;
    else delete properties.priority;
  }
  if (changes.assignee !== undefined) {
    if (changes.assignee) properties.assignee = changes.assignee;
    else delete properties.assignee;
  }
  if (JSON.stringify(properties) !== JSON.stringify(current?.caseProperties ?? {}))
    patch.caseProperties = properties;
  if (changes.addTags?.length || changes.removeTags?.length) {
    const tags = new Set(current?.tags);
    for (const tag of changes.removeTags ?? []) tags.delete(tag);
    for (const tag of changes.addTags ?? []) tags.add(tag);
    if (JSON.stringify([...tags]) !== JSON.stringify(current?.tags ?? [])) patch.tags = [...tags];
  }
  if (Object.keys(patch).length === 0) return;
  if (current?.updatedAt) patch.expectedUpdatedAt = current.updatedAt;
  return patch;
}

export async function applyCaseBatch(
  projectId: string,
  cases: CaseRef[],
  changes: BatchChanges,
  onProgress: (done: number) => void,
  stop: AbortSignal
): Promise<BatchReport> {
  const report: BatchReport = { changed: 0, skipped: 0, failures: [], remaining: [] };
  let done = 0;
  for (const item of cases) {
    if (stop.aborted) break;
    try {
      const data = await getJson<ApiTestCaseSummaryReadModel>(
        "/api/v1/test-cases/" +
          encodeURIComponent(item.id) +
          "?projectId=" +
          encodeURIComponent(projectId),
        { signal: stop }
      );
      if (stop.aborted) break;
      if (
        data.id !== item.id ||
        data.canEdit === false ||
        (data.testCase && (data.testCase.id !== item.id || data.testCase.projectId !== projectId))
      ) {
        report.failures.push({ ...item, message: catalogText.testCaseCannotBeEdited });
      } else {
        const status = data.testCase?.workflowStatus;
        const archived = status === "archived" || status === "deprecated";
        if (archived !== (changes.workflow === "restore")) {
          report.failures.push({
            ...item,
            message: catalogText.testCaseStatusChangedCheck
          });
        } else {
          const patch = makeCasePatch(data.testCase, changes);
          if (patch) {
            // Let an in-flight write finish before stopping. Do not retry
            // automatically after a lost response.
            await writeCase(projectId, patch, item.id);
            report.changed++;
          } else report.skipped++;
        }
      }
    } catch (error) {
      if (stop.aborted && error instanceof Error && error.name === "AbortError") break;
      report.failures.push({
        ...item,
        message: toUserErrorMessage(error, catalogText.changesCouldNotBeConfirmed)
      });
    }
    onProgress(++done);
  }
  report.remaining = cases.slice(done);
  return report;
}
