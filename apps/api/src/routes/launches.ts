import {
  buildLaunchResultDetails,
  type DefectMuteRecord,
  type Launch as DomainLaunch
} from "@testhistory/domain";
import type { FastifyInstance } from "fastify";
import {
  serializeArtifactChecksumDuplicates,
  serializeArtifactDescriptor
} from "./artifact-responses.js";
import type { AppStore, Launch } from "../store.js";
import { registerLaunchDeletionRoute } from "./launchDeletionRoute.js";
import { addArtifactPreviewReferences } from "./artifactPreviewReferences.js";
import {
  compareResults,
  isPaginationValidationError,
  launchArtifacts,
  launchDetailEmbeddedLimit,
  maxListLimit,
  paginate,
  paginationValidationError,
  parseListPagination,
  resultArtifacts,
  resultSortFields,
  serializeLaunch,
  serializeLaunchResultSummary,
  type LaunchResultListQuery
} from "./launchHelpers.js";
import { compileLaunchResultSearch } from "./launchResultSearch.js";
import { findActiveDefectMuteForResult } from "./defectMutations.js";
import { serializeProjectionRecord } from "./defectProjection.js";
import { registerLaunchLifecycleRoutes } from "./launchLifecycleRoutes.js";
import { activeMutesForProject, resolveLaunchRead } from "./launchReadAccess.js";
import { registerProjectLaunchRoutes } from "./projectLaunchRoutes.js";
import { registerLaunchQualityGateRoutes } from "./launchQualityGateRoutes.js";

const resultStatusListPattern =
  "^(?:failed|broken|passed|skipped|unknown|muted)(?:,(?:failed|broken|passed|skipped|unknown|muted))*$";

function serializeResultWithQuarantine(
  launch: Launch,
  result: Launch["results"][number],
  activeMutes: DefectMuteRecord[]
) {
  const quarantine = findActiveDefectMuteForResult(activeMutes, result);
  return {
    ...serializeLaunchResultSummary(launch, result),
    ...(quarantine !== undefined ? { quarantine: serializeProjectionRecord(quarantine) } : {})
  };
}

