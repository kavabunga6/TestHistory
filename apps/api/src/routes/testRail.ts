import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { TestRailConnection } from "@testhistory/contracts";
import type { AppStore } from "../store.js";
import { getRequestUserPrincipal } from "../requestAuthContext.js";
import {
  actorIdHeader,
  authorizeProjectMutation,
  hasProjectAuthSignals,
  principalMembership
} from "./project-auth.js";
import { projectParams } from "./testPlanningSchemas.js";
import { analyzeRail, listRailProjects } from "../testrail/analyze.js";
import { RailError, TestRailReader } from "../testrail/client.js";
import { importCases, type ImportOptions } from "../testrail/importCases.js";
import { importRuns, type RunImportOptions } from "../testrail/importRuns.js";
import { importDetails, type DetailOptions } from "../testrail/importDetails.js";
import { importAuthoring } from "../testrail/importAuthoring.js";
import {
  ProjectImports,
  projectStages,
  type ProjectImportOptions
} from "../testrail/importProject.js";
import { planningProject } from "./testPlanningAccess.js";
import { registerRailJobs } from "./testRailJobs.js";

type Input = TestRailConnection & { sourceProjectId?: number; detailed?: boolean };
const schema = {
  tags: ["integrations"],
  params: projectParams,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["baseUrl", "deployment", "email", "apiKey"],
    properties: {
      deployment: { type: "string", enum: ["cloud", "server"] },
      baseUrl: { type: "string", minLength: 1, maxLength: 2048 },
      email: { type: "string", minLength: 1, maxLength: 320 },
      apiKey: { type: "string", minLength: 1, maxLength: 2048, writeOnly: true },
      sourceProjectId: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
      detailed: { type: "boolean" }
    }
  }
};

const importSchema = {
  ...schema,
  body: {
    ...schema.body,
    required: [...schema.body.required, "sourceProjectId", "mode"],
    properties: {
      ...schema.body.properties,
      mode: { type: "string", enum: ["preview", "apply"] },
      cursor: {
        type: "object",
        additionalProperties: false,
        required: ["suiteId", "pageOffset", "skip"],
        properties: {
          suiteId: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
          pageOffset: { type: "integer", minimum: 0, maximum: 1000000 },
          skip: { type: "integer", minimum: 0, maximum: 1000000 }
        }
      },
      offset: { type: "integer", minimum: 0, maximum: 1000000 },
      limit: { type: "integer", minimum: 1, maximum: 100 }
    }
  }
};

const projectImportSchema = {
  ...importSchema,
  body: {
    ...importSchema.body,
    properties: {
      ...schema.body.properties,
      mode: importSchema.body.properties.mode,
      stages: {
        type: "array",
        minItems: 1,
        maxItems: projectStages.length,
        uniqueItems: true,
        items: { type: "string", enum: projectStages }
      },
      continuation: {
        type: "string",
        pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
      }
    }
  }
};

const runImportSchema = {
  ...importSchema,
  body: {
    ...importSchema.body,
    properties: {
      ...importSchema.body.properties,
      limit: { type: "integer", minimum: 1, maximum: 25 },
      cursor: {
        type: "object",
        additionalProperties: false,
        required: ["phase", "pageOffset", "skip", "seenActive"],
        properties: {
          phase: { type: "string", enum: ["plans", "runs", "active"] },
          seenActive: { type: "boolean" },
          pageOffset: importSchema.body.properties.cursor.properties.pageOffset,
          skip: importSchema.body.properties.cursor.properties.skip
        }
      }
    }
  }
};

