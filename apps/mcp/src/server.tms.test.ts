import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "./server.js";
import type { JsonRpcResponse } from "./mcpTypes.js";

const origin = "https://testhistory.example";
const projectId = "p1";
const call = (name: string, args: Record<string, unknown>) =>
  handle({
    id: 103,
    jsonrpc: "2.0",
    method: "tools/call",
    params: { name: "testhistory." + name, arguments: args }
  });
function parsed(response: JsonRpcResponse) {
  expect(response.error).toBeUndefined();
  const result = response.result as { content: [{ text: string }] };
  return JSON.parse(result.content[0].text);
}

describe("MCP TMS argument, credential and output boundaries", () => {
  beforeEach(() => {
    vi.stubEnv("TESTHISTORY_API_URL", origin);
    vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects ambiguous writes and invalid selectors before any REST request", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const invalid: [string, Record<string, unknown>][] = [
      ["automation-coverage.get", {}],
      ["automation-coverage.get", { projectId, days: 14 }],
      ["automation-coverage.get", { projectId, days: "7" }],
      ["automation-coverage.get", { projectId, thql: "  " }],
      ["automation-coverage.get", { projectId, thql: "x".repeat(4001) }],
      ["automation-coverage.get", { projectId, filter: "manual" }],
      ["automation-coverage.get", { projectId, q: "x".repeat(2049) }],
      ["automation-coverage.get", { projectId, sort: "linked" }],
      ["automation-coverage.get", { projectId, order: "descending" }],
      ["automation-coverage.get", { projectId, limit: 501 }],
      ["automation-coverage.get", { projectId, limit: 0 }],
      ["automation-coverage.get", { projectId, offset: -1 }],
      ["automation-coverage.get", { projectId, cursor: "1" }],
      ["automation-coverage.get", { projectId, automationIds: ["write"] }],
      ["test-case.create", { name: "No project" }],
      ["test-case.create", { projectId, name: "bad field", caseProperties: { prio: "high" } }],
      [
        "test-case.create",
        { projectId, name: "bad step", manualSteps: [{ expected: "No action" }] }
      ],
      ["test-case.update", { projectId, testCaseId: "..", name: "Wrong path" }],
      ["test-case.update", { projectId, testCaseId: "c" }],
      ["test-case.update", { projectId, testCaseId: "c", expectedUpdatedAt: "now" }],
      ["test-case.update", { projectId, testCaseId: "c", automationIds: ["a", "a"] }],
      ["test-case.update", { projectId, testCaseId: "c", automationIds: ["a", ""] }],
      ["test-case.update", { projectId, testCaseId: "c", caseFiles: [] }],
      [
        "test-case.update",
        { projectId, testCaseId: "c", confirm: true, caseFiles: [{ path: "a.txt" }] }
      ],
      [
        "test-case.create",
        {
          projectId,
          name: "a",
          confirm: true,
          caseFiles: [{ name: "a.txt", mediaType: "text/plain", stepIndex: -1, base64: "YWJj" }]
        }
      ],
      ["test-case.update", { projectId, testCaseId: "c", name: "x", confirm: false }],
      ["test-case-revision.get", { projectId, testCaseId: "c", revisionId: ".." }],
      ["test-case-revisions.find", { projectId }],
      ["case-library.update", { projectId, itemId: "c", archived: true }],
      ["case-library.update", { projectId, itemId: "c", confirm: true }],
      [
        "case-library.create",
        { projectId, name: "x", kind: "template", content: { manualSteps: [] } }
      ],
      [
        "case-library.create",
        { projectId, name: "x", kind: "step", content: { manualSteps: [] }, confirm: true }
      ],
      ["test-case.get", { projectId, testCaseId: "." }],
      ["test-cases.find", { projectId, thql: "a", aql: "b" }],
      ["test-cases.find", { projectId, query: "a", q: "b" }],
      ["test-cases.find", { projectId, cursor: "1", offset: 1 }],
      ["test-cases.find", { projectId, limit: 501 }],
      ["test-cases.find", { projectId, actorId: "other" }],
      ["test-plan.create", { projectId, name: "Unknown", selector: { sql: "invalid" } }],
      ["test-plan.preview", { projectId, selector: {} }],
      ["test-plan.preview", { projectId, selector: { tags: ["   "] } }],
      ["test-plan.preview", { projectId, selector: { thql: "x".repeat(4001) } }],
      ["test-plan.update", { projectId, planId: "empty" }],
      ["test-run.create", { projectId, name: "No selector" }],
      [
        "test-run.create",
        { projectId, name: "Both sources", testPlanId: "a", selector: { testCaseIds: ["c"] } }
      ],
      ["test-run.update", { projectId, runId: "r", caseId: "c" }],
      ["test-run.update", { projectId, runId: "r", result: "passed" }],
      ["test-run.update", { projectId, runId: "r", comment: "Missing caseId" }],
      ["test-run.update", { projectId, runId: "r", caseId: "c", result: "broken" }],
      ["milestone.create", { projectId, name: "Bad date", dueDate: "2027-02-29" }],
      ["milestone.update", { projectId, milestoneId: "m" }],
      ["thql-filter.create", { projectId, name: "Bad scope", query: "tag = x", scope: "global" }],
      ["thql-filter.delete", { projectId, filterId: "f", confirm: false }],
      ["thql-filter.delete", { projectId, filterId: "f" }]
    ];
    for (const [name, args] of invalid) {
      expect(await call(name, args), name).toMatchObject({ id: 103, error: { code: -32602 } });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses a single project-scoped GET for coverage without repaginating or leaking secrets", async () => {
    const token = "fixture-credential";
    vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", token);
    const payload = {
      kind: "automation-coverage",
      projectId: "team/a",
      days: 90,
      total: 15,
      linked: 9,
      unlinked: 6,
      historyPartial: true,
      series: [
        { date: "2026-01-02", total: 13, linked: 7, partial: true },
        { date: "2026-01-03", total: 15, linked: 9 }
      ],
      page: { limit: 1, offset: 2, returned: 1, total: 4 },
      items: [{ id: "TC-7", name: "Order", automationIds: ["AT-3", "AT-6"], assignee: token }]
    };
    const fetch = vi.fn(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetch);
    const args = {
      projectId: payload.projectId,
      days: 90,
      thql: 'priority = "high"',
      filter: "linked",
      q: "AT + &",
      sort: "automationCount",
      order: "desc",
      limit: 1,
      offset: 2
    };
    const result = parsed(await call("automation-coverage.get", args));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      new URL(
        "/api/v1/projects/team%2Fa/automation-coverage?days=90&thql=priority+%3D+%22high%22&filter=linked&q=AT+%2B+%26&sort=automationCount&order=desc&limit=1&offset=2",
        origin
      ),
      { headers: { Authorization: "Bearer " + token }, redirect: "error" }
    );
    expect(result).toEqual({
      ...payload,
      items: [{ ...payload.items[0], assignee: "[redacted]" }]
    });
    expect(
      (await call("automation-coverage.get", { projectId, apiUrl: "https://other.example" })).error
        ?.code
    ).toBe(-32602);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("passes ordered automation links and version guards while keeping confirmation local", async () => {
    const fetch = vi.fn(async () => Response.json({ id: "c" }));
    vi.stubGlobal("fetch", fetch);
    const patch = {
      automationIds: ["login/a", "login/b"],
      expectedUpdatedAt: "2026-03-16T00:00:00.000Z"
    };
    parsed(await call("test-case.update", { projectId, testCaseId: "c", ...patch, confirm: true }));
    expect(fetch).toHaveBeenCalledWith(
      new URL("/api/v1/test-cases/c?projectId=p1", origin),
      expect.objectContaining({ method: "PATCH", body: JSON.stringify(patch) })
    );
    parsed(await call("test-cases.find", { projectId, folder: "", includeFolders: true }));
    expect(fetch).toHaveBeenLastCalledWith(
      new URL("/api/v1/test-cases?projectId=p1&folder=&includeFolders=true", origin),
      expect.anything()
    );
  });

  it("requires explicit server configuration and refuses arbitrary origins, credentials and redirects", async () => {
    const fetch = vi.fn(async () => Response.json({ name: "ok" }));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("TESTHISTORY_API_URL", undefined);
    const input = { projectId, name: "Case" };
    expect((await call("test-case.create", input)).error?.code).toBe(-32602);
    vi.stubEnv("TESTHISTORY_API_URL", origin);
    const apiUrl = "https://other.example";
    expect((await call("test-case.create", { ...input, apiUrl })).error?.code).toBe(-32602);
    vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", "fixture-credential");
    expect((await call("test-cases.find", { projectId, apiUrl })).error?.code).toBe(-32602);
    expect((await call("test-cases.find", {})).error?.code).toBe(-32602);
    expect(
      (await call("test-cases.find", { projectId, authorization: "not-an-option" })).error?.code
    ).toBe(-32602);
    expect(fetch).not.toHaveBeenCalled();
    await call("test-case.create", input);
    expect(fetch).toHaveBeenCalledWith(new URL("/api/v1/test-cases", origin), {
      method: "POST",
      body: JSON.stringify(input),
      redirect: "error",
      headers: { Authorization: "Bearer fixture-credential", "content-type": "application/json" }
    });
  });

  it("does not delete another project's filter, a personal filter or a non-case filter", async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        items: [
          { id: "wrong", scope: "project", projectId: "other", entity: "testCases" },
          { id: "personal", scope: "personal", projectId, entity: "testCases" },
          { id: "launches", scope: "project", projectId, entity: "launches" }
        ]
      })
    );
    vi.stubGlobal("fetch", fetch);
    for (const filterId of ["wrong", "personal", "launches"]) {
      expect(
        (await call("thql-filter.delete", { projectId, filterId, confirm: true })).error?.code
      ).toBe(-32602);
    }
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const args of fetch.mock.calls) {
      expect(args).toEqual([
        new URL("/api/v1/thql/filters?projectId=p1&entity=testCases", origin),
        { headers: {}, redirect: "error" }
      ]);
    }
  });

  it("encodes case IDs, limits history and strips masked values, signed URLs and storage paths", async () => {
    vi.stubEnv("TESTHISTORY_MCP_API_TOKEN", "fixture-credential");
    const fetch = vi.fn(async () =>
      Response.json({
        name: "Visible",
        testCase: {
          description: "echo fixture-credential",
          customFields: { password: "private-value" },
          links: [{ url: "https://cdn.example/a?X-Amz-Signature=private-value" }]
        },
        raw: { hidden: "private-value" },
        storageKey: "private-value",
        blob: "private-value",
        history: Array.from({ length: 101 }, () => ({
          launchId: "launch",
          resultUuid: "result",
          parameters: [
            { name: "address", mode: "hidden", value: "private-value" },
            { name: "phone", mode: "masked", value: "private-value" },
            { name: "region", value: "US" }
          ]
        }))
      })
    );
    vi.stubGlobal("fetch", fetch);
    const result = parsed(await call("test-case.get", { projectId, testCaseId: "login/test?#" }));
    expect(fetch).toHaveBeenCalledWith(
      new URL("/api/v1/test-cases/login%2Ftest%3F%23?projectId=p1", origin),
      expect.anything()
    );
    expect(result.history).toHaveLength(100);
    expect(result.historyPage).toMatchObject({ nextCursor: "100", total: 101 });
    expect(result.history[0].parameters[2].value).toBe("US");
    expect(JSON.stringify(result)).not.toMatch(
      /private-value|fixture-credential|storageKey|X-Amz-Signature/
    );
  });

  it("pages static selectors rather than returning all IDs with every plan", async () => {
    const plan = {
      name: "Smoke",
      selector: { testCaseIds: Array.from({ length: 21 }, (_, i) => "c" + i) }
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL) =>
        Response.json(input.pathname.endsWith("/test-plans") ? { items: [plan] } : plan)
      )
    );
    const list = parsed(await call("test-plans.find", { projectId, limit: 5 }));
    expect(list.items[0].selector.testCaseIds).toHaveLength(20);
    const cursor = list.items[0].testCaseIdsPage.nextCursor;
    expect(cursor).toBe("20");
    expect(
      parsed(await call("test-plan.get", { projectId, planId: "plan", cursor }))
    ).toMatchObject({
      selector: { testCaseIds: ["c20"] },
      testCaseIdsPage: { total: 21, nextCursor: null }
    });
  });

  it("does not expose service URLs, exception content or denied payloads", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("failure at internal-host"))
      .mockResolvedValueOnce(
        Response.json(
          {
            error: "PermissionDeniedError",
            requiredScopes: ["test-cases:write"],
            raw: "internal-host",
            signedUrl: "internal-host"
          },
          { status: 403 }
        )
      );
    vi.stubGlobal("fetch", fetch);
    const first = parsed(await call("test-case.create", { projectId, name: "Example" }));
    const second = parsed(await call("test-case.create", { projectId, name: "Example" }));
    expect(first).toMatchObject({ status: "unavailable" });
    expect(second).toMatchObject({
      status: "error",
      code: 403,
      permissionDenied: { requiredScopes: ["test-cases:write"] }
    });
    expect(JSON.stringify([first, second])).not.toMatch(/internal-host|testhistory\.example/);
  });
});
