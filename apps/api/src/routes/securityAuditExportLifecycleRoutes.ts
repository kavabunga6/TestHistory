import { replaySecurityAuditExportLifecycleEvents } from "@testhistory/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppStore } from "../store.js";
import {
  authorizeSecurityAuditExportLifecycleMaterializedRead,
  authorizeSecurityAuditExportLifecycleReplay,
  securityAuditReadScope
} from "./securityAuditAuth.js";
import {
  buildSecurityAuditExportLifecycleMaterializedDigest,
  buildSecurityAuditExportLifecycleMaterializedRecord,
  buildSyntheticSecurityAuditExportLifecycleEvents,
  digestLifecycleReplay,
  maxAuditLimit,
  paginateAudit,
  parseAuditPagination,
  toSecurityAuditExportLifecycleReplayItem
} from "./securityAuditHelpers.js";

type SecurityAuditExportLifecycleReplayQuery = {
  actorId?: string;
  limit?: number | string;
  cursor?: string;
};

type SecurityAuditExportLifecycleReplayParams = {
  projectId: string;
};

function readExportLifecycle(
  store: AppStore,
  request: FastifyRequest<{
    Params: SecurityAuditExportLifecycleReplayParams;
    Querystring: SecurityAuditExportLifecycleReplayQuery;
  }>,
  authorize: typeof authorizeSecurityAuditExportLifecycleReplay
) {
  const projectId = request.params.projectId.trim();
  const actorId = request.query.actorId?.trim();
  if (projectId.length === 0) {
    return { statusCode: 400, body: { message: "projectId is required", redacted: true } };
  }
  if (actorId === undefined || actorId.length === 0) {
    return { statusCode: 400, body: { message: "actorId is required", redacted: true } };
  }
  const project = store.projects.get(projectId);
  if (project === undefined) {
    return { statusCode: 404, body: { message: "Project not found" } };
  }

  const denial = authorize(request, project, actorId);
  if (denial !== undefined) return { statusCode: 403, body: denial };

  const pagination = parseAuditPagination(request.query);
  if (typeof pagination === "string") {
    return { statusCode: 400, body: { message: pagination, redacted: true } };
  }

  const syntheticEvents = buildSyntheticSecurityAuditExportLifecycleEvents(projectId);
  const projection = replaySecurityAuditExportLifecycleEvents(syntheticEvents, {
    projectId,
    actorId
  });
  return { projectId, actorId, pagination, projection, syntheticEvents };
}

