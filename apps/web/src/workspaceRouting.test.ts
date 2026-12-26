import { describe, expect, it } from "vitest";

import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import {
  findLaunchIdForResult,
  getHashFromRoute,
  getRouteFromHash,
  routeAfterCaseSave
} from "./workspaceRouting.js";

describe("case catalog navigation", () => {
  it.each(["history", "авто/перевод ? 10%", "case-1"])(
    "round-trips an archived ID %s",
    (testCaseId) => {
      const route = { mode: "case", caseView: "archived", testCaseId } as const;
      expect(getRouteFromHash(getHashFromRoute(route))).toMatchObject(route);
      const history = { ...route, testCaseTab: "history" };
      expect(getRouteFromHash(getHashFromRoute(history))).toEqual(history);
    }
  );
  it("preserves tab-only links and ignores unknown view names", () => {
    expect(getRouteFromHash("#case/history?view=unknown")).toEqual({
      mode: "case",
      testCaseTab: "history"
    });
  });
  it("keeps context for edits and opens a new or restored case in the current catalog", () => {
    const route = {
      mode: "case",
      caseView: "automated",
      testCaseId: "c",
      testCaseTab: "history"
    } as const;
    expect(routeAfterCaseSave(route, "c", "edit")).toBeUndefined();
    expect(routeAfterCaseSave(route, "d", "quick")).toBeUndefined();
    expect(routeAfterCaseSave(route, "c", "archive")).toEqual({
      mode: "case",
      caseView: "automated"
    });
    expect(routeAfterCaseSave({ ...route, caseView: "archived" }, "c", "restore")).toEqual({
      mode: "case",
      testCaseId: "c",
      testCaseTab: "overview"
    });
    expect(routeAfterCaseSave(route, "d", "create")).toEqual({
      mode: "case",
      testCaseId: "d",
      testCaseTab: "overview"
    });
  });
});

describe("workspace launch search routing", () => {
  it("round-trips a current-launch tag query", () => {
    const hash = getHashFromRoute({
      launchId: "launch-114",
      launchQuery: 'tag = "negative"',
      launchTab: "results",
      mode: "launch"
    });

    expect(hash).toBe("#launch/launch-114/results?query=tag+%3D+%22negative%22");
    expect(getRouteFromHash(hash)).toEqual({
      launchId: "launch-114",
      launchQuery: 'tag = "negative"',
      launchTab: "results",
      mode: "launch",
      resultId: undefined
    });
  });

  it("preserves a query on a result detail route", () => {
    expect(
      getRouteFromHash(
        "#launch/launch-114/result/result-1/overview?query=tag%20%3D%20%22evidence%22"
      )
    ).toMatchObject({
      launchId: "launch-114",
      launchQuery: 'tag = "evidence"',
      resultId: "result-1",
      resultTab: "overview"
    });
  });

  it("opens a result in its own launch even when its history points to another launch", () => {
    const result = {
      ...demoM1Workspace.results[0]!,
      launchId: "current-launch",
      historyPoints: [
        {
          attempt: 1,
          duration: "1s",
          flaky: false,
          launchId: "previous-launch",
          launchName: "Previous launch",
          resultUuid: "previous-result",
          retry: false,
          startedAt: "2026-01-01T00:00:00Z",
          status: "passed" as const
        }
      ]
    };

    expect(findLaunchIdForResult([result], result.id)).toBe("current-launch");
  });
});
