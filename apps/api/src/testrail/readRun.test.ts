import type { TestRailConnection } from "@testhistory/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { maxRunCases } from "../routes/testPlanningSchemas.js";
import type { TestCaseRecord } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { TestRailReader, type Row } from "./client.js";
import { railClosed, railName, railTime, readRun } from "./readRun.js";

const cloud: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "fictional-rail-key"
};
const server: TestRailConnection = {
  ...cloud,
  deployment: "server",
  baseUrl: "https://source.example.test/tools/testrail/index.php"
};
const runRow = { id: 14, name: "Login", project_id: 2, created_on: 100 };
const testRow = { id: 43, case_id: 7, run_id: 14, title: "Account access" };
const resultRow = { id: 9, test_id: 43, case_id: 7, status_id: 5, created_on: 101 };
const sourceId = "tr-scoped";
const projectId = "target";
function imported(id: number) {
  const record = newTestCaseRecord(projectId, sourceId + "-C" + id, { name: "Local title" });
  record.manual = true;
  record.testRailImport = {
    caseId: id,
    sourceProjectId: 2,
    sectionId: 1,
    updatedAt: record.updatedAt,
    digest: "source",
    fileDigests: []
  };
  return record;
}
function scope(records = [imported(7)]) {
  return {
    projectId,
    sourceId,
    sourceProjectId: 2,
    cases: new Map(records.map((record) => [record.id, record])),
    statuses: new Map([
      [1, "Passed"],
      [5, "Failed"],
      [7, "Not applicable"]
    ])
  };
}

