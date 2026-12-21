import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createProject } from "../appTestHelpers.js";
import { createAppStore, type AppStore } from "../store.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";

let app: FastifyInstance;
let store: AppStore;
let projectId: string;
const selector = { testCaseIds: ["two", "one", "two"] };
const defaultRun = { name: "Regression", selector };

beforeEach(async () => {
  store = createAppStore();
  app = await createApiApp(store);
  projectId = (await createProject(app)).id;
  store.testCases.set("one", {
    ...newTestCaseRecord(projectId, "one", { name: "Login" }),
    manual: true,
    tags: ["smoke"],
    automationId: "login.at"
  });
  store.testCases.set("two", {
    ...newTestCaseRecord(projectId, "two", { name: "Logout" }),
    manual: true
  });
});

afterEach(async () => {
  await app.close();
});

async function request(
  method: "POST" | "GET" | "PATCH" | "DELETE",
  path: string,
  payload?: Record<string, unknown>,
  status = method === "POST" && path !== "test-plans/preview" ? 201 : 200,
  headers: Record<string, string> = {},
  project = projectId
) {
  const response = await app.inject({
    method,
    url: "/api/v1/projects/" + project + "/" + path,
    headers,
    ...(payload ? { payload } : {})
  });
  expect(response.statusCode, method + " " + path + " " + response.body).toBe(status);
  return response.json();
}

