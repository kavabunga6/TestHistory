import type { TestCaseHistoryPoint, TestResult, TestResultAttempt } from "./m1WorkspaceTypes.js";

export function collapseHistoryToFinalRunResults(
  points: TestCaseHistoryPoint[]
): TestCaseHistoryPoint[] {
  const finalByRun = new Map<string, TestCaseHistoryPoint>();

  for (const point of points) {
    const runKey = point.attemptKey ?? (point.launchId.trim() || point.resultUuid);
    const current = finalByRun.get(runKey);
    if (current === undefined || point.attempt >= current.attempt) {
      finalByRun.set(runKey, point);
    }
  }

  return [...finalByRun.values()].sort(
    (left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt)
  );
}

export function getCurrentRunAttempts(result: TestResult): TestResultAttempt[] {
  return [...(result.retryAttempts ?? [])].sort((left, right) => left.attempt - right.attempt);
}

export function mapCurrentLaunchAttempts(
  points: TestCaseHistoryPoint[],
  currentResultUuid: string,
  launchId?: string
): TestResultAttempt[] {
  const currentPoint = points.find(
    (point) =>
      point.resultUuid === currentResultUuid &&
      (launchId === undefined || point.launchId === launchId)
  );
  if (currentPoint === undefined || currentPoint.launchId.trim() === "") {
    return [];
  }

  const currentRunPoints = points
    .filter(
      (point) =>
        point.launchId === currentPoint.launchId && point.attemptKey === currentPoint.attemptKey
    )
    .sort((left, right) => left.attempt - right.attempt);
  const finalAttempt = Math.max(...currentRunPoints.map((point) => point.attempt));

  return currentRunPoints.map((point) => ({
    launchId: point.launchId,
    resultUuid: point.resultUuid,
    attempt: point.attempt,
    status: point.status,
    duration: point.duration,
    ...(point.startedAt.trim() !== "" ? { startedAt: point.startedAt } : {}),
    final: point.attempt === finalAttempt
  }));
}

export function getCurrentRunRetryCount(result: TestResult): number {
  return Math.max(0, getCurrentRunAttempts(result).length - 1);
}
