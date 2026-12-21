import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  appendSecurityAuditEvent,
  createSecurityAuditEvent,
  legacyResult,
  type BaselineCase,
  type TestSuite,
  type SuiteBaseline,
  type ConfigurationGroup
} from "@testhistory/domain";
import type { AppStore } from "../store.js";
import { actorIdHeader } from "./project-auth.js";
import { planningProject } from "./testPlanningAccess.js";
import { projectParams, maxRunCases } from "./testPlanningSchemas.js";
import { resolveCaseSelector } from "./caseSelector.js";
import { linkedResults } from "../testrail/linkedDetails.js";

const base = "/api/v1/projects/:projectId";
const text = { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" };
const caseId = { ...text, maxLength: 2048 };
const schema = { tags: ["test-runs"], params: projectParams };
type Params = { projectId: string };
const body = (extra: Record<string, unknown>) => ({
  ...schema,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["name", ...Object.keys(extra)],
    properties: { name: text, ...extra }
  }
});
const identity = (projectId: string, name: string) => ({
  id: crypto.randomUUID(),
  projectId,
  name: name.trim(),
  createdAt: new Date().toISOString()
});

async function create(
  store: AppStore,
  request: FastifyRequest,
  reply: FastifyReply,
  value: TestSuite | SuiteBaseline | ConfigurationGroup
) {
  const type =
    "caseIds" in value ? "test-suite" : "cases" in value ? "suite-baseline" : "configuration-group";
  const event = createSecurityAuditEvent({
    projectId: value.projectId,
    type: "test-inventory.created",
    outcome: "allowed",
    occurredAt: value.createdAt,
    actor: { type: "actor", actorId: actorIdHeader(request) ?? "system" },
    resource: { type, id: value.id, name: value.name }
  });
  await store.transaction(async ({ testInventory, securityAudit }) => {
    if ("caseIds" in value) await testInventory.addSuite(value);
    else if ("cases" in value) await testInventory.addBaseline(value);
    else await testInventory.addGroup(value);
    await securityAudit.append({
      ...event,
      createdAt: event.occurredAt,
      updatedAt: event.occurredAt,
      version: 1
    });
  });
  if (store.driver === "postgres") {
    const events = appendSecurityAuditEvent(store.securityAuditEvents, event);
    store.securityAuditEvents.splice(0, store.securityAuditEvents.length, ...events);
  }
  return reply.code(201).send(value);
}