function fixture(tests: Row[], results: Row[], connection = cloud, size = 250) {
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "source.example.test");
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const base = connection.deployment === "cloud" ? cloud.baseUrl + "/index.php" : server.baseUrl;
    expect(url.startsWith(base + "?/api/v2/")).toBe(true);
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    const path = url.split("?/api/v2/")[1]!;
    calls.push(path);
    const [endpoint, bound] = path.split("&offset=");
    expect(["get_tests/14", "get_results_for_run/14"]).toContain(endpoint);
    const key = endpoint === "get_tests/14" ? "tests" : "results";
    const source = key === "tests" ? tests : results;
    if (connection.deployment === "server") return Response.json(source);
    const offset = Number(bound ?? 0);
    const rows = source.slice(offset, offset + size);
    const next = offset + rows.length;
    return Response.json({
      [key]: rows,
      offset,
      size: rows.length,
      limit: size,
      _links: { next: next < source.length ? "/api/v2/ignored/100&offset=" + next : null }
    });
  });
  const reader = new TestRailReader(connection, new AbortController().signal);
  return { reader, calls };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([cloud, server])(
  "maps $deployment test instances, ordered attempts, notes and source metadata",
  async (connection) => {
    const linked = imported(7);
    linked.automationId = "automated";
    linked.automationIds = ["automated", "other"];
    const options = { ...scope([linked, imported(8)]), planId: 12, entryId: "e-1" };
    const first = {
      ...resultRow,
      comment: "Fail",
      created_by: 3,
      elapsed: "4m 2s",
      version: "1.2",
      defects: "ABC-1",
      assignedto_id: 4,
      custom_step_results: [
        {
          content: "Do",
          expected: "See",
          actual: "Nothing",
          status_id: 5,
          additional_info: "More",
          refs: "R-1"
        }
      ]
    };
    const last = {
      id: 10,
      test_id: 43,
      status_id: 1,
      created_on: 101,
      created_by: 3,
      custom_result_step_results: [{ status_id: 1 }]
    };
    const note = { id: 11, test_id: 43, status_id: null, created_on: 105, comment: "Confirmed" };
    const custom = { id: 12, test_id: 44, status_id: 7, created_on: 108 };
    const { reader, calls } = fixture(
      [
        { ...testRow, status_id: 1, assignedto_id: 10 },
        { id: 44, case_id: 8, status_id: 7 },
        { ...testRow, status_id: 1, assignedto_id: 10 }
      ],
      [note, last, custom, first, last],
      connection,
      2
    );
    const { run, missing, results } = await readRun(
      reader,
      {
        ...runRow,
        plan_id: 12,
        entry_id: "e-1",
        config: "Android",
        config_ids: [5, 9],
        suite_id: 11,
        milestone_id: 4,
        created_by: 1,
        is_completed: 1,
        completed_on: 200,
        description: "Smoke tests"
      },
      options
    );
    expect(missing).toEqual([]);
    expect(run).toMatchObject({
      id: "tr-scoped-R14",
      projectId,
      status: "closed",
      createdAt: "1970-01-01T00:01:40.000Z",
      testPlanId: "tr-scoped-P12",
      context: {
        testRail: {
          runId: 14,
          sourceProjectId: 2,
          planId: 12,
          entryId: "e-1",
          createdBy: 1,
          description: "Smoke tests",
          config: "Android",
          configIds: [5, 9],
          suiteId: 11,
          milestoneId: 4,
          completedAt: "1970-01-01T00:03:20.000Z",
          tests: [
            { testId: 43, caseId: 7, statusId: 1, assignedTo: 10 },
            { testId: 44, caseId: 8, statusId: 7, status: "Not applicable" }
          ]
        }
      },
      cases: [
        {
          id: "tr-scoped-C7",
          name: "Account access",
          result: "passed",
          comment: "Confirmed",
          automationId: "automated",
          automationIds: ["automated", "other"]
        },
        { id: "tr-scoped-C8", name: "Local title", result: "skipped" }
      ]
    });
    expect(results).toMatchObject([
      {
        id: "tr-scoped-R14-A9",
        caseId: linked.id,
        result: "failed",
        kind: "result",
        comment: "Fail",
        actorId: "TestRail #3",
        createdAt: "1970-01-01T00:01:41.000Z",
        testRail: {
          resultId: 9,
          testId: 43,
          statusId: 5,
          status: "Failed",
          version: "1.2",
          elapsed: "4m 2s",
          defects: "ABC-1",
          assignedTo: 4,
          steps: [
            {
              content: "Do",
              expected: "See",
              actual: "Nothing",
              statusId: 5,
              additionalInfo: "More",
              refs: "R-1"
            }
          ]
        }
      },
      {
        id: "tr-scoped-R14-A10",
        result: "passed",
        kind: "result",
        testRail: { steps: [{ statusId: 1 }] }
      },
      { id: "tr-scoped-R14-A11", result: "passed", kind: "comment", comment: "Confirmed" },
      {
        id: "tr-scoped-R14-A12",
        caseId: "tr-scoped-C8",
        result: "skipped",
        testRail: { statusId: 7, status: "Not applicable" }
      }
    ]);
    expect(results[2]?.testRail?.statusId).toBeUndefined();
    expect(calls).toEqual(
      connection.deployment === "cloud"
        ? [
            "get_tests/14",
            "get_tests/14&offset=2",
            "get_results_for_run/14",
            "get_results_for_run/14&offset=2",
            "get_results_for_run/14&offset=4"
          ]
        : ["get_tests/14", "get_results_for_run/14"]
    );
  }
);

it("replays generated shuffled and overlapping pages deterministically after each attempt or note", async () => {
  let seed = 78143;
  function pick(count: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % count;
  }
  const options = scope([imported(7), imported(8)]);
  const rows: Row[] = [];
  const verdicts = ["untested", "untested"];
  const expected: { id: number; result: string; caseId: string }[] = [];
  const names = ["", "passed", "blocked", "untested", "retest", "failed", "skipped", "skipped"];
  for (let i = 0; i < 36; i++) {
    const n = pick(2),
      id = i + 1,
      status = i % 4 ? pick(7) + 1 : 0;
    const event = {
      id,
      test_id: 43 + n,
      status_id: status || null,
      created_on: 100 + Math.floor(i / 4),
      comment: "Event " + i
    };
    if (status) verdicts[n] = names[status]!;
    expected.push({ id, result: verdicts[n]!, caseId: "tr-scoped-C" + (7 + n) });
    rows.push(event);
    if (i % 3 === 0) rows.push({ ...event });
    for (let j = rows.length - 1; j > 0; j--) {
      const k = pick(j + 1);
      [rows[j], rows[k]] = [rows[k]!, rows[j]!];
    }
    const { reader } = fixture([testRow, { id: 44, case_id: 8 }], rows, cloud, 1 + pick(10));
    const { run, results } = await readRun(reader, runRow, options);
    expect(run.cases.map((item) => item.result)).toEqual(verdicts);
    expect(
      results.map((item) => ({
        id: item.testRail?.resultId,
        result: item.result,
        caseId: item.caseId
      }))
    ).toEqual(expected);
    expect(new Set(results.map((item) => item.id)).size).toBe(i + 1);
  }
});

