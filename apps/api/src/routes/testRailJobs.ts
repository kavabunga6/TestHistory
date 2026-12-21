import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { TestRailConnection } from "@testhistory/contracts";
import type { RailJobGrant, RailJobRecord } from "@testhistory/domain";
import type { AppStore } from "../store.js";
import { actorIdHeader, projectTokenId } from "./project-auth.js";
import { getRequestUserPrincipal } from "../requestAuthContext.js";
import { projectParams } from "./testPlanningSchemas.js";
import { BackgroundJobs, jobStages, type StartJob } from "../testrail/backgroundJobs.js";
import { RailError } from "../testrail/client.js";

type Project = { projectId: string };
type Job = Project & { jobId: string };
type Query = {
  kind?: string;
  ownerId?: string;
  sourceId?: string;
  offset?: number;
  limit?: number;
};
const tags = ["integrations"];
const prefix = "/api/v1/projects/:projectId/integrations/testrail";
const base = prefix + "/jobs";
const uuid = { type: "string", format: "uuid" };
const params = {
  ...projectParams,
  required: ["projectId", "jobId"],
  properties: { ...projectParams.properties, jobId: uuid }
};
const string = { type: "string", minLength: 1, maxLength: 256 };
const connectionKeys = ["deployment", "baseUrl", "email", "apiKey"] as const;
const isConnection = (input: unknown): input is TestRailConnection =>
  !!input &&
  typeof input === "object" &&
  !Array.isArray(input) &&
  connectionKeys.every((k) => typeof (input as Record<string, unknown>)[k] === "string");
const bad = (reply: FastifyReply) => reply.code(400).send({ reason: "invalid_job_parameters" });

