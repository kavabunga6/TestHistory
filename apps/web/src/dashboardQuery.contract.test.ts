import { describe, expect, it } from "vitest";
import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import { type TestResult } from "./m1Workspace.js";
import { filterResultsByQuery, validateDashboardQuery } from "./analyticsQuery.js";
const rows: Pick<TestResult, "name" | "id" | "status" | "muted" | "tags" | "customFields">[] = [
  {
    id: "res-login-failed",
    name: "login rejects expired password",
    status: "failed",
    muted: false,
    tags: ["login", "smoke"],
    customFields: [
      { label: "Priority", value: "P0" },
      { label: "Component", value: "auth" }
    ]
  },
  {
    id: "res-checkout-broken-muted",
    name: "checkout saves payment token",
    status: "broken",
    muted: true,
    tags: ["checkout", "payments"],
    customFields: [
      { label: "Priority", value: "P1" },
      { label: "Component", value: "billing" }
    ]
  },
  {
    id: "res-login-passed",
    name: "login accepts valid credentials",
    status: "passed",
    muted: false,
    tags: ["login", "regression"],
    customFields: [
      { label: "Priority", value: "P1" },
      { label: "Component", value: "auth" }
    ]
  },
  {
    id: "res-profile-skipped",
    name: "profile loads locale preferences",
    status: "skipped",
    muted: false,
    tags: ["profile"],
    customFields: [{ label: "Priority", value: "P2" }]
  }
];

const fixtures = rows.map((row) => {
  const test = { ...demoM1Workspace.results[0]!, ...row };
  delete test.defectMute;
  return test;
});
function groupsFor(matched: TestResult[], keys: string[], predicate: string) {
  return keys.flatMap((key) => {
    const members = filterResultsByQuery(matched, predicate + JSON.stringify(key));
    if (!members.length) return [];
    const statusCounters: Partial<Record<TestResult["status"], number>> = {};
    for (const { status } of members) statusCounters[status] = (statusCounters[status] ?? 0) + 1;
    return [
      { key, total: members.length, statusCounters, resultIds: members.map((item) => item.id) }
    ];
  });
}
describe("dashboard query contract", () => {
  it("parses status, tags, custom fields and name searches with the live query parser", () => {
    const query =
      'status = "failed" and tag = "login" and cf["Priority"] = "P0" and name ~= "expired password"';
    expect(validateDashboardQuery(query)).toMatchObject({ ok: true, ast: { type: "and" } });
    expect(filterResultsByQuery(fixtures, query)).toEqual([fixtures[0]]);
  });
  it("evaluates the same fields on the catalog route and excludes quarantined matches", () => {
    const query =
      'status = "failed" and tag = "login" and cf["Component"] = "auth" and name ~= "expired" and muted = false';
    const matches = filterResultsByQuery(fixtures, query);
    expect(matches.map((item) => item.id)).toEqual(["res-login-failed"]);
    expect(matches.map((item) => item.status)).toEqual(["failed"]);
  });
  it("applies muted exclusion across the whole disjunction", () => {
    const query = '(tag = "checkout" or status = "broken")';
    expect(filterResultsByQuery(fixtures, query)).toEqual([fixtures[1]]);
    expect(filterResultsByQuery(fixtures, query + " and muted = false")).toEqual([]);
  });
  it("selects visible members of each tag group with THQL", () => {
    const matched = filterResultsByQuery(
      fixtures,
      '(tag = "login" or tag = "checkout") and muted = false'
    );
    const groups = groupsFor(
      matched,
      ["login", "regression", "smoke", "checkout", "payments"],
      "tag = "
    );
    expect(groups).toEqual([
      {
        key: "login",
        total: 2,
        statusCounters: { failed: 1, passed: 1 },
        resultIds: ["res-login-failed", "res-login-passed"]
      },
      {
        key: "regression",
        total: 1,
        statusCounters: { passed: 1 },
        resultIds: ["res-login-passed"]
      },
      {
        key: "smoke",
        total: 1,
        statusCounters: { failed: 1 },
        resultIds: ["res-login-failed"]
      }
    ]);
  });
  it('selects visible members of each cf["Priority"] group with THQL', () => {
    const matched = filterResultsByQuery(
      fixtures,
      '(cf["Component"] = "auth" or cf["Priority"] = "P2") and muted = false'
    );
    const groups = groupsFor(matched, ["P0", "P1", "P2"], 'cf["Priority"] = ');
    expect(groups).toEqual([
      {
        key: "P0",
        total: 1,
        statusCounters: { failed: 1 },
        resultIds: ["res-login-failed"]
      },
      {
        key: "P1",
        total: 1,
        statusCounters: { passed: 1 },
        resultIds: ["res-login-passed"]
      },
      {
        key: "P2",
        total: 1,
        statusCounters: { skipped: 1 },
        resultIds: ["res-profile-skipped"]
      }
    ]);
  });
  it("selects visible members of each status group with THQL", () => {
    const matched = filterResultsByQuery(
      fixtures,
      '(tag = "login" or tag = "profile") and muted = false'
    );
    const groups = groupsFor(matched, ["failed", "passed", "skipped", "broken"], "status = ");
    expect(groups).toEqual([
      {
        key: "failed",
        total: 1,
        statusCounters: { failed: 1 },
        resultIds: ["res-login-failed"]
      },
      {
        key: "passed",
        total: 1,
        statusCounters: { passed: 1 },
        resultIds: ["res-login-passed"]
      },
      {
        key: "skipped",
        total: 1,
        statusCounters: { skipped: 1 },
        resultIds: ["res-profile-skipped"]
      }
    ]);
  });
});
