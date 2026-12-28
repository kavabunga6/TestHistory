import {
  createRetentionPlan,
  executeArtifactCleanup,
  type ArtifactStorageKey
} from "@testhistory/artifacts";
import type { FastifyInstance } from "fastify";
import { serializeArtifactDescriptor } from "./artifact-responses.js";
import type { AppStore } from "../store.js";
import { authorizeArtifactRetentionRequest } from "./artifactRetentionAuth.js";
import {
  removeDeletedArtifactDescriptors,
  serializeArtifactCleanupExecutionResult
} from "./artifactCleanupResponse.js";
import { chunk, parsePositiveIntegerOption } from "./artifactPreviewRetentionResponses.js";

type ArtifactRetentionExecutionRequest = {
  projectId?: string;
  dryRun?: boolean;
  batchSize?: number;
  maxBytes?: number;
};

const defaultArtifactCleanupExecutionBatchSize = 100;
const maxArtifactCleanupExecutionBatchSize = 500;
const defaultArtifactCleanupExecutionMaxBytes = 512 * 1024 * 1024;
const maxArtifactCleanupExecutionMaxBytes = 1024 * 1024 * 1024;

export function registerArtifactRetentionRoutes(app: FastifyInstance, store: AppStore) {
  app.post<{ Body?: { projectId?: string; batchSize?: number } }>(
    "/api/v1/artifacts/retention/preview",
    {
      schema: {
        tags: ["artifacts"],
        body: {
          type: "object",
          properties: {
            projectId: { type: "string" },
            batchSize: { type: "number", minimum: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      const authorizationDenial = authorizeArtifactRetentionRequest(
        request,
        store,
        request.body?.projectId,
        false
      );
      if (authorizationDenial !== undefined) {
        return reply.code(403).send(authorizationDenial);
      }

      const batchSize = Math.max(1, Math.floor(request.body?.batchSize ?? 100));
      const artifacts = Array.from(store.artifacts.values()).filter((artifact) => {
        if (request.body?.projectId === undefined) {
          return true;
        }
        return store.launches.get(artifact.launchId)?.projectId === request.body.projectId;
      });
      const closedLaunchArtifacts = artifacts.filter(
        (artifact) => store.launches.get(artifact.launchId)?.status === "closed"
      );
      const skippedOpenLaunchArtifacts = artifacts.filter(
        (artifact) => store.launches.get(artifact.launchId)?.status !== "closed"
      );
      const plan = createRetentionPlan(closedLaunchArtifacts);

      return {
        expired: plan.expired.map(serializeArtifactDescriptor),
        retained: [...plan.retained, ...skippedOpenLaunchArtifacts].map(
          serializeArtifactDescriptor
        ),
        skippedOpenLaunchArtifacts: skippedOpenLaunchArtifacts.map(serializeArtifactDescriptor),
        deletionPlan: {
          eligibleLaunchStatus: "closed",
          batchSize,
          batches: chunk(plan.expired, batchSize).map((batch, index) => ({
            index,
            artifactIds: batch.map((artifact) => artifact.id)
          }))
        }
      };
    }
  );

  app.post<{ Body?: ArtifactRetentionExecutionRequest }>(
    "/api/v1/artifacts/retention/execute",
    {
      schema: {
        tags: ["artifacts"],
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            projectId: { type: "string" },
            dryRun: { type: "boolean", default: true },
            batchSize: {
              type: "integer",
              minimum: 1,
              maximum: maxArtifactCleanupExecutionBatchSize
            },
            maxBytes: {
              type: "integer",
              minimum: 1,
              maximum: maxArtifactCleanupExecutionMaxBytes
            }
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
      const projectId = request.body?.projectId;
      if (projectId !== undefined && !store.projects.has(projectId)) {
        return reply.code(404).send({ message: "Project not found" });
      }

      const authorizationDenial = authorizeArtifactRetentionRequest(
        request,
        store,
        projectId,
        true
      );
      if (authorizationDenial !== undefined) {
        return reply.code(403).send(authorizationDenial);
      }

      const batchSize = parsePositiveIntegerOption(
        request.body?.batchSize,
        defaultArtifactCleanupExecutionBatchSize,
        maxArtifactCleanupExecutionBatchSize,
        "batchSize"
      );
      if (typeof batchSize === "string") {
        return reply.code(400).send({ message: batchSize });
      }

      const maxBytes = parsePositiveIntegerOption(
        request.body?.maxBytes,
        defaultArtifactCleanupExecutionMaxBytes,
        maxArtifactCleanupExecutionMaxBytes,
        "maxBytes"
      );
      if (typeof maxBytes === "string") {
        return reply.code(400).send({ message: maxBytes });
      }

      const dryRun = request.body?.dryRun ?? true;
      // Durable deployments must confirm the reviewed list and recover its bytes before removal.
      // Keep dry-run API compatibility and the self-contained in-memory simulation.
      if (!dryRun && store.driver !== "memory") {
        return reply.code(409).send({
          error: "RetentionConfirmationRequired",
          preview: "/api/v1/operations/retention/preview",
          redacted: true
        });
      }
      const artifacts = Array.from(store.artifacts.values()).filter((artifact) => {
        if (projectId === undefined) {
          return true;
        }
        return (
          artifact.projectId === projectId ||
          store.launches.get(artifact.launchId)?.projectId === projectId
        );
      });
      const closedLaunchIds = Array.from(store.launches.values())
        .filter((launch) => launch.status === "closed")
        .filter((launch) => projectId === undefined || launch.projectId === projectId)
        .map((launch) => launch.id);
      const deletedStorageKeys = new Set<ArtifactStorageKey>();
      const result = await executeArtifactCleanup({
        artifacts,
        closedLaunchIds,
        dryRun,
        maxCount: batchSize,
        maxBytes,
        objectStore: {
          async deleteObjects(keys) {
            const receipt = await store.artifactObjects.deleteObjects(keys);
            for (const key of receipt.deleted) {
              deletedStorageKeys.add(key);
            }
            return receipt;
          }
        }
      });
      const removedDescriptorCount = dryRun
        ? 0
        : await removeDeletedArtifactDescriptors(store, deletedStorageKeys);

      return serializeArtifactCleanupExecutionResult(result, {
        ...(projectId !== undefined ? { projectId } : {}),
        removedDescriptorCount
      });
    }
  );
}