it("keeps the authoritative snapshot separate from the verdict effective at each note", async () => {
  const { reader } = fixture(
    [{ ...testRow, status_id: 4 }],
    [
      { ...resultRow, id: 10, comment: "Failed" },
      { ...resultRow, id: 9, created_on: 102, status_id: null, comment: "" },
      { ...resultRow, id: 20, created_on: 99, status_id: null, comment: "Note" }
    ]
  );
  const { run, results } = await readRun(reader, runRow, scope());
  expect(results.map((item) => item.result)).toEqual(["untested", "failed", "failed"]);
  expect(run.cases[0]?.result).toBe("retest");
  expect(run.cases[0]?.comment).toBeUndefined();
  expect(run.status).toBe("open");
  expect(run.testPlanId).toBeUndefined();
});

it("requires the same source, destination, origin ID and manual case marker and never links by title or key", async () => {
  const other = imported(8);
  const invalid: Partial<TestCaseRecord>[] = [
    { manual: false },
    { projectId: "unrelated" },
    { id: "tr-other-C7" },
    { testRailImport: { ...imported(7).testRailImport!, sourceProjectId: 3 } },
    { testRailImport: { ...imported(7).testRailImport!, caseId: 1 } },
    { manual: true, testKeys: ["C7"], customFields: { "TestRail ID": "C7" } }
  ];
  for (const [i, changes] of invalid.entries()) {
    const wrong = { ...imported(7), ...changes };
    if (i === invalid.length - 1) delete wrong.testRailImport;
    const options = scope([other]);
    options.cases.set("tr-scoped-C7", wrong);
    const { reader } = fixture(
      [testRow, { id: 44, case_id: 8 }, { id: 45, case_id: 7 }],
      [resultRow, { id: 51, test_id: 44, status_id: 2 }, { id: 52, test_id: 45, status_id: 1 }]
    );
    const result = await readRun(reader, runRow, options);
    expect(result.missing).toEqual([7]);
    expect(result.run.cases).toEqual([{ id: other.id, name: other.name, result: "blocked" }]);
    expect(result.results.map((item) => item.testRail?.resultId)).toEqual([51]);
  }
  const { reader, calls } = fixture([testRow], [resultRow]);
  expect(await readRun(reader, runRow, scope([]))).toMatchObject({
    run: { cases: [] },
    missing: [7],
    results: []
  });
  expect(calls).toEqual(["get_tests/14"]);
});

