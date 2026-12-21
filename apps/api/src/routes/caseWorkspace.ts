import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { CaseLibraryItem, CaseRevision } from "@testhistory/domain";
import type { AppStore, TestCaseRecord } from "../store.js";
import { serializeWrites } from "../serializeWrites.js";
import { actorIdHeader } from "./project-auth.js";
import { planningProject, planningWriteDenial } from "./testPlanningAccess.js";
import { caseContentError, casePropertiesSchema } from "./testCaseProperties.js";

function snapshot(record: TestCaseRecord) {
  const omit = new Set([
    "historyVersions",
    "testRailImport",
    "createdAt",
    "updatedAt",
    "id",
    "projectId",
    "manual",
    "editedFields",
    "previousWorkflowStatus"
  ]);
  return structuredClone({
    ...Object.fromEntries(
      Object.entries(record).filter(([field, value]) => !omit.has(field) && value !== undefined)
    ),
    ...(record.testRailImport?.authoring
      ? { testRailAuthoring: record.testRailImport.authoring }
      : {})
  }) as Record<string, unknown>;
}

export async function collectCaseRevisions(
  store: AppStore,
  record: TestCaseRecord,
  actorId: string,
  previous?: TestCaseRecord
) {
  const before = previous ? snapshot(previous) : {};
  const after = snapshot(record);
  const fields = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter(
    (key) => !isDeepStrictEqual(before[key], after[key])
  );
  if (!fields.length) return [];
  const common = { projectId: record.projectId, testCaseId: record.id };
  const items: CaseRevision[] = [];
  if (previous) {
    // Cases imported before their first edit have no authoring history yet.
    const repo = store.repositories.caseAuthoring;
    if (!(await repo.hasRevisions(record.projectId, record.id)))
      items.push({
        ...common,
        id: randomUUID(),
        action: "initial",
        actorId: "system",
        createdAt: previous.updatedAt,
        fields: [],
        snapshot: before
      });
  }
  const archived = (r: TestCaseRecord) =>
    r.workflowStatus === "archived" || r.workflowStatus === "deprecated";
  const action = !previous
    ? "created"
    : !archived(previous) && archived(record)
      ? "archived"
      : archived(previous) && !archived(record)
        ? "restored"
        : "edited";
  items.push({
    ...common,
    id: randomUUID(),
    action,
    actorId,
    createdAt: record.updatedAt,
    fields,
    snapshot: after
  });
  return items;
}

const text = (maxLength: number) => ({ type: "string", maxLength });
const name = { ...text(200), minLength: 1, pattern: "\\S" };
const step = {
  type: "object",
  additionalProperties: false,
  required: ["action", "expected"],
  properties: { action: { ...text(50000), pattern: "\\S" }, expected: text(50000) }
};
const content = {
  type: "object",
  required: ["manualSteps"],
  additionalProperties: false,
  properties: {
    manualSteps: { type: "array", maxItems: 500, items: step },
    description: text(50000),
    precondition: text(50000),
    expectedResult: text(50000),
    tags: { type: "array", items: text(500), maxItems: 200 },
    caseProperties: casePropertiesSchema,
    customFields: {
      type: "object",
      maxProperties: 100,
      propertyNames: { maxLength: 120, minLength: 1, pattern: "\\S" },
      additionalProperties: text(5000)
    }
  }
};
const tags = ["test-cases"];
const project = { type: "string", minLength: 1 };
const base = "/api/v1/projects/:projectId";
const library = base + "/case-library";
const revisions = base + "/test-cases/:testCaseId/revisions";
function params(...fields: string[]) {
  const required = ["projectId", ...fields];
  return {
    type: "object",
    required,
    properties: Object.fromEntries(required.map((key) => [key, project]))
  };
}
type Project = { projectId: string };
type Entry = Pick<CaseLibraryItem, "name" | "kind" | "content">;
type Edit = Partial<Pick<CaseLibraryItem, "name" | "content" | "archived">>;

async function validateLibraryInput(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as Partial<Entry & Edit> | undefined;
  if (!body) return;
  const keys =
    request.method === "POST" ? ["name", "kind", "content"] : ["name", "content", "archived"];
  if (
    Object.keys(body).some((key) => !keys.includes(key)) ||
    (body.name !== undefined && caseContentError({ name: body.name })) ||
    (body.archived !== undefined && typeof body.archived !== "boolean") ||
    (body.content !== undefined &&
      (caseContentError(body.content) ||
        Object.keys(body.content).some((key) => !Object.hasOwn(content.properties, key))))
  )
    return reply.code(400).send({ message: "Invalid library field or value" });
}