export function registerRailJobs(
  app: FastifyInstance,
  store: AppStore,
  active: Set<string>,
  fields: Record<keyof TestRailConnection | "sourceProjectId", object>,
  authorize: (
    request: FastifyRequest<{ Params: Project }>,
    reply: FastifyReply
  ) => string | undefined
) {
  const jobs = new BackgroundJobs(store, active, app.log);
  const repo = store.repositories.railMigration;
  app.addHook("onReady", async () => jobs.startRecovery());
  app.addHook("preClose", async () => jobs.close());
  const actor = (request: FastifyRequest) =>
    getRequestUserPrincipal(request)?.user.id ??
    (request.headers.authorization ? "system" : (actorIdHeader(request) ?? "system"));
  function grant(request: FastifyRequest, projectId: string): RailJobGrant {
    const principal = getRequestUserPrincipal(request);
    if (principal?.method === "session") return { kind: "session" };
    if (principal?.method === "personal-token" && principal.tokenId)
      return { kind: "personal-token", tokenId: principal.tokenId };
    if (!request.headers.authorization) return { kind: "trusted" };
    const id = projectTokenId(request, store.projects.get(projectId)!);
    if (!id) throw new RailError("access_revoked");
    return { kind: "project-token", tokenId: id };
  }
  const { baseUrl, deployment, email, apiKey, sourceProjectId } = fields;
  const connection = { baseUrl, deployment, email, apiKey };
  const start = {
    ...connection,
    sourceProjectId,
    mode: { type: "string", enum: ["preview", "apply"] },
    stages: {
      type: "array",
      minItems: 1,
      maxItems: jobStages.length,
      uniqueItems: true,
      items: { type: "string", enum: jobStages }
    },
    estimates: {
      type: "object",
      additionalProperties: false,
      properties: Object.fromEntries(
        jobStages.map((s) => [s, { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }])
      )
    },
    previousJobId: uuid
  };

  async function invoke(
    request: FastifyRequest,
    reply: FastifyReply,
    method: () => Promise<RailJobRecord>,
    code = 200
  ) {
    try {
      const job = jobs.view(await method(), actor(request));
      return reply.code(code).send({ job });
    } catch (error) {
      if (error instanceof Error && error.message === "Job version conflict")
        return reply.code(409).send({ reason: "migration_busy" });
      if (!(error instanceof RailError)) throw error;
      const reason = error.reason;
      if (reason === "access_revoked") return reply.code(403).send({ reason });
      if (reason === "encryption_required") return reply.code(503).send({ reason });
      const status =
        reason === "job_not_found"
          ? 404
          : [
                "invalid_job_state",
                "source_mismatch",
                "migration_busy",
                "connection_required"
              ].includes(reason)
            ? 409
            : 400;
      return reply.code(status).send({ reason });
    }
  }

  app.post<{ Params: Project; Body: StartJob }>(
    base,
    {
      bodyLimit: 8192,
      schema: {
        tags,
        params: projectParams,
        body: {
          type: "object",
          additionalProperties: false,
          required: [...connectionKeys, "sourceProjectId", "mode"],
          properties: start
        }
      },
      async preValidation(request, reply) {
        reply.header("cache-control", "no-store");
        const input = request.body;
        if (
          !isConnection(input) ||
          Object.keys(input).some((k) => !Object.hasOwn(start, k)) ||
          !Number.isSafeInteger(input.sourceProjectId) ||
          typeof input.mode !== "string" ||
          (input.stages !== undefined &&
            (!Array.isArray(input.stages) || !input.stages.every((s) => jobStages.includes(s)))) ||
          (input.estimates !== undefined &&
            (!input.estimates ||
              typeof input.estimates !== "object" ||
              Array.isArray(input.estimates) ||
              Object.entries(input.estimates).some(
                ([s, n]) => !jobStages.some((k) => k === s) || !Number.isSafeInteger(n)
              )))
        )
          return bad(reply);
      }
    },
    async (request, reply) => {
      const project = authorize(request, reply);
      if (!project) return reply;
      return invoke(
        request,
        reply,
        () => jobs.start(project, actor(request), request.body, grant(request, project)),
        202
      );
    }
  );
  app.get<{ Params: Project }>(
    base,
    { schema: { tags, params: projectParams } },
    async (request, reply) => {
      const project = authorize(request, reply);
      if (!project) return reply;
      return {
        items: (await jobs.list(project)).map((item) => jobs.view(item, actor(request), true))
      };
    }
  );
  app.get<{ Params: Job }>(
    base + "/:jobId",
    { schema: { tags, params } },
    async (request, reply) => {
      const project = authorize(request, reply);
      if (!project) return reply;
      return invoke(request, reply, () => jobs.get(project, request.params.jobId));
    }
  );
  for (const action of ["resume", "pause"] as const) {
    app.post<{ Params: Job; Body: Partial<TestRailConnection> }>(
      base + "/:jobId/" + action,
      {
        bodyLimit: 8192,
        schema: {
          tags,
          params,
          body: {
            type: "object",
            additionalProperties: false,
            properties: action === "resume" ? connection : {}
          }
        },
        async preValidation(request, reply) {
          reply.header("cache-control", "no-store");
          const body = request.body;
          if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            (Object.keys(body).length &&
              (action === "pause" ||
                !isConnection(body) ||
                Object.keys(body).some((k) => !Object.hasOwn(connection, k))))
          )
            return bad(reply);
        }
      },
      async (request, reply) => {
        const project = authorize(request, reply);
        if (!project) return reply;
        const id = request.params.jobId;
        return invoke(request, reply, () =>
          action === "pause"
            ? jobs.pause(project, id)
            : jobs.resume(
                project,
                id,
                actor(request),
                isConnection(request.body) ? request.body : undefined,
                grant(request, project)
              )
        );
      }
    );
  }

  app.get<{ Params: Project; Querystring: Query }>(
    prefix + "/archive",
    {
      schema: {
        tags,
        params: projectParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            kind: string,
            ownerId: string,
            sourceId: string,
            offset: { type: "integer", minimum: 0, maximum: 2147483647 },
            limit: { type: "integer", minimum: 1, maximum: 100 }
          }
        }
      }
    },
    async (request, reply) => {
      const project = authorize(request, reply);
      if (!project) return reply;
      const { offset = 0, limit = 25, ...filter } = request.query;
      const rows = await repo.listAssets(project, filter, offset, limit + 1);
      return {
        items: rows.slice(0, limit),
        ...(rows.length > limit ? { nextOffset: offset + limit } : {})
      };
    }
  );
  app.get<{ Params: Project & { assetId: string } }>(
    prefix + "/archive/:assetId/file",
    {
      schema: {
        tags,
        params: {
          ...projectParams,
          required: ["projectId", "assetId"],
          properties: { ...projectParams.properties, assetId: string }
        }
      }
    },
    async (request, reply) => {
      const project = authorize(request, reply);
      if (!project) return reply;
      const item = await repo.findAsset(project, request.params.assetId);
      const bytes =
        item?.kind === "file" && item.name ? await repo.readBlob(project, item.id) : undefined;
      if (!bytes || !item?.name) return reply.code(404).send({ reason: "file_not_found" });
      const name = encodeURIComponent(item.name).replace(
        /['()*]/g,
        (c) => "%" + c.charCodeAt(0).toString(16)
      );
      return reply
        .type("application/octet-stream")
        .header("x-content-type-options", "nosniff")
        .header("content-disposition", "attachment; filename*=UTF-8''" + name)
        .send(Buffer.from(bytes));
    }
  );
}
