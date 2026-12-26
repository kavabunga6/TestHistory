import type { LaunchComparisonSession } from "./useLaunchComparison.js";

export const comparisonSessionLimit = 8;
const listPositionLimit = 32;

/** Ordered keys handle arbitrary launch IDs and make the cost of insertion independent of history. */
export function rememberResultListValue<T>(
  values: Map<string, T>,
  key: string,
  value: T,
  limit = listPositionLimit
) {
  values.delete(key);
  values.set(key, value);
  if (values.size > limit) {
    const oldestKey = values.keys().next().value;
    if (oldestKey !== undefined) values.delete(oldestKey);
  }
}

export function rememberComparison(
  sessions: ReadonlyMap<string, LaunchComparisonSession>,
  id: string,
  session: LaunchComparisonSession
) {
  const next = new Map(sessions);
  rememberResultListValue(next, id, session, comparisonSessionLimit);
  return next;
}
