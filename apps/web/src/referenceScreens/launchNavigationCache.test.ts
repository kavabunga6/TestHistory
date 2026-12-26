import { describe, expect, it } from "vitest";
import {
  comparisonSessionLimit,
  rememberComparison,
  rememberResultListValue
} from "./launchNavigationCache.js";
import type { LaunchComparisonSession } from "./LaunchComparisonCard.js";

describe("launch navigation retention", () => {
  it("bounds comparison snapshots after every generated update without mutating earlier state", () => {
    for (const seed of [0, 1, 7, 17, 31]) {
      let sessions = new Map<string, LaunchComparisonSession>();
      let order: string[] = [];
      for (let index = 0; index < 130; index++) {
        const key = ["__proto__", "constructor", ""][index % 19] ?? String((index * seed) % 23);
        const snapshot = { baselineId: String(index) };
        const before = [...sessions.entries()];
        const next = rememberComparison(sessions, key, snapshot);
        order = [...order.filter((x) => x !== key), key].slice(-comparisonSessionLimit);
        expect([...sessions.entries()]).toEqual(before);
        expect([...next.keys()]).toEqual(order);
        expect(next.get(key)).toBe(snapshot);
        expect(next.size).toBeLessThanOrEqual(8);
        sessions = next;
      }
    }
  });
  it("keeps the previous 32-entry result position limit independent of comparisons", () => {
    const positions = new Map<string, number>();
    for (let i = 0; i < 80; i++) rememberResultListValue(positions, String(i), i);
    expect(positions.size).toBe(32);
    expect(positions.get("47")).toBeUndefined();
    expect(positions.get("48")).toBe(48);
    rememberResultListValue(positions, "48", 7);
    rememberResultListValue(positions, "80", 1);
    expect(positions.get("48")).toBe(7);
    expect(positions.get("49")).toBeUndefined();
  });
});