export async function registerLaunchRoutes(app: FastifyInstance, store: AppStore) {
  registerLaunchDeletionRoute(app, store);
  registerProjectLaunchRoutes(app, store);

  app.get<{ Params: { launchId: string } }>(
    "/api/v1/launches/:launchId",
    {
      schema: {
        tags: ["launches"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        }
      }
    },
    async (request, reply) => {
      const access = resolveLaunchRead(store, request, "launches:read");
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      const activeMutes = await activeMutesForProject(store, launch.projectId);
      const embeddedResults = paginate(
        [...launch.results]
          .sort(compareResults(launch, "createdAt", "asc"))
          .map((result) => serializeResultWithQuarantine(launch, result, activeMutes)),
        launchDetailEmbeddedLimit,
        0
      );
      const embeddedArtifacts = paginate(
        launchArtifacts(store, launch.id).map(serializeArtifactDescriptor),
        launchDetailEmbeddedLimit,
        0
      );

      return {
        ...serializeLaunch(launch),
        results: embeddedResults.items,
        resultsPage: embeddedResults.metadata,
        artifacts: embeddedArtifacts.items,
        artifactsPage: embeddedArtifacts.metadata,
        checksumDuplicates: serializeArtifactChecksumDuplicates(launchArtifacts(store, launch.id)),
        links: {
          results: `/api/v1/launches/${encodeURIComponent(launch.id)}/results?limit=${launchDetailEmbeddedLimit}`,
          artifacts: `/api/v1/artifacts?launchId=${encodeURIComponent(launch.id)}`
        }
      };
    }
  );

  app.get<{
    Params: { launchId: string };
    Querystring: LaunchResultListQuery;
  }>(
    "/api/v1/launches/:launchId/results",
    {
      attachValidation: true,
      schema: {
        tags: ["launches"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        },
        querystring: {
          type: "object",
          properties: {
            status: {
              type: "string",
              pattern: resultStatusListPattern,
              maxLength: 80,
              description:
                "One result status or a comma-separated union, for example broken,unknown. A single status is exact."
            },
            testCaseId: { type: "string" },
            historyId: { type: "string" },
            q: { type: "string", maxLength: 2_000 },
            search: { type: "string", maxLength: 2_000 },
            sort: {
              type: "string",
              enum: resultSortFields
            },
            order: { type: "string", enum: ["asc", "desc"] },
            limit: { type: "integer", minimum: 1, maximum: maxListLimit },
            cursor: { type: "string" },
            offset: { type: "integer", minimum: 0 }
          }
        }
      }
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply
          .code(400)
          .send(paginationValidationError("invalid result list query controls"));
      }

      const access = resolveLaunchRead(store, request, "launches:read");
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      const pagination = parseListPagination(request.query, resultSortFields);
      if (isPaginationValidationError(pagination)) {
        return reply.code(400).send(pagination);
      }

      const activeMutes = await activeMutesForProject(store, launch.projectId);
      const matchesSearch = compileLaunchResultSearch(request.query.q ?? request.query.search);
      const requestedStatuses = request.query.status?.split(",");
      const isMuted = (result: Launch["results"][number]) =>
        activeMutes.length > 0 && findActiveDefectMuteForResult(activeMutes, result) !== undefined;
      const items = launch.results
        .filter(
          (result) =>
            requestedStatuses === undefined ||
            requestedStatuses.includes(result.status) ||
            (requestedStatuses.includes("muted") && isMuted(result))
        )
        .filter(
          (result) =>
            request.query.testCaseId === undefined || result.testCaseId === request.query.testCaseId
        )
        .filter(
          (result) =>
            request.query.historyId === undefined || result.historyId === request.query.historyId
        )
        .filter((result) => matchesSearch(result, isMuted(result)))
        .sort(compareResults(launch, pagination.sort, pagination.order))
        .map((result) => serializeResultWithQuarantine(launch, result, activeMutes));

      const page = paginate(items, pagination.limit, pagination.offset);
      return {
        kind: "launch-result-list",
        launchId: launch.id,
        projectId: launch.projectId,
        page: page.metadata,
        items: page.items
      };
    }
  );

  app.get<{ Params: { launchId: string; resultUuid: string } }>(
    "/api/v1/launches/:launchId/results/:resultUuid",
    {
      schema: {
        tags: ["launches"],
        params: {
          type: "object",
          required: ["launchId", "resultUuid"],
          properties: {
            launchId: { type: "string" },
            resultUuid: { type: "string" }
          }
        }
      }
    },
    async (request, reply) => {
      const access = resolveLaunchRead(store, request, "launches:read");
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      const details = buildLaunchResultDetails(launch as DomainLaunch, request.params.resultUuid);
      if (details === undefined) {
        return reply.code(404).send({ message: "Launch result not found" });
      }

      const artifacts = resultArtifacts(store, launch, request.params.resultUuid, details);
      const detailsWithPreviewReferences = addArtifactPreviewReferences(details, artifacts);
      const activeMutes = await activeMutesForProject(store, launch.projectId);
      const quarantine = findActiveDefectMuteForResult(activeMutes, details);
      return {
        ...detailsWithPreviewReferences,
        ...(quarantine !== undefined ? { quarantine: serializeProjectionRecord(quarantine) } : {}),
        artifacts: artifacts.map(serializeArtifactDescriptor),
        checksumDuplicates: serializeArtifactChecksumDuplicates(
          launchArtifacts(store, launch.id),
          new Set(artifacts.map((artifact) => artifact.id))
        )
      };
    }
  );

  registerLaunchQualityGateRoutes(app, store);
  registerLaunchLifecycleRoutes(app, store);
}
