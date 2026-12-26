import { defaultArtifactPolicy, type ArtifactKind } from "@testhistory/artifacts";
import type { FastifyInstance } from "fastify";
import { serializeArtifactDescriptor } from "./artifact-responses.js";
import { defaultUploadFieldPolicy, type AppStore } from "../store.js";
import { registerArtifactContentRoute } from "./artifactContentRoute.js";
import { authorizeArtifactRetentionRequest } from "./artifactRetentionAuth.js";
import { paginate, parseArtifactListPagination } from "./artifactPreviewRetentionResponses.js";
import { registerArtifactPreviewRetentionRoutes } from "./artifactPreviewRetentionRoutes.js";
import { registerArtifactRetentionRoutes } from "./artifactRetentionRoutes.js";

type ArtifactListQuery = {
  launchId?: string;
  projectId?: string;
  kind?: ArtifactKind;
  limit?: number | string;
  cursor?: string;
  offset?: number | string;
};

const artifactKinds: ArtifactKind[] = [
  "allure-result",
  "allure-container",
  "attachment",
  "fixture",
  "scenario",
  "environment",
  "executor",
  "unknown"
];

const maxArtifactListLimit = 500;

export async function registerArtifactRoutes(app: FastifyInstance, store: AppStore) {
  registerArtifactContentRoute(app, store);

  app.get<{
    Querystring: ArtifactListQuery;
  }>(
    "/api/v1/artifacts",
    {
      attachValidation: true,
      schema: {
        tags: ["artifacts"],
        querystring: {
          type: "object",
          properties: {
            launchId: { type: "string" },
            projectId: { type: "string" },
            kind: { type: "string", enum: artifactKinds },
            limit: { type: "integer", minimum: 1, maximum: maxArtifactListLimit },
            cursor: { type: "string" },
            offset: { type: "integer", minimum: 0 }
          }
        }
      }
    },
    async (request, reply) => {
      if (request.validationError) {
        return reply.code(400).send({
          code: "artifact.pagination.invalid",
          message: "invalid artifact list query controls",
          redacted: true
        });
      }

      const launchProjectId =
        request.query.launchId === undefined
          ? undefined
          : store.launches.get(request.query.launchId)?.projectId;
      if (request.query.launchId !== undefined && launchProjectId === undefined) {
        return reply.code(404).send({ message: "Launch not found", redacted: true });
      }
      if (request.query.projectId !== undefined && !store.projects.has(request.query.projectId)) {
        return reply.code(404).send({ message: "Project not found", redacted: true });
      }
      const authorizationDenial = authorizeArtifactRetentionRequest(
        request,
        store,
        request.query.projectId ?? launchProjectId,
        false
      );
      if (authorizationDenial !== undefined) {
        return reply.code(403).send(authorizationDenial);
      }

      const items = Array.from(store.artifacts.values())
        .filter(
          (artifact) =>
            request.query.launchId === undefined || artifact.launchId === request.query.launchId
        )
        .filter(
          (artifact) => request.query.kind === undefined || artifact.kind === request.query.kind
        )
        .filter((artifact) => {
          if (request.query.projectId === undefined) {
            return true;
          }
          const launch = store.launches.get(artifact.launchId);
          return launch?.projectId === request.query.projectId;
        })
        .map(serializeArtifactDescriptor);

      if (request.query.limit === undefined && request.query.cursor === undefined) {
        return items;
      }

      const pagination = parseArtifactListPagination(request.query);
      if (typeof pagination === "string") {
        return reply.code(400).send({
          code: "artifact.pagination.invalid",
          message: pagination,
          redacted: true
        });
      }

      const page = paginate(items, pagination.limit, pagination.offset);
      return {
        kind: "artifact-list",
        page: page.metadata,
        items: page.items
      };
    }
  );

  app.get(
    "/api/v1/artifacts/upload-policy",
    {
      schema: {
        tags: ["artifacts"]
      }
    },
    async () => {
      const policy = defaultArtifactPolicy();
      return {
        ...policy,
        fieldSources: defaultUploadFieldPolicy(),
        chunkedUploads: true,
        acceptedKinds: artifactKinds,
        resultFilePattern: "*-result.json",
        containerFilePattern: "*-container.json"
      };
    }
  );

  registerArtifactPreviewRetentionRoutes(app, store);
  registerArtifactRetentionRoutes(app, store);
}