export function registerTestInventory(app: FastifyInstance, store: AppStore) {
  const repo = store.repositories.testInventory;
  const groups = base + "/configuration-groups",
    suites = base + "/test-suites",
    baselines = base + "/suite-baselines";
  app.get<{ Params: Params }>(groups, { schema }, async (request, reply) => {
    const p = planningProject(store, request, reply);
    if (p) return { items: await repo.listGroups(p.id) };
  });
  app.post<{ Params: Params; Body: { name: string; values: string[] } }>(
    groups,
    { schema: body({ values: { type: "array", minItems: 1, maxItems: 200, items: text } }) },
    async (request, reply) => {
      const p = planningProject(store, request, reply, true);
      if (!p) return;
      const values = request.body.values.map((name) => ({
        id: crypto.randomUUID(),
        name: name.trim()
      }));
      if (new Set(values.map((v) => v.name.toLowerCase())).size !== values.length)
        return reply.code(400).send({ message: "Duplicate configuration" });
      return create(store, request, reply, { ...identity(p.id, request.body.name), values });
    }
  );
  app.get<{ Params: Params }>(suites, { schema }, async (request, reply) => {
    const p = planningProject(store, request, reply);
    if (p) return { items: await repo.listSuites(p.id) };
  });
  app.post<{ Params: Params; Body: { name: string; caseIds: string[] } }>(
    suites,
    {
      schema: body({
        caseIds: { type: "array", maxItems: maxRunCases, uniqueItems: true, items: caseId }
      })
    },
    async (request, reply) => {
      const p = planningProject(store, request, reply, true);
      if (!p) return;
      const { name } = request.body;
      const caseIds = request.body.caseIds.map((value) => value.trim());
      if (
        caseIds.length &&
        (await resolveCaseSelector(store, p.id, { testCaseIds: caseIds })).length !== caseIds.length
      )
        return reply.code(400).send({ message: "Unknown or inactive suite case" });
      return create(store, request, reply, { ...identity(p.id, name), caseIds });
    }
  );
  app.get<{ Params: Params; Querystring: { suiteId: string } }>(
    baselines,
    {
      schema: {
        ...schema,
        querystring: { type: "object", required: ["suiteId"], properties: { suiteId: text } }
      }
    },
    async (request, reply) => {
      const p = planningProject(store, request, reply);
      if (p) return { items: await repo.listBaselines(p.id, request.query.suiteId) };
    }
  );
  app.post<{ Params: Params; Body: { name: string; suiteId: string } }>(
    baselines,
    { schema: body({ suiteId: text }) },
    async (request, reply) => {
      const p = planningProject(store, request, reply, true);
      if (!p) return;
      const { suiteId, name } = request.body;
      const suite = await repo.findSuite(p.id, suiteId);
      if (!suite) return reply.code(404).send({ message: "Suite not found" });
      const items = suite.caseIds.length
        ? await resolveCaseSelector(store, p.id, { testCaseIds: suite.caseIds })
        : [];
      if (items.length !== suite.caseIds.length)
        return reply.code(409).send({ message: "Suite contains missing or archived cases" });
      const cases: BaselineCase[] = [];
      let bytes = 0;
      for (const item of items) {
        const row = store.testCases.get(item.id);
        const frozen: BaselineCase = { ...item };
        if (row?.projectId === p.id) {
          for (const field of [
            "manualSteps",
            "precondition",
            "caseProperties",
            "caseFiles",
            "scenario",
            "expectedResult",
            "description",
            "customFields",
            "updatedAt"
          ] as const) {
            if (row[field] !== undefined) Object.assign(frozen, { [field]: row[field] });
          }
        }
        bytes += Buffer.byteLength(JSON.stringify(frozen));
        if (bytes > 16 * 1024 * 1024)
          return reply.code(413).send({ message: "Suite baseline exceeds 16 MiB" });
        cases.push(frozen);
      }
      return create(store, request, reply, { ...identity(p.id, name), suiteId, cases });
    }
  );
  app.get<{ Params: Params & { baselineId: string } }>(
    baselines + "/:baselineId",
    {
      schema: {
        ...schema,
        params: {
          type: "object",
          required: ["projectId", "baselineId"],
          properties: { ...projectParams.properties, baselineId: text }
        }
      }
    },
    async (request, reply) => {
      const p = planningProject(store, request, reply);
      if (!p) return;
      return (
        (await repo.findBaseline(p.id, request.params.baselineId)) ??
        reply.code(404).send({ message: "Baseline not found" })
      );
    }
  );
  const run = base + "/test-runs/:runId";
  const runParams = {
    type: "object",
    required: ["projectId", "runId"],
    properties: { ...projectParams.properties, runId: text }
  };
  app.get<{
    Params: Params & { runId: string };
    Querystring: { caseId: string; limit?: number; offset?: number };
  }>(
    run + "/results",
    {
      schema: {
        ...schema,
        params: runParams,
        querystring: {
          type: "object",
          required: ["caseId"],
          properties: {
            caseId,
            limit: { type: "integer", minimum: 1, maximum: 100 },
            offset: { type: "integer", minimum: 0, maximum: 2147483647 }
          }
        }
      }
    },
    async (request, reply) => {
      const p = planningProject(store, request, reply);
      if (!p) return;
      const { caseId, limit = 50, offset = 0 } = request.query;
      const { runId } = request.params;
      const items = await repo.listResults(p.id, runId, caseId, limit + 1, offset);
      if (items.length === 0) {
        const run = await store.repositories.testRuns.findById(p.id, runId);
        const row = run?.cases.find((c) => c.id === caseId);
        if (!row) return reply.code(404).send({ message: "Run case not found" });
        if (!offset && !run?.context?.testRail) items.push(...legacyResult(row));
      }
      return {
        items: await linkedResults(repo, p.id, runId, items.slice(0, limit)),
        ...(items.length > limit ? { nextOffset: offset + limit } : {})
      };
    }
  );
  app.get<{ Params: Params & { runId: string; fileId: string } }>(
    run + "/result-files/:fileId",
    {
      schema: {
        ...schema,
        params: {
          ...runParams,
          required: [...runParams.required, "fileId"],
          properties: { ...runParams.properties, fileId: text }
        }
      }
    },
    async (request, reply) => {
      const p = planningProject(store, request, reply);
      if (!p) return;
      const content = await repo.readFile(p.id, request.params.runId, request.params.fileId);
      if (!content) return reply.code(404).send({ message: "File not found" });
      return reply
        .type("application/octet-stream")
        .header("content-disposition", "attachment")
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff")
        .send(Buffer.from(content, "base64"));
    }
  );
}
