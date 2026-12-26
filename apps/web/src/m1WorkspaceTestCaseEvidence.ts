import { WorkspaceReader } from "./workspaceReader.js";
import type {
  ApiResultDetailsReadModel,
  ApiTestCaseHistoryPageReadModel,
  ApiTestCaseHistoryPointReadModel,
  ApiTestCaseSummaryReadModel
} from "./m1WorkspaceApiTypes.js";
import {
  loadTestCaseHistoryRead,
  resultCaseId,
  workspaceInitialHistoryLimit
} from "./m1WorkspaceHistoryReads.js";

export async function loadSelectedResultHistory(
  projectId: string,
  result: ApiResultDetailsReadModel,
  firstPage?: ApiTestCaseHistoryPageReadModel,
  reader = new WorkspaceReader()
): Promise<ApiTestCaseHistoryPageReadModel | undefined> {
  const first =
    firstPage ?? (await reader.optional(loadTestCaseHistoryRead(projectId, result, reader)));
  if (!first) return undefined;
  const caseId = resultCaseId(result);
  const latest = await loadLatestTestCaseHistoryPage(projectId, caseId, first, reader);
  if (latest === first) return first;

  // Keep the selected run's retries when it falls across page boundaries.
  const matches = (point: ApiTestCaseHistoryPointReadModel) =>
    point.resultUuid === result.uuid && (!result.launchId || point.launchId === result.launchId);
  let selected = latest.points.find(matches) ?? first.points.find(matches);
  let candidates = first.points;
  const total = first.page?.total ?? first.totalPoints;
  if (
    total > 2 * workspaceInitialHistoryLimit &&
    (!selected ||
      first.points.at(-1)?.launchId === selected.launchId ||
      latest.points[0]?.launchId === selected.launchId)
  ) {
    // Only the two edge pages are prefetched. A deep link into the middle can
    // recover its attempts from the case without scanning every history page.
    const detail = await reader.optional(
      reader.get<ApiTestCaseSummaryReadModel>(
        `/api/v1/test-cases/${encodeURIComponent(caseId)}?projectId=${encodeURIComponent(projectId)}`
      )
    );
    candidates = detail?.history ?? candidates;
    selected ??= candidates.find(matches);
  }
  if (!selected) return latest;
  const earlier = candidates.filter(
    (point) =>
      point.launchId === selected.launchId &&
      point.attemptKey === selected.attemptKey &&
      !latest.points.some(
        (item) => item.launchId === point.launchId && item.resultUuid === point.resultUuid
      )
  );
  return { ...latest, points: [...earlier, ...latest.points] };
}

export async function loadLatestTestCaseHistoryPage(
  projectId: string,
  testCaseId: string,
  firstPage: ApiTestCaseHistoryPageReadModel,
  reader = new WorkspaceReader()
): Promise<ApiTestCaseHistoryPageReadModel> {
  const total = firstPage.page?.total ?? firstPage.totalPoints ?? firstPage.points.length;
  const lastOffset = Math.max(0, total - workspaceInitialHistoryLimit);
  if (lastOffset === 0) {
    return firstPage;
  }

  return (
    (await reader.optional(
      reader.get<ApiTestCaseHistoryPageReadModel>(
        `/api/v1/test-cases/${encodeURIComponent(testCaseId)}/history?projectId=${encodeURIComponent(projectId)}&limit=${workspaceInitialHistoryLimit}&cursor=${lastOffset}`
      )
    )) ?? firstPage
  );
}

export function selectLatestTestCaseResultPoint(
  points: ApiTestCaseHistoryPointReadModel[],
  lastSeenAt?: string
): ApiTestCaseHistoryPointReadModel | undefined {
  const finalByVariant = new Map<
    string,
    { point: ApiTestCaseHistoryPointReadModel; index: number }
  >();
  points.forEach((point, index) => {
    if (point.launchId.trim() === "" || point.resultUuid.trim() === "") {
      return;
    }
    // The API groups retries by launch, test identity and parameter variant.
    const key = point.attemptKey ?? point.launchId;
    const previous = finalByVariant.get(key);
    if (
      previous === undefined ||
      (point.attemptNumber ?? 1) >= (previous.point.attemptNumber ?? 1)
    ) {
      finalByVariant.set(key, { point, index });
    }
  });

  const latest = [...finalByVariant.values()].sort((left, right) => {
    const leftTime = Date.parse(left.point.launchCreatedAt);
    const rightTime = Date.parse(right.point.launchCreatedAt);
    const timeOrder =
      (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
    return timeOrder || right.index - left.index;
  })[0]?.point;
  // An older page is still useful for navigation, but cannot describe the latest run.
  return latest && lastSeenAt && Date.parse(latest.launchCreatedAt) < Date.parse(lastSeenAt)
    ? undefined
    : latest;
}
