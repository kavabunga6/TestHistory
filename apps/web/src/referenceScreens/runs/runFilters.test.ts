import { describe, expect, it, vi, afterEach } from "vitest";
import { getHashFromRoute, getRouteFromHash } from "../../workspaceRouting.js";
import { getAvailableThqlFilters } from "../../thqlSavedFilters.js";
import { isLikelyThqlQuery } from "../../thqlQueryDetection.js";
import { fetchM1Workspace } from "../../m1Workspace.js";
import { asThql, buildQuery, newCondition, runProgress, needsRepeat } from "./runFilters.js";
import type { TestRun } from "./runApi.js";

afterEach(() => {
  vi.restoreAllMocks();
});
describe("planning and test runs", () => {
  it("includes retest-only runs in the problems filter and counter", () => {
    const run: TestRun = {
      id: "r",
      createdAt: "",
      status: "open",
      name: "App",
      cases: [{ id: "c", name: "Login", result: "retest" }]
    };
    expect(run.cases.some(needsRepeat)).toBe(true);
    expect(runProgress([run])).toMatchObject({ issues: 1, counts: { retest: 1 } });
  });
  it("uses the actor's name in My cases", () => {
    const mine = getAvailableThqlFilters({
      projectId: "my-project",
      actorId: "user-2",
      currentUserName: "Мария",
      entity: "testCases"
    }).find((x) => x.id === "personal-my-results");
    expect(mine?.query).toBe('assignee = "Мария" or member = "Мария"');
  });
  it("groups OR conditions below the original scope and preserves typed THQL values", () => {
    const query = buildQuery(
      'section = "Оплата"',
      [newCondition(1, "automated"), { ...newCondition(2, "totalResults"), op: ">=", value: "25" }],
      "or"
    );
    expect(query).toBe('(section = "Оплата") and (automated = true or totalResults >= 25)');
    expect(asThql(query, "automated")).toBe('view = "automated" and (' + query + ")");
    expect(asThql("вход по номеру", "manual")).toBe(
      'view = "manual" and (search ~= "вход по номеру")'
    );
    expect(isLikelyThqlQuery('customFields["Команда"] = "QA"')).toBe(true);
    expect(isLikelyThqlQuery('(status in ["failed","broken"])')).toBe(true);
    expect(buildQuery("", [{ ...newCondition(1), value: 'x" or id = "2' }], "and")).toBe(
      "tag = " + JSON.stringify('x" or id = "2')
    );
  });
  it("keeps test-run navigation in case links and tab changes", () => {
    for (const runsRoute of ["plans", "milestones", "run 42"]) {
      const route = { mode: "runs", runsRoute } as const;
      expect(getRouteFromHash(getHashFromRoute(route))).toEqual(route);
    }
    const route = {
      mode: "case",
      testCaseId: "тест/42",
      testCaseTab: "history",
      runsRoute: "run-42"
    } as const;
    expect(getRouteFromHash(getHashFromRoute(route))).toMatchObject(route);
  });
  it("counts executions separately for repeated cases across a milestone", () => {
    const run: TestRun = {
      id: "r",
      createdAt: "",
      name: "r",
      status: "open",
      cases: [
        { id: "c", name: "case", result: "failed" },
        { id: "d", name: "case2", result: "untested" }
      ]
    };
    expect(
      runProgress([run, { ...run, id: "r2", cases: [{ id: "c", name: "case", result: "passed" }] }])
    ).toEqual({
      percent: 67,
      done: 2,
      total: 3,
      counts: { passed: 1, failed: 1, blocked: 0, skipped: 0, untested: 1, retest: 0 },
      issues: 1
    });
    expect(runProgress([]).percent).toBe(0);
  });
  it("only reports full completion when all cases have a verdict", () => {
    const cases: TestRun["cases"] = Array.from({ length: 250 }, (_, i) => ({
      id: String(i),
      name: "Проверка",
      result: i === 0 ? "untested" : "passed"
    }));
    const run: TestRun = { id: "run", name: "Проверки", status: "open", createdAt: "", cases };
    expect(runProgress([run]).percent).toBe(99);
    cases[0]!.result = "skipped";
    expect(runProgress([run])).toMatchObject({
      percent: 100,
      done: 250,
      issues: 0,
      counts: { skipped: 1, passed: 249 }
    });
  });
  it.each([
    ['(priority = "high" or priority = "critical")', "thql"],
    ["вход по коду", "q"]
  ] as const)("sends %s with view and pagination applied on the server", async (query, param) => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      Response.json(
        String(input).startsWith("/api/v1/test-cases?")
          ? {
              kind: "test-case-list",
              items: [],
              page: { limit: 25, offset: 25, total: 50, returned: 25 }
            }
          : []
      )
    );
    await fetchM1Workspace({
      routeScope: "test-case-list",
      projectId: "p",
      caseView: "automated",
      listQuery: query,
      listPageCursor: "25",
      listPageSize: 25
    });
    const call = fetch.mock.calls.find(([url]) => String(url).startsWith("/api/v1/test-cases?"));
    expect(Object.fromEntries(new URLSearchParams(String(call?.[0]).split("?")[1]))).toEqual({
      projectId: "p",
      limit: "25",
      cursor: "25",
      view: "automated",
      [param]: query
    });
  });
});
