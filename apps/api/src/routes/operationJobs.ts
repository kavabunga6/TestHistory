import { stabilityReport, type StabilityFilter } from "../operations/stabilityReport.js";
import { operationKinds, operationStates } from "@testhistory/contracts";
import type { Project } from "@testhistory/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { jobHistory, type JobFilter } from "../operations/jobHistory.js";
import { retryDelivery } from "../operations/retryDelivery.js";
import { sessionUser } from "../operations/access.js";
import type { AppStore } from "../store.js";
import { authorizeProjectMutation, authorizeProjectVisibilityRead } from "./project-auth.js";
import { readProjectSettings } from "./projectSettingsWrite.js";

function manager(request: FastifyRequest, store: AppStore, project: Project) {
  if (
    authorizeProjectMutation(
      request,
      project,
      "settings:write",
      ["owner", "maintainer"],
      "Cannot manage integrations"
    )
  )
    return;
  return sessionUser(request, store)?.id;
}

export function registerOperationJobs(app: FastifyInstance, store: AppStore) {
  const tags = ["projects"];
  app.get<{ Params: { projectId: string }; Querystring: StabilityFilter }>(
    "/api/v1/projects/:projectId/analytics/stability",
    {
      schema: {
        tags: ["analytics"],
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            kind: { type: "string", enum: ["flaky", "slow", "recovered"] },
            query: { type: "string", maxLength: 200 },
            limit: { type: "integer", minimum: 1, maximum: 100 },
            offset: { type: "integer", minimum: 0, maximum: 10000000 }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const project = await readProjectSettings(store, request.params.projectId);
      if (!project) return reply.code(404).send({ error: "project_not_found" });
      if (
        !sessionUser(request, store) ||
        authorizeProjectVisibilityRead(request, project, "analytics:read") ||
        authorizeProjectVisibilityRead(request, project, "results:read")
      )
        return reply.code(403).send({ error: "permission_denied" });
      return stabilityReport(store, project.id, request.query);
    }
  );
  app.get<{ Params: { projectId: string }; Querystring: JobFilter }>(
    "/api/v1/projects/:projectId/operations/jobs",
    {
      schema: {
        tags,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            kind: { type: "string", enum: operationKinds },
            state: { type: "string", enum: operationStates },
            limit: { type: "integer", minimum: 1, maximum: 100 },
            offset: { type: "integer", minimum: 0, maximum: 100000 }
          }
        }
      }
    },
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const id = sessionUser(request, store)?.id;
      if (!id) return reply.code(403).send({ error: "session_required" });
      const project = await readProjectSettings(store, request.params.projectId);
      if (!project) return reply.code(404).send({ error: "project_not_found" });
      if (authorizeProjectVisibilityRead(request, project, "launches:read"))
        return reply.code(403).send({ error: "permission_denied" });
      return jobHistory(store, project, id, !!manager(request, store, project), request.query);
    }
  );

  app.post<{ Params: { projectId: string; deliveryId: string }; Body: { revision: number } }>(
    "/api/v1/projects/:projectId/operations/deliveries/:deliveryId/retry",
    {
      schema: {
        tags,
        body: {
          type: "object",
          required: ["revision"],
          additionalProperties: false,
          properties: { revision: { type: "integer", minimum: 1 } }
        }
      }
    },
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      if (!sessionUser(request, store)?.id)
        return reply.code(403).send({ error: "session_required" });
      const result = await retryDelivery(
        store,
        request.params.projectId,
        request.params.deliveryId,
        request.body.revision,
        (project) => manager(request, store, project)
      ).catch(() => "failed");
      if (result === "queued") return reply.code(202).send({ status: "queued" });
      return reply
        .code(result === "denied" ? 403 : result === "failed" ? 503 : 409)
        .send({ error: result, redacted: true });
    }
  );
}
