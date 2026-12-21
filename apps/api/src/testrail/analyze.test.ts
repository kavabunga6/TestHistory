import { afterEach, expect, it, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { analyzeRail, listRailProjects } from "./analyze.js";
import { TestRailReader } from "./client.js";

const cloud = {
  deployment: "cloud" as const,
  baseUrl: "https://team.testrail.io/",
  email: "tester@example.test",
  apiKey: "fictional-rail-key"
};
const server = {
  ...cloud,
  deployment: "server" as const,
  baseUrl: "https://team.example.test/qa/testrail/index.php"
};
const project = { id: 2, suite_mode: 2, name: "QA", is_completed: false };
const project2 = { ...project, id: 3, name: "Mobile" };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function fixture() {
  return new Map<string, unknown>(
    Object.entries({
      get_projects: [project, project2],
      "get_project/2": project,
      "get_suites/2": [
        { id: 10, is_master: true },
        { id: 11, is_baseline: true }
      ],
      "get_sections/2&suite_id=10": [{ id: 1 }],
      "get_sections/2&suite_id=11": [],
      "get_cases/2&suite_id=10": [
        { id: 1, custom_steps_separated: [{ shared_step_id: 9 }], title: cloud.apiKey }
      ],
      "get_cases/2&suite_id=11": [{ id: 2, is_deleted: 1 }],
      get_case_types: [{ id: 2 }],
      get_priorities: [{ id: 1 }],
      "get_configs/2": [{ id: 1, configs: [{ id: 11 }, { id: 12 }] }],
      "get_milestones/2": [{ id: 1 }],
      "get_users/2": [{ id: 4, email: cloud.email }],
      "get_shared_steps/2": [{ id: 9 }],
      "get_templates/2": [{ id: 2 }],
      get_statuses: [
        { id: 5, label: "Failed" },
        { id: 4, label: "Retest" },
        { id: 7, label: "Custom" }
      ],
      get_case_fields: [
        { id: 46, label: "Team", type_id: 6 },
        { id: 47, label: "Other", type_id: 1, configs: [{ context: { project_ids: [3] } }] }
      ],
      get_result_fields: [],
      "get_runs/2": [{ id: 7, is_completed: false }],
      "get_plans/2": [{ id: 6 }],
      "get_plan/6": {
        id: 6,
        entries: [{ id: "plan-1", runs: [{ id: 8, is_completed: true }, { id: 7 }] }]
      },
      "get_tests/7": [{ id: 70, case_id: 1 }],
      "get_tests/8": [{ id: 80, case_id: 2 }],
      "get_results_for_run/7": [
        { id: 1, test_id: 70, status_id: 5, comment: cloud.apiKey },
        { id: 2, test_id: 70, status_id: null }
      ],
      "get_results_for_run/8": [
        { id: 3, test_id: 80, status_id: 5 },
        { id: 4, test_id: 80, status_id: 4 }
      ],
      "get_history_for_case/1": [{ id: 48 }],
      "get_history_for_case/2": [],
      "get_attachments_for_case/1": [{ id: "a-1", size: 9 }],
      "get_attachments_for_test/80": [{ id: 2, size: 2200000 }],
      "get_attachments_for_run/8": [{ id: 2, size: 2200000 }]
    })
  );
}
function mock(data: Map<string, unknown>, config = cloud as typeof cloud | typeof server) {
  const paths: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const prefix =
        config.deployment === "cloud"
          ? "https://team.testrail.io/index.php?/api/v2/"
          : "https://team.example.test/qa/testrail/index.php?/api/v2/";
      expect(url.startsWith(prefix)).toBe(true);
      expect(init.method).toBe("GET");
      expect(init.redirect).toBe("manual");
      expect(new Headers(init.headers).get("authorization")).toBe(
        "Basic " + Buffer.from(cloud.email + ":" + cloud.apiKey).toString("base64")
      );
      const path = url.slice(prefix.length);
      paths.push(path);
      const value = data.get(path);
      if (value instanceof Response) return value.clone();
      if (value === undefined && !path.startsWith("get_attachments_for_"))
        throw new Error("Unmocked request " + path);
      return Response.json(value ?? []);
    })
  );
  return paths;
}
it.each([cloud, server])(
  "analyzes $deployment with baselines, plan runs, separate notes and unique attachments",
  async (input) => {
    vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "team.example.test");
    const data = fixture();
    const paths = mock(data, input);
    const reader = new TestRailReader(input, new AbortController().signal);
    expect(await listRailProjects(reader)).toHaveLength(2);
    const report = await analyzeRail(reader, 2, true);
    expect(report.issues).toEqual([]);
    expect(report.counts).toMatchObject({
      suites: 2,
      cases: 2,
      deletedCases: 1,
      caseFieldDefinitions: 1,
      baselines: 1,
      configurationGroups: 1,
      configurations: 2,
      runs: 2,
      tests: 2,
      results: 4,
      notes: 1,
      repeatResults: 1,
      changes: 1,
      attachments: 2,
      attachmentBytes: 2200009
    });
    expect(report.findings).toMatchObject({
      largeResultFiles: 1,
      customStatuses: 1,
      typedFields: 1,
      linkedSteps: 1
    });
    expect(report.fields).toEqual([{ scope: "case", name: "Team", typeId: 6 }]);
    expect(paths.filter((path) => path === "get_tests/7")).toHaveLength(1);
    expect(paths).toContain("get_attachments_for_plan_entry/6/plan-1");
    expect(paths.some((path) => path.startsWith("get_attachment/"))).toBe(false);
    expect(JSON.stringify(report)).not.toContain(cloud.apiKey);
    expect(JSON.stringify(report)).not.toContain(cloud.email);
  }
);
it("counts generated page partitions exactly, preserving filters and never following remote next hosts", async () => {
  for (const size of [0, 1, 2, 6, 9, 249, 250, 251, 500, 501]) {
    const data = fixture();
    const length = 1 + ((size * 13) % 93);
    for (let offset = 0; offset < Math.max(size, 1); offset += length) {
      const cases = Array.from({ length: Math.min(size - offset, length) }, (_, i) => ({
        id: 3 + offset + i
      }));
      data.set("get_cases/2&suite_id=10" + (offset ? "&offset=" + offset : ""), {
        limit: length,
        offset,
        size: cases.length,
        cases,
        _links: {
          next:
            offset + length < size
              ? "https://untrusted.invalid/api?offset=" + (offset + length)
              : null
        }
      });
    }
    const paths = mock(data);
    const report = await analyzeRail(
      new TestRailReader(cloud, new AbortController().signal),
      2,
      false
    );
    expect(report.status).toEqual("complete");
    expect(report.counts.cases).toEqual(size + 1);
    expect(report.skipped).toContain("attachments");
    expect(
      paths.some((path) => path.startsWith("get_attachments") || path.startsWith("get_history"))
    ).toBe(false);
  }
});
it("handles single-suite projects without suite filters, limits and incomplete pages without reporting success", async () => {
  const data = fixture();
  data.set("get_project/2", { ...project, suite_mode: 1 });
  data.set("get_cases/2", { cases: [{ id: 2 }], _links: { next: "?offset=0" } });
  data.set("get_sections/2", []);
  data.set("get_results_for_run/8", new Response("secret", { status: 403 }));
  data.set("get_shared_steps/2", { wrongKey: [] });
  data.set("get_history_for_case/2", new Response("forbidden", { status: 404 }));
  mock(data);
  const report = await analyzeRail(
    new TestRailReader(cloud, new AbortController().signal),
    2,
    true
  );
  expect(report.status).toBe("partial");
  expect(report.issues.map((i) => i.reason)).toEqual(
    expect.arrayContaining(["http-403", "pagination", "invalid-response", "http-404"])
  );
  expect(report.counts.changes).toBeUndefined();
  const limited = await analyzeRail(
    new TestRailReader(cloud, new AbortController().signal, 2),
    2,
    true
  );
  expect(limited.status).toBe("partial");
  expect(limited.requests).toBe(2);
  expect(limited.issues[0]?.reason).toBe("request-limit");
});
it("isolates rejected objects, continues with readable IDs and handles older attachment pages", async () => {
  const data = fixture();
  data.set("get_suites/2", [{ id: 9, project_id: 3 }, { id: 10 }, { id: 11 }]);
  data.set("get_case_fields", [{ id: 1, configs: [{ context: { project_ids: 2 } }] }]);
  data.set("get_results_for_run/7", new Response("access denied", { status: 403 }));
  data.set("get_attachments_for_case/1", {
    attachments: [{ id: 21, size: 7 }],
    _link: { next: "?offset=1" }
  });
  data.set("get_attachments_for_case/1&offset=1", {
    attachments: [{ id: 22, size: 9 }],
    _link: { next: null }
  });
  const paths = mock(data);
  const report = await analyzeRail(
    new TestRailReader(cloud, new AbortController().signal),
    2,
    true
  );
  expect(paths.some((path) => path.includes("suite_id=9"))).toBe(false);
  expect(report.status).toBe("partial");
  expect(report.counts).toMatchObject({ suites: 2, cases: 2, results: 2, attachments: 3 });
});