function valid(item: Entry, importedGroup = false) {
  const steps = item.content.manualSteps;
  if (
    item.kind === "step" &&
    ((importedGroup ? !steps.length : steps.length !== 1) || Object.keys(item.content).length !== 1)
  )
    return false;
  if (item.content.caseProperties?.template === "text" && steps.length > 1) return false;
  return steps.map((s) => s.action).join("\n").length <= 50000;
}

export function registerCaseWorkspace(app: FastifyInstance, store: AppStore) {
  const repo = store.repositories.caseAuthoring;
  async function saveItem(item: CaseLibraryItem, previous?: CaseLibraryItem) {
    if (previous?.testRail) await repo.saveLibrary(item, previous.updatedAt);
    else await repo.saveLibrary(item);
    try {
      store.flushPersistence?.();
    } catch (error) {
      if (previous) store.caseLibrary.set(previous.id, previous);
      else store.caseLibrary.delete(item.id);
      throw error;
    }
  }
  app.get<{ Params: Project }>(
    library,
    { schema: { tags, params: params() } },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      return {
        items: await repo.listLibrary(project.id),
        canWrite: !planningWriteDenial(request, project)
      };
    }
  );
  app.post<{ Params: Project; Body: Entry }>(
    library,
    {
      preValidation: validateLibraryInput,
      schema: {
        tags,
        params: params(),
        body: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "name", "content"],
          properties: { kind: { type: "string", enum: ["step", "template"] }, name, content }
        }
      }
    },
    async (request, reply) => {
      const project = planningProject(store, request, reply, true);
      if (!project) return reply;
      if (!valid(request.body))
        return reply.code(400).send({ message: "Invalid step or template" });
      const item: CaseLibraryItem = {
        ...request.body,
        name: request.body.name.trim(),
        id: randomUUID(),
        projectId: project.id,
        updatedAt: new Date().toISOString(),
        actorId: actorIdHeader(request) ?? "system",
        archived: false
      };
      await saveItem(item);
      return reply.code(201).send(item);
    }
  );
  app.patch<{ Params: Project & { itemId: string }; Body: Edit }>(
    library + "/:itemId",
    {
      preValidation: validateLibraryInput,
      schema: {
        tags,
        params: params("itemId"),
        body: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: { name, content, archived: { type: "boolean" } }
        }
      }
    },
    async (request, reply) => {
      const project = planningProject(store, request, reply, true);
      if (!project) return reply;
      return serializeWrites(store.caseLibrary, [request.params.itemId], async () => {
        const item = (await repo.listLibrary(project.id)).find(
          (x) => x.id === request.params.itemId
        );
        if (!item) return reply.code(404).send({ message: "Library item not found" });
        const next = {
          ...item,
          ...request.body,
          name: request.body.name?.trim() ?? item.name,
          updatedAt: new Date(Math.max(Date.now(), Date.parse(item.updatedAt) + 1)).toISOString(),
          actorId: actorIdHeader(request) ?? "system"
        };
        const group =
          !!item.testRail && item.kind === "step" && item.content.manualSteps.length > 1;
        if (
          !valid(next, group) ||
          (group && request.body.content && !isDeepStrictEqual(request.body.content, item.content))
        )
          return reply.code(400).send({ message: "Invalid step or template" });
        try {
          await saveItem(next, item);
        } catch (error) {
          if (error instanceof Error && error.message === "Library version conflict")
            return reply.code(409).send({ message: "Library item has changed" });
          throw error;
        }
        return next;
      });
    }
  );
  app.get<{ Params: Project & { testCaseId: string } }>(
    revisions,
    { schema: { tags, params: params("testCaseId") } },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      return { items: await repo.listRevisions(project.id, request.params.testCaseId) };
    }
  );
  app.get<{ Params: Project & { testCaseId: string; revisionId: string } }>(
    revisions + "/:revisionId",
    { schema: { tags, params: params("testCaseId", "revisionId") } },
    async (request, reply) => {
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      return (
        (await repo.getRevision(
          project.id,
          request.params.testCaseId,
          request.params.revisionId
        )) ?? reply.code(404).send({ message: "Revision not found" })
      );
    }
  );
}
