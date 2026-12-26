import { describe, expect, it } from "vitest";
import { filterResultsByQuery } from "./analyticsQuery.js";
import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import { filterResults as filterLaunch } from "./referenceScreens/LaunchesReferenceModel.js";
import { parseDurationMs, parseDurationSeconds } from "./resultDuration.js";

describe("duration filters", () => {
  it("uses milliseconds consistently in result and catalog THQL for generated units", () => {
    for (const n of [
      0,
      1,
      99,
      618,
      999,
      1000,
      1234,
      59999,
      60000,
      60101,
      ...Array.from({ length: 80 }, (_, i) => (i * 104729) % 300000)
    ]) {
      const seconds = (n / 1000).toFixed(3);
      for (const duration of [
        n + "ms",
        seconds + "s",
        seconds.replace(".", ",") + "s",
        Math.floor(n / 60000) + "m " + Math.floor((n % 60000) / 1000) + "s " + (n % 1000) + "ms"
      ]) {
        expect(parseDurationMs(duration)).toBe(n);
        expect(parseDurationSeconds(duration)).toBeCloseTo(n / 1000);
        const row = { ...demoM1Workspace.results[0]!, duration };
        for (const filter of [filterResultsByQuery, filterLaunch]) {
          expect(filter([row], "durationMs = " + n)).toEqual([row]);
          expect(filter([row], "durationMs > " + n)).toEqual([]);
        }
      }
    }
  });
  it("does not interpret missing, malformed or non-finite durations as measurements", () => {
    for (const duration of [
      "n/a",
      "",
      "-1ms",
      "1.2.3s",
      "9".repeat(400) + "m",
      "200ms remaining"
    ]) {
      expect(parseDurationMs(duration)).toBe(0);
    }
  });
});
