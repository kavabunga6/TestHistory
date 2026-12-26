import type { M1Workspace, TestResult } from "./m1Workspace.js";
import { launchOfResult } from "./workspaceRouting.js";

export function mergeLaunchResultDetail(existing: TestResult, detail: TestResult): TestResult {
  const evidence = detail.historyPoints?.some((point) => point.launchId) ? detail : existing;
  // Absence of quarantine in fresh details is authoritative. Only reuse the
  // independently fetched history and permission audit from the previous row.
  const merged: TestResult = {
    ...existing,
    ...detail,
    history: evidence.history,
    ...(evidence.historyPoints !== undefined ? { historyPoints: evidence.historyPoints } : {}),
    ...(evidence.retryAttempts !== undefined ? { retryAttempts: evidence.retryAttempts } : {}),
    ...(existing.historyCompare !== undefined ? { historyCompare: existing.historyCompare } : {})
  };
  if (detail.defectMute === undefined) delete merged.defectMute;
  if (detail.previousStatus === undefined) delete merged.previousStatus;
  return merged;
}

/** Apply an optimistic result update to both the list and its separately loaded detail. */
export function updateWorkspaceResults(
  workspace: M1Workspace,
  update: (result: TestResult) => TestResult
): M1Workspace {
  return {
    ...workspace,
    results: workspace.results.map(update),
    ...(workspace.selectedResultDetail === undefined
      ? {}
      : { selectedResultDetail: update(workspace.selectedResultDetail) })
  };
}

export function findWorkspaceResult(
  workspace: M1Workspace,
  resultId: string,
  launchId?: string
): TestResult | undefined {
  const matches = (result: TestResult) =>
    result.id === resultId && (launchId === undefined || launchOfResult(result) === launchId);
  const detail = workspace.selectedResultDetail;
  return detail && matches(detail) ? detail : workspace.results.find(matches);
}

export function updateLaunchResult(
  workspace: M1Workspace,
  launchId: string,
  resultId: string,
  update: (result: TestResult) => TestResult
) {
  return updateWorkspaceResults(workspace, (result) =>
    result.id === resultId && launchOfResult(result) === launchId ? update(result) : result
  );
}

export function withoutLaunch(workspace: M1Workspace, launchId: string): M1Workspace {
  const next = {
    ...workspace,
    launchItems: workspace.launchItems.filter((launch) => launch.id !== launchId),
    results: workspace.results.filter((result) => launchOfResult(result) !== launchId)
  };
  if (next.selectedResultDetail && launchOfResult(next.selectedResultDetail) === launchId)
    delete next.selectedResultDetail;
  return next;
}

/** A pinned defect can be outside the current search. Only subtract rows in this page. */
export function withoutArchivedDefect(workspace: M1Workspace, defectId: string): M1Workspace {
  const results = workspace.results.filter((item) => item.id !== defectId);
  const removed = workspace.results.length - results.length;
  const next = { ...workspace, results };
  if (next.selectedDefectDetail?.id === defectId) delete next.selectedDefectDetail;
  const page = workspace.defectPage;
  if (page && removed) {
    const total = Math.max(0, page.total - removed);
    const returned = results.length;
    const end = page.offset + returned;
    next.defectPage = {
      ...page,
      total,
      returned,
      hasMore: end < total,
      nextCursor: end < total ? String(end) : null
    };
  }
  return next;
}

export function withoutDefect(
  result: TestResult,
  defectId: string,
  removedAt: string,
  action: "archived" | "result_unlinked"
): TestResult {
  if (result.defect !== defectId && !result.issues.includes(defectId)) return result;
  const next = { ...result, issues: result.issues.filter((issue) => issue !== defectId) };
  if (result.defect === defectId) delete next.defect;
  if (action === "result_unlinked" || result.defect === defectId) {
    next.defectHistory = [
      ...(result.defectHistory ?? []),
      { id: defectId, removedAt, title: result.name }
    ];
  }
  return next;
}
