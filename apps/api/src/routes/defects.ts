import { buildDefectClusters, applyDefectDispositionEvents } from "@testhistory/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppStore } from "../store.js";
import {
  loadProjectDefectDispositionEvents,
  registerDefectMutationRoutes
} from "./defectMutations.js";
import {
  actorIdHeader,
  authorizeDefectMuteProjectionRead,
  matchesDefectSearch,
  matchesDefectStatus,
  maxProjectionLimit,
  paginateProjection,
  parseProjectionPagination,
  selectDefectListLaunches,
  serializeDefectCluster,
  type DefectListQuery
} from "./defectsReadModel.js";
import { registerDefectMuteProjectionRoutes } from "./defectMuteProjectionRoutes.js";

export async function registerDefectRoutes(app: FastifyInstance, store: AppStore) {
  await registerDefectMutationRoutes(app, store);
  app.get(
    "/api/v1/defects",
    {
      attachValidation: true,
      schema: {
        tags: ["defects"],
        querystring: {
          type: "object",
          properties: {
            projectId: { type: "string" },
            status: {
              type: "string",
              enum: ["open", "closed", "resolved-ish", "new", "recurring"]
            },
            q: { type: "string" },
            search: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: maxProjectionLimit },
            cursor: { type: "string" }
          }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          400: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true }
        }
      }
    },
    async (request: FastifyRequest<{ Querystring: DefectListQuery }>, reply) => {
      if (request.validationError) {
        return reply.code(400).send({
          code: "defects.pagination.invalid",
          message: "invalid defect list query controls",
          redacted: true
        });
      }

      const query = request.query;
      const projectIds = query.projectId === undefined ? undefined : [query.projectId];
      if (query.projectId !== undefined && !store.projects.has(query.projectId)) {
        return reply.code(404).send({ message: "Project not found" });
      }

      if (query.projectId !== undefined) {
        const denial = authorizeDefectMuteProjectionRead(
          store,
          request,
          query.projectId,
          actorIdHeader(request)
        );
        if (denial !== undefined) {
          return reply.code(403).send(denial);
        }
      }

      const pagination = parseProjectionPagination(query);
      if (typeof pagination === "string") {
        return reply.code(400).send({
          code: "defects.pagination.invalid",
          message: pagination,
          redacted: true
        });
      }

      const launches = selectDefectListLaunches(store, projectIds);
      const dispositionEvents =
        query.projectId === undefined
          ? []
          : await loadProjectDefectDispositionEvents(store, query.projectId);
      const clusters = applyDefectDispositionEvents(
        buildDefectClusters(launches),
        dispositionEvents
      )
        .filter((cluster) => matchesDefectStatus(cluster, query.status))
        .filter((cluster) => matchesDefectSearch(cluster, query.q ?? query.search))
        .sort((left, right) => right.lastSeenAt.localeCompare(left.lastSeenAt));
      const page = paginateProjection(clusters, pagination.limit, pagination.offset);

      return {
        kind: "defect-list",
        ...(query.projectId !== undefined ? { projectId: query.projectId } : {}),
        page: page.metadata,
        items: page.items.map(serializeDefectCluster)
      };
    }
  );

  registerDefectMuteProjectionRoutes(app, store);
}
