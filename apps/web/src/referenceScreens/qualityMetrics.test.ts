import { describe, expect, it } from "vitest";
import { getHashFromRoute, getRouteFromHash } from "../workspaceRouting.js";
import {
  formatted,
  getCounts,
  issueQuery,
  launchHref,
  pointValue,
  projectSlice,
  type LaunchPoint
} from "./qualityMetrics.js";
import { failureWidgets } from "./FailureDashboard.js";
import { widgetUnavailableReason } from "./DashboardReferenceQuery.js";

function point(
  id: string,
  branch: string,
  passed: number,
  failed: number,
  broken = 0
): LaunchPoint {
  const count = passed + failed + broken;
  return {
    id,
    name: id,
    createdAt: "2026-09-01",
    branch,
    metrics: {
      count,
      passRate: count ? passed / count : null,
      statusCounters: { passed, failed, broken }
    }
  };
}

describe("quality boards", () => {
  it("selects the branch before the window and weights each result equally", () => {
    const slice = projectSlice(
      [
        point("old", "main", 0, 10),
        point("a", "main", 98, 1, 1),
        point("b", "main", 0, 2),
        point("c", "dev", 100, 0)
      ],
      "main",
      2
    );
    expect(slice.launches.map((p) => p.id)).toEqual(["a", "b"]);
    expect(slice.counts).toEqual({ passed: 98, failed: 3, broken: 1, skipped: 0, unknown: 0 });
    expect(slice.count).toBe(102);
    expect(slice.withIssues).toBe(2);
    expect(formatted((slice.counts!.passed / slice.count) * 100, "rate")).toBe("96,1%");
    expect(formatted(99.95, "rate")).toBe(">99,9%");
    expect(formatted(100, "rate")).toBe("100%");
  });
  it("keeps skipped, unknown and missing metrics separate from passes and failures", () => {
    const p = point("partial", "main", 2, 1);
    p.metrics.count = 5;
    expect(getCounts(p)).toBeNull();
    expect(pointValue(p, "issues")).toBeNull();
    expect(pointValue(p, "duration")).toBeNull();
    expect(projectSlice([p], "", 10).withIssues).toBeNull();
    p.metrics.statusCounters = { passed: 2, failed: 1, skipped: 1, unknown: 1 };
    p.metrics.p95DurationMs = 0;
    expect(pointValue(p, "duration")).toBe(0);
    expect(pointValue(p, "issues")).toBe(1);
    expect(projectSlice([p], "", 10).counts?.passed).toBe(2);
  });
  it("preserves dashboard tabs and THQL filters through route changes", () => {
    for (const hash of [
      "#dashboard",
      "#dashboard/widgets",
      "#dashboard/failures",
      "#dashboard/automation",
      "#case/TC-92/history?from=coverage"
    ])
      expect(getHashFromRoute(getRouteFromHash(hash))).toBe(hash);
    expect(getRouteFromHash(launchHref("launch/a", issueQuery))).toMatchObject({
      launchId: "launch/a",
      launchTab: "results",
      launchQuery: issueQuery
    });
    for (const widget of failureWidgets) {
      expect(widgetUnavailableReason(widget)).toBeUndefined();
      expect(widget.thql).toContain(issueQuery + " and muted = false");
    }
  });
});