export function registerSecurityAuditExportLifecycleRoutes(app: FastifyInstance, store: AppStore) {
  app.get<{
    Params: SecurityAuditExportLifecycleReplayParams;
    Querystring: SecurityAuditExportLifecycleReplayQuery;
  }>(
    "/api/v1/projects/:projectId/security/audit/export/lifecycle/replay/invariants",
    {
      schema: {
        tags: ["security"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: {
            projectId: { type: "string" }
          }
        },
        querystring: {
          type: "object",
          required: ["actorId"],
          properties: {
            actorId: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: maxAuditLimit },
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
    async (request, reply) => {
      const read = readExportLifecycle(store, request, authorizeSecurityAuditExportLifecycleReplay);
      if (read.statusCode !== undefined) return reply.code(read.statusCode).send(read.body);
      const { projectId, actorId, pagination, projection, syntheticEvents } = read;
      const page = paginateAudit(projection.requests, pagination.limit, pagination.offset);
      const pageItems = projection.requests.slice(
        pagination.offset,
        pagination.offset + pagination.limit
      );

      return {
        kind: "security-audit-export-lifecycle-replay-invariants",
        project: {
          id: projectId,
          scoped: true
        },
        actor: {
          id: actorId,
          scoped: true
        },
        access: {
          scope: securityAuditReadScope,
          projectScoped: true,
          actorScoped: true,
          mutation: false,
          redacted: true
        },
        replay: {
          status: projection.totalRequests === 0 ? "empty" : "replayed",
          eventCount: projection.events.length,
          requestCount: projection.totalRequests,
          duplicateCount: 0,
          ignoredCount: syntheticEvents.length - projection.events.length,
          projectionDigest: digestLifecycleReplay({
            projectId: projection.projectId,
            actorId: projection.actorId,
            requestIds: projection.requestIds,
            byStatus: projection.byStatus
          }),
          appendOnly: true,
          deterministic: true,
          recomputable: true,
          rawEventsExposed: false,
          rawRequestsExposed: false,
          providerNeutral: true
        },
        execution: {
          exportStarted: false,
          providerIntegration: false,
          providerEndpointContacted: false,
          credentialsResolved: false,
          signedUrlsIssued: false,
          destinationResolved: false
        },
        page,
        summary: {
          totalRequests: projection.totalRequests,
          ...projection.byStatus
        },
        invariants: {
          appendOnly: true,
          deterministic: true,
          projectScoped: true,
          actorScoped: true,
          redacted: true,
          mutationFree: true,
          providerNeutral: true,
          rawEventsExposed: false,
          rawRequestsExposed: false,
          providerEndpointsContacted: false,
          signedUrlsIssued: false,
          secretsExposed: false
        },
        items: pageItems.map(toSecurityAuditExportLifecycleReplayItem)
      };
    }
  );

  app.get<{
    Params: SecurityAuditExportLifecycleReplayParams;
    Querystring: SecurityAuditExportLifecycleReplayQuery;
  }>(
    "/api/v1/projects/:projectId/security/audit/export/lifecycle/replay/invariants/materialized",
    {
      schema: {
        tags: ["security"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: {
            projectId: { type: "string" }
          }
        },
        querystring: {
          type: "object",
          properties: {
            actorId: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: maxAuditLimit },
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
    async (request, reply) => {
      const read = readExportLifecycle(
        store,
        request,
        authorizeSecurityAuditExportLifecycleMaterializedRead
      );
      if (read.statusCode !== undefined) return reply.code(read.statusCode).send(read.body);
      const { projectId, actorId, pagination, projection } = read;
      const materializedAt =
        projection.requests
          .flatMap((record) => record.events.map((event) => event.occurredAt))
          .sort((left, right) => left.localeCompare(right))
          .at(-1) ?? "1970-01-01T00:00:00.000Z";
      const records = projection.requests.map((record) =>
        buildSecurityAuditExportLifecycleMaterializedRecord({
          projectId,
          actorId,
          materializedAt,
          record
        })
      );
      const page = paginateAudit(records, pagination.limit, pagination.offset);
      const pageItems = records.slice(pagination.offset, pagination.offset + pagination.limit);
      const materializationDigest = buildSecurityAuditExportLifecycleMaterializedDigest(records);

      return {
        kind: "security-audit-export-lifecycle-replay-invariant-materialized-read",
        project: {
          id: projectId,
          scoped: true
        },
        actor: {
          id: actorId,
          scoped: true
        },
        access: {
          scope: securityAuditReadScope,
          projectScoped: true,
          actorScoped: true,
          mutation: false,
          redacted: true
        },
        availability: {
          status: records.length === 0 ? "empty" : "ready",
          projectScoped: true,
          actorScoped: true,
          redacted: true,
          partial: false,
          unavailable: []
        },
        materialization: {
          adapterKind:
            "api-read-model-security-audit-export-lifecycle-replay-invariant-materialized-wip",
          boundary:
            "worker-compatible-security-audit-export-lifecycle-replay-invariant-materialized-read",
          consistency: "provider-neutral-export-lifecycle-replay-summary",
          source: "security-audit-export-lifecycle-replay-invariants",
          readOnly: true,
          providerNeutral: true,
          rawLifecycleEventsIncluded: false,
          rawRequestsIncluded: false,
          destinationRefsIncluded: false,
          providerEndpointsIncluded: false,
          signedUrlsIncluded: false,
          credentialsIncluded: false,
          tokensIncluded: false,
          mutationBoundary: "api-materialized-read-only-no-export-provider-mutation",
          materializedAt,
          materializedRecordCount: records.length,
          materializationDigest
        },
        execution: {
          exportStarted: false,
          providerExecution: false,
          providerIntegration: false,
          providerEndpointContacted: false,
          credentialsResolved: false,
          signedUrlsIssued: false,
          destinationResolved: false,
          mutation: false
        },
        summary: {
          totalRequests: projection.totalRequests,
          materializedRecordCount: records.length,
          ...projection.byStatus,
          appendOnly: true,
          deterministic: true,
          recomputable: true,
          projectScoped: true,
          actorScoped: true,
          providerNeutral: true,
          redactionPassed: true,
          rawLifecycleEventsIncluded: false,
          rawRequestsIncluded: false,
          secretsExposed: false,
          materializationDigest,
          plannedOperations: [
            "security_audit.export_lifecycle.replay_invariant.summarize",
            "security_audit.export_lifecycle.replay_invariant.materialized_read"
          ]
        },
        invariants: {
          appendOnly: true,
          deterministic: true,
          recomputable: true,
          projectScoped: true,
          actorScoped: true,
          redacted: true,
          mutationFree: true,
          providerNeutral: true,
          rawEventsExposed: false,
          rawRequestsExposed: false,
          providerEndpointsContacted: false,
          signedUrlsIssued: false,
          secretsExposed: false
        },
        page,
        items: pageItems
      };
    }
  );
}