it("bounds rate retries and cancellation and rejects redirection, bad destinations and oversized pages", async () => {
  const network = vi
    .fn()
    .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "0" } }))
    .mockResolvedValueOnce(Response.json([project]))
    .mockResolvedValueOnce(
      new Response("", { status: 302, headers: { location: "https://other.invalid" } })
    )
    .mockResolvedValueOnce(new Response("a".repeat(16 * 1024 * 1024 + 1)));
  vi.stubGlobal("fetch", network);
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "");
  for (const baseUrl of [
    "http://team.testrail.io",
    "https://team.testrail.io.evil.test",
    "https://a:b@team.testrail.io",
    "https://team.testrail.io/?key=x"
  ])
    expect(() => new TestRailReader({ ...cloud, baseUrl }, new AbortController().signal)).toThrow();
  expect(() => new TestRailReader(server, new AbortController().signal)).toThrow();
  const control = new AbortController();
  const reader = new TestRailReader(cloud, control.signal);
  expect(await listRailProjects(reader)).toHaveLength(1);
  await expect(listRailProjects(reader)).rejects.toThrow("http-302");
  await expect(listRailProjects(reader)).rejects.toThrow("oversized-page");
  control.abort();
  await expect(listRailProjects(reader)).rejects.toThrow("deadline");
  expect(network).toHaveBeenCalledTimes(4);
});
it("protects the API, releases failed jobs, and never writes source data into project storage", async () => {
  const store = createAppStore();
  const app = await createApiApp(store);
  try {
    const { id } = await createProject(app);
    const url = "/api/v1/projects/" + id + "/integrations/testrail/analyze";
    const headers = {
      "x-testhistory-project-scope": id,
      "x-testhistory-actor-id": "project-owner",
      "x-testhistory-scopes": "settings:write"
    };
    const data = fixture();
    const paths = mock(data);
    const send = (h: Record<string, string>, payload: Record<string, unknown> = cloud) =>
      app.inject({ method: "POST", url, headers: h, payload });
    expect((await send({})).statusCode).toBe(401);
    expect((await send({ ...headers, "x-testhistory-scopes": "settings:read" })).statusCode).toBe(
      403
    );
    expect(paths).toHaveLength(0);
    data.set("get_projects", new Response(cloud.apiKey, { status: 401 }));
    const failed = await send(headers);
    expect(failed.statusCode).toBe(422);
    expect(failed.body).not.toContain(cloud.apiKey);
    data.set("get_projects", [project]);
    expect((await send(headers)).json().projects).toHaveLength(1);
    const analyzed = await send(headers, { ...cloud, sourceProjectId: 2 });
    expect(analyzed.json().report.status).toBe("complete");
    expect(analyzed.headers["cache-control"]).toBe("no-store");
    expect(
      store.testCases.size + store.testRuns.size + store.testSuites.size + store.manualResults.size
    ).toBe(0);
  } finally {
    await app.close();
  }
});
