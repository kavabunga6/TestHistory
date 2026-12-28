import {
  stabilityPolicy,
  type NormalizedTestResult,
  type StabilitySignal
} from "@testhistory/contracts";
import {
  getTestCaseIdentityReadModel,
  isFailureStatus,
  compareTestCaseResults,
  DURATION_REGRESSION_THRESHOLD_RATIO,
  DURATION_REGRESSION_MIN_DELTA_MS,
  type Launch
} from "./launchAnalytics.js";

type Attempt = { launch: Launch; result: NormalizedTestResult };
type Point = { latest: Attempt; count: number; failed: boolean; marked: boolean };
type History = { caseId: string; points: Point[] };
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// Keep the report window in chronological order, even when a repository or a pending
// close supplies launches out of order. Avoid materializing and sorting the full archive.
function recentLaunches(launches: Iterable<Launch>, projectId: string) {
  const recent: Launch[] = [];
  const compare = (a: Launch, b: Launch) => order(a.createdAt, b.createdAt) || order(a.id, b.id);
  for (const launch of launches) {
    if (launch.status !== "closed" || launch.projectId !== projectId) continue;
    if (recent.length === stabilityPolicy.launchLimit) {
      if (compare(launch, recent[0]!) <= 0) continue;
      recent.shift();
    }
    let index = recent.length;
    while (index && compare(launch, recent[index - 1]!) <= 0) index--;
    recent.splice(index, 0, launch);
  }
  return recent;
}

// Do not persist or expose this internal grouping key. Excluded parameters and
// timing instrumentation are not variants. Sort to make producer order irrelevant.
function variant(result: NormalizedTestResult) {
  return result.parameters
    .filter((p) => !p.excluded && p.name !== "elapsedRealtimeNanos")
    .map((p) => JSON.stringify([p.name, p.value, p.mode]))
    .sort();
}

function usableDuration(result: NormalizedTestResult) {
  return result.status === "passed" &&
    typeof result.durationMs === "number" &&
    Number.isFinite(result.durationMs) &&
    result.durationMs > 0
    ? result.durationMs
    : undefined;
}

export function explicitlyFlaky(result: NormalizedTestResult) {
  return (
    result.raw?.statusDetails?.flaky === true ||
    (result.raw as { flaky?: unknown } | undefined)?.flaky === true
  );
}

export function stabilityVariant(result: NormalizedTestResult, branch = "") {
  const identity = getTestCaseIdentityReadModel(result);
  return {
    caseId: identity.value,
    key: JSON.stringify([branch, identity.source, identity.value, variant(result)])
  };
}

function readSignal(
  { caseId, points }: History,
  caseOwners: (id: string) => readonly string[]
): StabilitySignal | undefined {
  const { launch, result } = points.at(-1)!.latest;
  const previous: number[] = [];
  let transitions = 0,
    retries = 0,
    recoveries = 0,
    failures = 0;
  let markedFlaky = false;
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!;
    const last = point.latest.result;
    const failed = isFailureStatus(last.status);
    if (failed) failures++;
    if (i > 0 && isFailureStatus(points[i - 1]!.latest.result.status) !== failed) transitions++;
    if (!failed && point.failed) recoveries++;
    retries += point.count - 1;
    markedFlaky ||= point.marked;
    const duration = usableDuration(last);
    if (i < points.length - 1 && duration !== undefined) previous.push(duration);
  }
  previous.sort((a, b) => a - b);
  const mid = Math.floor(previous.length / 2);
  const medianMs =
    previous.length < stabilityPolicy.baselineSamples
      ? undefined
      : previous.length % 2 === 1
        ? previous[mid]!
        : previous[mid - 1]! / 2 + previous[mid]! / 2;
  const latestMs = usableDuration(result);
  const flaky = transitions >= stabilityPolicy.failureTransitions || markedFlaky || recoveries > 0;
  const slow =
    latestMs !== undefined &&
    medianMs !== undefined &&
    latestMs >= medianMs * DURATION_REGRESSION_THRESHOLD_RATIO &&
    latestMs - medianMs >= DURATION_REGRESSION_MIN_DELTA_MS;
  if (!flaky && !slow) return;

  const owners = [
    ...new Set(
      [...(result.labels.owner ?? []), ...(result.labels.member ?? []), ...caseOwners(caseId)]
        .map((owner) => owner.trim())
        .filter(Boolean)
    )
  ].sort(order);
  return {
    caseId,
    name: result.name,
    owners,
    ...(launch.branch ? { branch: launch.branch } : {}),
    launchId: launch.id,
    resultId: result.uuid,
    observations: points.length,
    failures,
    transitions,
    retries,
    recoveries,
    markedFlaky,
    flaky,
    slow,
    samples: previous.length,
    ...(latestMs !== undefined ? { latestMs } : {}),
    ...(medianMs !== undefined ? { medianMs } : {})
  };
}

export function projectStability(
  launches: Iterable<Launch>,
  projectId: string,
  caseOwners: (id: string) => readonly string[] = () => []
) {
  const recent = recentLaunches(launches, projectId);
  const histories = new Map<string, History>();
  for (const launch of recent) {
    const unique = new Set<string>();
    for (const result of launch.results) {
      if (
        unique.has(result.uuid) ||
        !(result.status === "passed" || isFailureStatus(result.status))
      )
        continue;
      unique.add(result.uuid);
      const { key, caseId } = stabilityVariant(result, launch.branch);
      const history: History = histories.get(key) ?? { caseId, points: [] };
      histories.set(key, history);
      const attempt = { launch, result };
      let current = history.points.at(-1);
      if (!current || current.latest.launch.id !== launch.id) {
        current = { latest: attempt, count: 0, failed: false, marked: false };
        history.points.push(current);
      }
      current.count++;
      current.failed ||= isFailureStatus(result.status);
      current.marked ||= explicitlyFlaky(result);
      if (compareTestCaseResults(current.latest, attempt) < 0) current.latest = attempt;
    }
  }
  const signals: StabilitySignal[] = [];
  let slow = 0,
    flaky = 0,
    recovered = 0;
  for (const history of histories.values()) {
    const item = readSignal(history, caseOwners);
    if (!item) continue;
    if (item.flaky) flaky++;
    if (item.slow) slow++;
    if (item.recoveries) recovered++;
    signals.push(item);
  }
  signals.sort(
    (a, b) =>
      b.recoveries + b.transitions - (a.recoveries + a.transitions) ||
      (b.latestMs ?? 0) -
        (b.medianMs ?? b.latestMs ?? 0) -
        ((a.latestMs ?? 0) - (a.medianMs ?? a.latestMs ?? 0)) ||
      order(a.caseId, b.caseId) ||
      order(a.launchId, b.launchId) ||
      order(a.resultId, b.resultId)
  );
  return { launches: recent.length, variants: histories.size, slow, flaky, recovered, signals };
}