it("rejects orphaned, ambiguous or contradictory history and untrusted input without persisting a partial run", async () => {
  const bad: [Row[], Row[]][] = [
    [[{ ...testRow, project_id: 9 }], []],
    [[{ ...testRow, run_id: 7 }], []],
    [[testRow, { ...testRow, id: 55 }], []],
    [[testRow, { ...testRow, case_id: 8 }], []],
    [[testRow, { ...testRow, title: "Conflicting" }], []],
    [[{ ...testRow, title: cloud.apiKey }], []],
    [[{ ...testRow, status_id: 0 }], []],
    ...[
      { case_id: 9 },
      { test_id: 500 },
      { run_id: 13 },
      { project_id: 3 },
      { id: -1 },
      { id: Number.MAX_SAFE_INTEGER + 1 },
      { comment: cloud.apiKey },
      { comment: "bad\0text" },
      { created_on: -1 },
      { created_on: 123.1 },
      { status_id: "1" },
      { custom_step_results: [{ actual: cloud.apiKey }] },
      { custom_step_results: [{ status_id: 0 }] },
      {
        custom_step_results: [{ actual: "ok" }],
        custom_result_step_results: [{ actual: "conflict" }]
      }
    ].map((patch) => [[testRow], [{ ...resultRow, ...patch }]] as [Row[], Row[]]),
    [[testRow], [resultRow, { ...resultRow, comment: "Conflicting" }]],
    [
      [testRow, { id: 44, case_id: 8 }],
      [resultRow, { ...resultRow, test_id: 44, case_id: 8 }]
    ]
  ];
  for (const [tests, results] of bad) {
    const { reader } = fixture(tests, results);
    await expect(readRun(reader, runRow, scope())).rejects.toHaveProperty("reason");
  }
  for (const patch of [
    { plan_id: 3 },
    { project_id: 3 },
    { config_ids: [-1] },
    { created_on: NaN },
    { name: "" },
    { description: cloud.apiKey },
    { is_completed: "true" }
  ]) {
    const { reader, calls } = fixture([testRow], [resultRow]);
    await expect(readRun(reader, { ...runRow, ...patch }, scope())).rejects.toHaveProperty(
      "reason"
    );
    expect(calls).toHaveLength(0);
  }
});

it("bounds counts before importing over-limit histories and runs", async () => {
  const rows = Array.from({ length: maxRunCases }, (_, i) => ({ id: i + 1, case_id: i + 1 }));
  const attempts = Array.from({ length: 50000 }, (_, i) => ({
    id: i + 1,
    test_id: 3,
    status_id: 1
  }));
  const { reader } = fixture(rows, attempts);
  const page = await readRun(reader, runRow, scope());
  expect(page.missing).toHaveLength(maxRunCases - 1);
  expect(page.run.cases).toHaveLength(1);
  expect(page.results).toHaveLength(0);
  rows.push({ id: maxRunCases + 1, case_id: 1 });
  await expect(readRun(fixture(rows, []).reader, runRow, scope())).rejects.toHaveProperty(
    "reason",
    "import_limit"
  );
  attempts.push({ id: 50001, test_id: 3, status_id: 1 });
  await expect(
    readRun(fixture(rows.slice(0, 7), attempts).reader, runRow, scope())
  ).rejects.toHaveProperty("reason", "import_limit");
});

it("limits cumulative UTF-8 bytes even when each individual event is valid", async () => {
  const { reader } = fixture([], []);
  const comment = "я".repeat(50000);
  vi.spyOn(reader, "list").mockImplementation(async function* (path) {
    if (path === "get_tests/14") yield testRow;
    else for (let id = 1; id <= 350; id++) yield { ...resultRow, id, comment };
  });
  await expect(readRun(reader, runRow, scope())).rejects.toHaveProperty("reason", "import_limit");
});

it("validates TestRail parent names, timestamps and completion flags at the boundaries", () => {
  const { reader } = fixture([], []);
  expect(railName(reader, "x".repeat(200))).toHaveLength(200);
  expect(() => railName(reader, "x".repeat(201), "invalid_plan")).toThrow("invalid_plan");
  expect(() => railName(reader, cloud.apiKey)).toThrow("invalid_run");
  expect(railTime(0)).toBe("1970-01-01T00:00:00.000Z");
  expect(railTime(253402300799)).toBe("9999-12-31T23:59:59.000Z");
  for (const value of [-1, 253402300800, NaN, null, "1000"])
    expect(() => railTime(value)).toThrow("invalid_run");
  expect([true, 1, false, 0, null, undefined].map((value) => railClosed(value))).toEqual([
    true,
    true,
    false,
    false,
    false,
    false
  ]);
  expect(() => railClosed("0", "invalid_plan")).toThrow("invalid_plan");
});