describe("test planning", () => {
  it("freezes suite content, scopes baselines and accepts at most one configuration per group", async () => {
    const other = (await createProject(app)).id;
    const row = store.testCases.get("one")!;
    row.manualSteps = [{ action: "Start", expected: "Ready" }];
    const group = await request("POST", "configuration-groups", {
      name: "OS",
      values: ["Android", "iOS"]
    });
    const first = group.values[0].id;
    expect(await request("GET", "configuration-groups")).toEqual({ items: [group] });
    await request("POST", "configuration-groups", { name: "Bad", values: ["a", " A "] }, 400);
    await request("POST", "test-suites", { name: "Bad", caseIds: ["missing"] }, 400);
    const suite = await request("POST", "test-suites", { name: "App", caseIds: ["two", "one"] });
    expect((await request("GET", "test-suites")).items).toEqual([suite]);
    const options = { name: "1.0", suiteId: suite.id };
    await request("POST", "suite-baselines", options, 404, {}, other);
    const baseline = await request("POST", "suite-baselines", options);
    row.manualSteps[0]!.action = "Updated";
    row.name = "New";
    const frozen = await request("GET", "suite-baselines/" + baseline.id);
    expect(frozen.cases[1]).toMatchObject({
      name: "Login",
      manualSteps: [{ action: "Start", expected: "Ready" }]
    });
    expect(
      (await request("GET", "suite-baselines?suiteId=" + suite.id)).items[0]
    ).not.toHaveProperty("cases");
    const input = { name: "Frozen", baselineId: baseline.id, configurationIds: [first] };
    const run = await request("POST", "test-runs", input);
    expect(run.cases[1]).toMatchObject({ name: "Login", result: "untested" });
    expect(run.context).toMatchObject({
      suiteId: suite.id,
      baselineId: baseline.id,
      configurations: [{ group: "OS", name: "Android" }]
    });
    expect((await request("POST", "test-runs", options)).cases[1].name).toBe("New");
    await request("POST", "test-runs", { ...input, suiteId: suite.id }, 400);
    await request(
      "POST",
      "test-runs",
      { ...input, configurationIds: [first, group.values[1].id] },
      400
    );
    await request("POST", "test-runs", { ...input, configurationIds: ["missing"] }, 400);
    await request("POST", "test-runs", input, 400, {}, other);
    await request("GET", "suite-baselines/" + baseline.id, undefined, 404, {}, other);
    row.workflowStatus = "archived";
    await request("POST", "test-runs", input, 409);
    await request("POST", "test-runs", options, 409);
    expect(await request("GET", "test-runs/" + run.id)).toEqual(run);
    expect((await request("GET", "configuration-groups", undefined, 200, {}, other)).items).toEqual(
      []
    );
  });

  it("maintains latest grade and immutable history for generated edit, reset, close and reopen sequences", async () => {
    let seed = 127;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    const states = ["passed", "failed", "blocked", "retest", "skipped", "untested"];
    const run = await request("POST", "test-runs", defaultRun);
    const path = "test-runs/" + run.id;
    const history = path + "/results?caseId=one&limit=100";
    const log: unknown[] = [];
    let closed = false;
    let result = "untested";
    let comment = "";
    for (let i = 0; i < 80; i++) {
      const n = random() % 10;
      if (n === 0 || n === 1) {
        closed = n === 0;
        await request("PATCH", path, { status: closed ? "closed" : "open" });
      } else {
        const change = n < 8 ? { result: states[n - 2]! } : { comment: n === 8 ? "" : "note " + i };
        await request("PATCH", path, { caseId: "one", ...change }, closed ? 409 : 200);
        if (!closed) {
          result = change.result ?? result;
          comment = change.comment ?? comment;
          log.unshift({
            result,
            kind: change.result ? "result" : "comment",
            ...(comment ? { comment } : {})
          });
        }
      }
      const current = await request("GET", path);
      expect(current.status).toBe(closed ? "closed" : "open");
      expect(current.cases[1].result).toBe(result);
      expect(current.cases[1].comment ?? "").toBe(comment);
      expect(current.cases[0].result).toBe("untested");
      const page = await request("GET", history);
      expect(
        page.items.map(({ result, kind, comment }: Record<string, string>) => ({
          result,
          kind,
          ...(comment ? { comment } : {})
        }))
      ).toEqual(log);
    }
    expect(log.length).toBeGreaterThan(10);
  });

  it("preserves previous grades without inventing timestamps, pages parallel writes and protects bytes", async () => {
    const run = await request("POST", "test-runs", defaultRun);
    const path = "test-runs/" + run.id;
    const history = path + "/results?caseId=one";
    store.testRuns.get(run.id)!.cases[1]!.result = "failed";
    const original = (await request("GET", history)).items[0];
    expect(original.kind).toBe("legacy");
    expect(original).not.toHaveProperty("createdAt");
    for (const file of [
      { name: "../x", contentBase64: "AQI=" },
      { name: "x", contentBase64: "!!!!" }
    ]) {
      await request("PATCH", path, { caseId: "one", result: "passed", files: [file] }, 400);
    }
    const files = [{ name: "photo.png", contentBase64: "AQI=" }];
    await request("PATCH", path, { caseId: "one", result: "passed", files: files[0] }, 400);
    await request("PATCH", path, { caseId: "one", result: "retest", files });
    await Promise.all(
      ["a", "b", "c"].map((comment) => request("PATCH", path, { caseId: "one", comment }))
    );
    const page = await request("GET", history + "&limit=3");
    expect(page.nextOffset).toBe(3);
    expect(page.items.map((row: { comment: string }) => row.comment).sort()).toEqual([
      "a",
      "b",
      "c"
    ]);
    const tail = await request("GET", history + "&offset=3");
    expect(tail.items).toHaveLength(2);
    expect(tail.items[1]).toEqual(original);
    const file = tail.items[0].files[0];
    expect(file).toMatchObject({ name: "photo.png", size: 2 });
    expect(file).not.toHaveProperty("contentBase64");
    const uri = path + "/result-files/" + file.id;
    const download = await app.inject({
      method: "GET",
      url: "/api/v1/projects/" + projectId + "/" + uri
    });
    expect(download.rawPayload).toEqual(Buffer.from([1, 2]));
    const other = (await createProject(app)).id;
    await request("GET", history, undefined, 404, {}, other);
    await request("GET", uri, undefined, 404, {}, other);
    await request("GET", uri, undefined, 403, {
      "x-testhistory-project-scope": projectId,
      "x-testhistory-scopes": "projects:read"
    });
  });
  it("preserves all automation targets from preview in a run even when the case is relinked", async () => {
    const record = store.testCases.get("one")!;
    record.automationIds = ["login.at", "login.ios"];
    const body = { selector: { testCaseIds: ["one"] } };
    const preview = await request("POST", "test-plans/preview", body);
    const selected = {
      id: "one",
      name: "Login",
      automationId: "login.at",
      automationIds: ["login.at", "login.ios"]
    };
    expect(preview.items).toEqual([selected]);
    const run = await request("POST", "test-runs", { name: "Mobile", ...body });
    record.automationIds.pop();
    expect((await request("GET", "test-runs/" + run.id)).cases).toEqual([
      { ...selected, result: "untested" }
    ]);
  });

  it("previews dynamic plans and freezes names, identity and AT links at run creation", async () => {
    const body = { name: "Smoke", selector: { thql: 'tag = "smoke"' } };
    const plan = await request("POST", "test-plans", body);
    const preview = await request("POST", "test-plans/preview", { selector: body.selector });
    expect(preview).toEqual({
      items: [{ id: "one", name: "Login", automationId: "login.at" }],
      total: 1
    });
    store.testCases.get("two")!.tags = ["smoke"];
    const run = await request("POST", "test-runs", { name: "  Mobile  ", testPlanId: plan.id });
    expect(run).toMatchObject({ name: "Mobile", projectId, status: "open", testPlanId: plan.id });
    expect(run.cases).toEqual(
      expect.arrayContaining([
        { id: "one", name: "Login", automationId: "login.at", result: "untested" },
        { id: "two", name: "Logout", result: "untested" }
      ])
    );
    await request("PATCH", "test-plans/" + plan.id, { selector: { testCaseIds: ["two"] } });
    store.testCases.get("one")!.name = "New name";
    store.testCases.get("one")!.automationId = "new.at";
    store.testCases.get("two")!.workflowStatus = "archived";
    expect(await request("GET", "test-runs/" + run.id)).toEqual(run);
    expect(await request("GET", "test-runs")).toEqual({ items: [run], canWrite: true });
    await request("POST", "test-runs", { name: "Empty", testPlanId: plan.id }, 400);
    expect(
      await request("POST", "test-plans/preview", { selector: { testCaseIds: ["two"] } })
    ).toEqual({ items: [], total: 0 });
  });

  it("rejects malformed or empty selectors, inactive plans, and ambiguous sources without mutation", async () => {
    const plan = await request("POST", "test-plans", defaultRun);
    const path = "test-plans/" + plan.id;
    for (const bad of [
      { thql: "tag =" },
      { thql: "bogus = bad" },
      {},
      { tags: ["  "] },
      { testCaseIds: ["one"], tag: "smoke" },
      { tags: ["smoke"], testCaseIds: "one" },
      { tags: ["smoke"], testCaseIds: [] },
      { tags: ["smoke", " "] },
      { tags: ["smoke", 2] },
      { testCaseIds: ["one", " "] },
      { testCaseIds: ["one", false] },
      { testCaseIds: ["one"], thql: "   " }
    ]) {
      const body = { name: "Bad", selector: bad };
      await request("POST", "test-plans", body, 400);
      await request("PATCH", path, body, 400);
      await request("POST", "test-plans/preview", { selector: bad }, 400);
      await request("POST", "test-runs", body, 400);
    }
    expect(await request("GET", path)).toEqual(plan);
    await request("POST", "test-runs", { name: "No source" }, 400);
    await request("POST", "test-runs", { ...defaultRun, testPlanId: plan.id }, 400);
    await request("POST", "test-runs", { name: "   ", selector }, 400);
    for (const status of ["disabled", "archived"]) {
      await request("PATCH", path, { status });
      await request("POST", "test-runs", { name: "Inactive", testPlanId: plan.id }, 400);
    }
    expect(store.testRuns.size).toBe(0);
  });

  it("does not publish a failed plan edit and combines parallel edits from separate reads", async () => {
    const plan = await request("POST", "test-plans", defaultRun);
    const path = "test-plans/" + plan.id;
    const repo = store.repositories.testPlans;
    vi.spyOn(repo, "save").mockRejectedValueOnce(new Error("Cannot save"));
    await request("PATCH", path, { name: "Must not publish" }, 500);
    expect(await request("GET", path)).toEqual(plan);
    const find = repo.findById;
    vi.spyOn(repo, "findById").mockImplementation(async (projectId, id) => {
      const current = structuredClone(await find(projectId, id));
      await new Promise((resolve) => setImmediate(resolve));
      return current;
    });
    await Promise.all([
      request("PATCH", path, { name: "Updated" }),
      request("PATCH", path, { description: "New description" })
    ]);
    expect(await request("GET", path)).toMatchObject({
      name: "Updated",
      description: "New description",
      version: 3
    });
  });

  it("grades individual snapshot rows, keeps parallel edits and requires explicit reopening", async () => {
    const run = await request("POST", "test-runs", defaultRun);
    const path = "test-runs/" + run.id;
    expect(run.cases.map((item: { id: string }) => item.id)).toEqual(["two", "one"]);
    for (const patch of [
      {},
      { caseId: "one" },
      { result: "passed" },
      { comment: "alone" },
      { caseId: "one", result: "wrong" },
      { caseId: "unknown", result: "blocked", status: "closed" }
    ])
      await request("PATCH", path, patch, 400);
    expect(await request("GET", path)).toEqual(run);
    await Promise.all([
      request("PATCH", path, {
        caseId: "one",
        result: "failed",
        comment: "sensitive tester notes"
      }),
      request("PATCH", path, { caseId: "two", result: "passed" })
    ]);
    const graded = await request("GET", path);
    expect(graded.cases).toMatchObject([
      { id: "two", result: "passed" },
      { id: "one", result: "failed", comment: "sensitive tester notes" }
    ]);
    const closed = await request("PATCH", path, { status: "closed" });
    await request("PATCH", path, { caseId: "one", result: "passed" }, 409);
    await request("PATCH", path, { caseId: "one", comment: "" }, 409);
    await request("PATCH", path, { status: "open", caseId: "one", result: "passed" }, 409);
    expect(await request("GET", path)).toEqual(closed);
    await request("PATCH", path, { status: "open" });
    const cleared = await request("PATCH", path, { caseId: "one", comment: "" });
    expect(cleared.cases[1]).toMatchObject({ result: "failed" });
    expect(cleared.cases[1]).not.toHaveProperty("comment");
    expect(
      store.securityAuditEvents.filter((event) => event.type === "test-run.updated")
    ).toHaveLength(5);
    expect(JSON.stringify(store.securityAuditEvents)).not.toContain("sensitive tester notes");
  });

  it("filters milestones, validates calendar dates and protects closed assignments", async () => {
    for (const dueDate of ["2026-02-29", "2026-13-01", "12/31/2026", "0000-01-01"]) {
      await request("POST", "milestones", { name: "Invalid", dueDate }, 400);
    }
    const milestone = await request("POST", "milestones", {
      name: "  Release  ",
      description: "iOS",
      dueDate: "2028-02-29"
    });
    const milestoneId = milestone.id;
    const path = "milestones/" + milestoneId;
    expect(milestone).toMatchObject({
      projectId,
      name: "Release",
      description: "iOS",
      status: "open"
    });
    expect(await request("GET", "milestones")).toEqual({ items: [milestone], canWrite: true });
    const linked = await request("POST", "test-runs", { ...defaultRun, milestoneId });
    const free = await request("POST", "test-runs", defaultRun);
    expect((await request("GET", "test-runs?milestoneId=" + milestoneId)).items).toEqual([linked]);
    await request("PATCH", path, { dueDate: "2028-02-30", status: "closed" }, 400);
    const closed = await request("PATCH", path, {
      status: "closed",
      description: "",
      dueDate: null,
      name: "Released"
    });
    expect(closed).toMatchObject({ name: "Released", status: "closed" });
    expect(closed).not.toHaveProperty("dueDate");
    expect(closed).not.toHaveProperty("description");
    await request("POST", "test-runs", { ...defaultRun, milestoneId }, 409);
    await request("PATCH", "test-runs/" + free.id, { milestoneId, status: "closed" }, 409);
    expect(await request("GET", "test-runs/" + free.id)).toEqual(free);
    expect(await request("GET", "test-runs/" + linked.id)).toEqual(linked);
    const detached = await request("PATCH", "test-runs/" + linked.id, { milestoneId: null });
    expect(detached).not.toHaveProperty("milestoneId");
    await request("PATCH", path, { status: "open" });
    await request("PATCH", "test-runs/" + free.id, { milestoneId });
    expect(store.securityAuditEvents.map((event) => event.type)).toContain("milestone.updated");
  });

  it("does not expose foreign projects or accept cross-project assignments", async () => {
    const other = (await createProject(app)).id;
    const plan = await request("POST", "test-plans", defaultRun);
    const run = await request("POST", "test-runs", defaultRun);
    const foreign = await request("POST", "milestones", { name: "Other" }, 201, {}, other);
    const link = { milestoneId: foreign.id };
    await request("POST", "test-runs", { ...defaultRun, ...link }, 400);
    await request("PATCH", "test-runs/" + run.id, link, 400);
    await request("PATCH", "milestones/" + foreign.id, { status: "closed" }, 404);
    await request("GET", "test-runs/" + run.id, undefined, 404, {}, other);
    await request("PATCH", "test-runs/" + run.id, { status: "closed" }, 404, {}, other);
    await request("POST", "test-runs", { name: "Foreign", testPlanId: plan.id }, 400, {}, other);
    await request("POST", "test-runs", defaultRun, 400, {}, other);
    expect((await request("POST", "test-plans/preview", { selector }, 200, {}, other)).total).toBe(
      0
    );
    expect((await request("GET", "test-runs", undefined, 200, {}, other)).items).toEqual([]);
    expect((await request("GET", "milestones")).items).toEqual([]);
  });

  it("gates reads, previews and writes by project, scope and role with matching canWrite values", async () => {
    const headers = (role: string, scopes: string) => ({
      "x-testhistory-actor-id": "project-" + role,
      "x-testhistory-project-scope": projectId,
      "x-testhistory-scopes": scopes
    });
    await request(
      "PATCH",
      "settings/access",
      {
        memberships: ["owner", "editor", "viewer"].map((role) => ({
          id: "membership-" + role,
          subject: "project-" + role,
          displayName: role,
          role,
          status: "active",
          source: "manual",
          createdAt: "2026-06-03T00:00:00.000Z",
          updatedAt: "2026-06-03T00:00:00.000Z"
        }))
      },
      200,
      headers("owner", "settings:write")
    );
    const read = "test-cases:read";
    const both = "test-cases:read,test-cases:write";
    const noAccess = headers("viewer", "projects:read");
    await request("POST", "test-plans/preview", { selector }, 403, noAccess);
    await request("GET", "test-runs", undefined, 403, noAccess);
    await request("GET", "milestones", undefined, 403, noAccess);
    for (const [role, scopes, canWrite] of [
      ["viewer", both, false],
      ["editor", read, false],
      ["editor", both, true]
    ] as const) {
      const actor = headers(role, scopes);
      for (const path of ["test-plans", "test-runs", "milestones"]) {
        expect((await request("GET", path, undefined, 200, actor)).canWrite).toBe(canWrite);
      }
      await request("POST", "test-plans/preview", { selector }, 200, actor);
      const status = canWrite ? 201 : 403;
      await request("POST", "test-runs", defaultRun, status, actor);
      await request("POST", "milestones", { name: "Release" }, status, actor);
    }
    const run = Array.from(store.testRuns.values())[0]!;
    const milestone = Array.from(store.milestones.values())[0]!;
    await request(
      "PATCH",
      "test-runs/" + run.id,
      { status: "closed" },
      403,
      headers("viewer", both)
    );
    await request(
      "PATCH",
      "milestones/" + milestone.id,
      { status: "closed" },
      403,
      headers("editor", read)
    );
    expect(
      store.securityAuditEvents.find((event) => event.type === "test-run.created")?.actor
    ).toEqual({ type: "actor", actorId: "project-editor" });
  });
});