const detailsSchema = {
  ...importSchema,
  body: {
    ...importSchema.body,
    properties: {
      ...schema.body.properties,
      mode: importSchema.body.properties.mode,
      offset: importSchema.body.properties.offset,
      limit: { type: "integer", minimum: 1, maximum: 100 }
    }
  }
};
function integrationProject(
  store: AppStore,
  request: FastifyRequest<{ Params: { projectId: string } }>,
  reply: FastifyReply
) {
  reply.header("cache-control", "no-store");
  if (!hasProjectAuthSignals(request)) {
    reply.code(401).send({ message: "Authentication required" });
    return;
  }
  const project = store.projects.get(request.params.projectId);
  if (!project) {
    reply.code(404).send({ message: "Project not found" });
    return;
  }
  const principal = getRequestUserPrincipal(request);
  if (principal?.method === "personal-token" && !principal.scopes?.includes("settings:write")) {
    reply.code(403).send({ message: "Missing settings scope" });
    return;
  }
  const denied = authorizeProjectMutation(
    request,
    project,
    "settings:write",
    ["owner", "maintainer"],
    "Cannot manage integrations"
  );
  if (denied) {
    reply.code(403).send(denied);
    return;
  }
  return project;
}
export function registerTestRail(app: FastifyInstance, store: AppStore) {
  const active = new Set<string>();
  registerRailJobs(app, store, active, schema.body.properties, (request, reply) => {
    const project = integrationProject(store, request, reply);
    if (!project) return;
    const user = getRequestUserPrincipal(request)?.user;
    if (user && user.role !== "admin") {
      const membership = principalMembership(project, user.id, user.email);
      if (membership?.role !== "owner" && membership?.role !== "maintainer") {
        reply.code(403).send({ message: "Cannot manage TestRail migration" });
        return;
      }
    }
    const denied = authorizeProjectMutation(
      request,
      project,
      "test-cases:write",
      ["owner", "maintainer"],
      "Cannot manage TestRail migration"
    );
    if (denied) {
      reply.code(403).send(denied);
      return;
    }
    return project.id;
  });
  const projectImports = new ProjectImports();
  app.addHook("onClose", async () => projectImports.close());
  app.get<{ Params: { projectId: string } }>(
    "/api/v1/projects/:projectId/integrations/testrail/fields",
    { schema: { tags: schema.tags, params: projectParams } },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      const project = planningProject(store, request, reply);
      if (!project) return reply;
      return { items: await store.repositories.caseAuthoring.listRailFields(project.id) };
    }
  );
  app.get<{ Params: { projectId: string } }>(
    "/api/v1/projects/:projectId/integrations/testrail/users",
    { schema: { tags: schema.tags, params: projectParams } },
    async (request, reply) => {
      const project = integrationProject(store, request, reply);
      if (!project) return reply;
      return { items: await store.repositories.testInventory.listRailUsers(project.id) };
    }
  );
  const schemas = {
    analyze: schema,
    "import-project": projectImportSchema,
    "import-cases": importSchema,
    "import-authoring": importSchema,
    "import-runs": runImportSchema,
    "import-details": detailsSchema
  };
  for (const action of [
    "analyze",
    "import-project",
    "import-cases",
    "import-runs",
    "import-details",
    "import-authoring"
  ] as const) {
    const importing = action !== "analyze";
    app.post<{
      Params: { projectId: string };
      Body: Input & Partial<ImportOptions | RunImportOptions> & Partial<ProjectImportOptions>;
    }>(
      "/api/v1/projects/:projectId/integrations/testrail/" + action,
      {
        schema: schemas[action],
        bodyLimit: 8192,
        async preValidation(request, reply) {
          const body = request.body;
          if (
            importing &&
            (!body ||
              (body.mode !== "preview" && body.mode !== "apply") ||
              (action === "import-project" &&
                ((body.stages !== undefined &&
                  (!Array.isArray(body.stages) ||
                    body.stages.some((stage) => typeof stage !== "string"))) ||
                  (body.continuation !== undefined && typeof body.continuation !== "string") ||
                  Object.hasOwn(body, "offset") ||
                  Object.hasOwn(body, "cursor") ||
                  Object.hasOwn(body, "limit") ||
                  Object.hasOwn(body, "stage"))) ||
              !Number.isSafeInteger(body.sourceProjectId) ||
              (body.offset !== undefined && !Number.isSafeInteger(body.offset)) ||
              (body.limit !== undefined && !Number.isSafeInteger(body.limit)))
          ) {
            return reply.code(400).send({ message: "Invalid TestRail import parameters" });
          }
        }
      },
      async (request, reply) => {
        const project = integrationProject(store, request, reply);
        if (!project) return reply;
        if (importing) {
          const cannotWrite = authorizeProjectMutation(
            request,
            project,
            "test-cases:write",
            ["owner", "maintainer"],
            "Cannot import TestRail data"
          );
          if (cannotWrite) return reply.code(403).send(cannotWrite);
        }
        if (active.has(project.id) || active.size >= 4)
          return reply.code(409).send({ message: "TestRail operation already running" });
        const controller = new AbortController();
        const cancel = () => controller.abort();
        reply.raw.once("close", cancel);
        active.add(project.id);
        try {
          if (
            importing &&
            store.driver === "postgres" &&
            (await store.repositories.railMigration.listJobs(project.id, 1))[0]?.job.status ===
              "running"
          )
            return reply.code(409).send({ reason: "migration_busy" });
          const reader = new TestRailReader(
            request.body,
            AbortSignal.any([controller.signal, AbortSignal.timeout(180000)])
          );
          const { sourceProjectId, detailed } = request.body;
          const actorId = actorIdHeader(request) ?? "system";
          if (action === "import-project") {
            return await projectImports.run(
              store,
              project.id,
              reader,
              request.body as ProjectImportOptions,
              actorId,
              request.log
            );
          }
          if (action === "import-authoring") {
            return {
              report: await importAuthoring(
                store,
                project.id,
                reader,
                request.body as ImportOptions,
                actorId,
                request.log
              )
            };
          }
          if (action === "import-details") {
            return {
              report: await importDetails(
                store,
                project.id,
                reader,
                request.body as DetailOptions,
                actorId,
                request.log
              )
            };
          }
          if (action === "import-runs") {
            return {
              report: await importRuns(
                store,
                project.id,
                reader,
                request.body as RunImportOptions,
                actorId
              )
            };
          }
          if (importing) {
            const options = request.body as Input & ImportOptions;
            return {
              report: await importCases(store, project.id, reader, options, actorId, request.log)
            };
          }
          if (sourceProjectId === undefined) return { projects: await listRailProjects(reader) };
          return { report: await analyzeRail(reader, sourceProjectId, detailed === true) };
        } catch (error) {
          if (!(error instanceof RailError)) throw error;
          if (error.reason === "invalid_continuation" || error.reason === "migration_busy")
            return reply.code(409).send({ reason: error.reason });
          if (error.reason === "projection_limit")
            return reply.code(413).send({ reason: error.reason });
          if (error.reason === "invalid_stages")
            return reply.code(400).send({ reason: error.reason });
          if (action === "import-project" && error.reason === "save_failed")
            return reply.code(500).send({ reason: error.reason });
          const code = ["http-401", "http-403", "invalid-credentials"].includes(error.reason)
            ? 422
            : ["invalid-url", "server-host", "cloud-host"].includes(error.reason)
              ? 400
              : error.reason === "http-429"
                ? 429
                : 502;
          return reply.code(code).send({ reason: error.reason });
        } finally {
          active.delete(project.id);
          reply.raw.off("close", cancel);
        }
      }
    );
  }
}
