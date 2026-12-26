import { createAttachmentPreviewRetentionDryRunArtifactScheduleDescriptors } from "@testhistory/artifacts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppStore, Launch } from "../store.js";
import {
  artifactRetentionReadScope,
  authorizeArtifactRetentionRead
} from "./artifactRetentionAuth.js";
import {
  buildPreviewRetentionDryRunPlan,
  paginate,
  parsePreviewRetentionPagination,
  parsePreviewRetentionSchedulePagination,
  previewRetentionReadPolicy,
  previewRetentionScheduleExecution,
  previewRetentionScheduleReadPolicy,
  previewRetentionValidationErrorHandler,
  readPreviewRetentionRecord,
  readSingleHeader,
  sanitizeOptionalPublicIdentifier,
  sanitizeScheduleDigest,
  serializePreviewRetentionRecord,
  serializePreviewRetentionScheduleDescriptor,
  summarizePreviewRetentionRecords,
  summarizePreviewRetentionScheduleDescriptors
} from "./artifactPreviewRetentionResponses.js";

type AttachmentPreviewRetentionQuery = {
  batchSize?: number | string;
  limit?: number | string;
  cursor?: string;
  status?: AttachmentPreviewRetentionStatus;
};

type AttachmentPreviewRetentionScheduleQuery = {
  limit?: number | string;
  cursor?: string;
  scheduleDigest?: string;
  scheduleSize?: number | string;
};

type AttachmentPreviewRetentionStatus = "cleanup_eligible" | "retained" | "preserved";

const maxPreviewRetentionLimit = 100;
const maxPreviewRetentionBatchSize = 100;
const scheduleDigestPattern = "^[a-f0-9]{24}$";

function resolvePreviewRetentionLaunch(
  store: AppStore,
  request: FastifyRequest<{ Params: { launchId: string } }>,
  closedLaunchMessage: string
) {
  const launch = store.launches.get(request.params.launchId) as Launch | undefined;
  if (launch === undefined) {
    return { statusCode: 404, body: { message: "Launch not found" } };
  }
  const project = store.projects.get(launch.projectId);
  if (project === undefined) {
    return { statusCode: 404, body: { message: "Project not found" } };
  }

  const denial = authorizeArtifactRetentionRead(request, project);
  if (denial !== undefined) return { statusCode: 403, body: denial };

  if (launch.status !== "closed") {
    return {
      statusCode: 409,
      body: {
        error: "LaunchStateError",
        message: closedLaunchMessage,
        launchId: launch.id,
        projectId: launch.projectId,
        requiredLaunchStatus: "closed",
        actualLaunchStatus: launch.status,
        redacted: true
      }
    };
  }

  return { launch };
}

export function registerArtifactPreviewRetentionRoutes(app: FastifyInstance, store: AppStore) {
  app.get<{
    Params: { launchId: string };
    Querystring: AttachmentPreviewRetentionQuery;
  }>(
    "/api/v1/launches/:launchId/attachment-previews/retention/preview",
    {
      schema: {
        tags: ["artifacts"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        },
        querystring: {
          type: "object",
          properties: {
            limit: {
              type: "integer",
              minimum: 1,
              maximum: maxPreviewRetentionLimit
            },
            cursor: { type: "string" },
            batchSize: {
              type: "integer",
              minimum: 1,
              maximum: maxPreviewRetentionBatchSize
            },
            status: {
              type: "string",
              enum: ["cleanup_eligible", "retained", "preserved"]
            }
          }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          400: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true },
          409: { type: "object", additionalProperties: true }
        }
      },
      errorHandler: previewRetentionValidationErrorHandler
    },
    async (request, reply) => {
      const access = resolvePreviewRetentionLaunch(
        store,
        request,
        "Attachment preview retention preview is available for closed launches only"
      );
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      const pagination = parsePreviewRetentionPagination(request.query);
      if (typeof pagination === "string") {
        return reply.code(400).send({ message: pagination, redacted: true });
      }

      const now = new Date();
      const records: Array<ReturnType<typeof serializePreviewRetentionRecord>> = [];
      let invalidDescriptorCount = 0;
      const scannedArtifacts = Array.from(store.artifacts.values()).filter(
        (artifact) => artifact.launchId === launch.id && artifact.kind === "attachment"
      );

      for (const artifact of scannedArtifacts) {
        const record = readPreviewRetentionRecord(artifact, now);
        if (record === undefined) {
          continue;
        }
        if (record === "invalid") {
          invalidDescriptorCount += 1;
          continue;
        }
        records.push(serializePreviewRetentionRecord(launch, artifact, record, now));
      }

      const filteredRecords = records.filter(
        (record) => request.query.status === undefined || record.status === request.query.status
      );
      const page = paginate(filteredRecords, pagination.limit, pagination.offset);
      const dryRunPlan = buildPreviewRetentionDryRunPlan(page.items, pagination.batchSize);

      return {
        kind: "attachment-preview-retention-preview",
        query: {
          status: request.query.status ?? null,
          limit: pagination.limit,
          cursor: request.query.cursor ?? null,
          batchSize: pagination.batchSize
        },
        launch: {
          id: launch.id,
          projectId: launch.projectId,
          status: launch.status,
          closedAt: launch.closedAt ?? null
        },
        access: {
          scope: artifactRetentionReadScope,
          projectScoped: true,
          mutation: false,
          redacted: true
        },
        execution: {
          dryRun: true,
          executionMode: "dry-run",
          deletionStarted: false,
          deletionMutation: false,
          deletionExecution: false,
          providerActions: false,
          objectStorageTouched: false,
          deleteRequestedCount: 0
        },
        boundary: {
          scope: "closed-launch",
          eligibleLaunchStatus: "closed",
          closedLaunchScoped: true,
          descriptorSource: "artifact-preview-descriptor-read-model",
          rawMaterialReturned: false
        },
        page: page.metadata,
        summary: summarizePreviewRetentionRecords(records, invalidDescriptorCount),
        items: page.items,
        dryRunPlan,
        policy: previewRetentionReadPolicy()
      };
    }
  );

  app.get<{
    Params: { launchId: string };
    Querystring: AttachmentPreviewRetentionScheduleQuery;
  }>(
    "/api/v1/launches/:launchId/attachment-previews/retention/dry-run/schedule",
    {
      schema: {
        tags: ["artifacts"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        },
        querystring: {
          type: "object",
          properties: {
            limit: {
              type: "integer",
              minimum: 1,
              maximum: maxPreviewRetentionLimit
            },
            cursor: { type: "string" },
            scheduleDigest: { type: "string", pattern: scheduleDigestPattern },
            scheduleSize: {
              type: "integer",
              minimum: 1,
              maximum: maxPreviewRetentionBatchSize
            }
          }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          400: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true },
          409: { type: "object", additionalProperties: true }
        }
      },
      errorHandler: previewRetentionValidationErrorHandler
    },
    async (request, reply) => {
      const access = resolvePreviewRetentionLaunch(
        store,
        request,
        "Attachment preview retention schedule descriptors are available for closed launches only"
      );
      if (access.statusCode !== undefined) return reply.code(access.statusCode).send(access.body);
      const { launch } = access;

      const pagination = parsePreviewRetentionSchedulePagination(request.query);
      if (typeof pagination === "string") {
        return reply.code(400).send({ message: pagination, redacted: true });
      }

      const launchArtifacts = Array.from(store.artifacts.values()).filter(
        (artifact) => artifact.launchId === launch.id
      );
      const scheduleDescriptors = createAttachmentPreviewRetentionDryRunArtifactScheduleDescriptors(
        {
          artifacts: launchArtifacts,
          closedLaunchIds: [launch.id],
          now: new Date(),
          maxDescriptorsPerSchedule: pagination.scheduleSize
        }
      );
      const filteredSchedules =
        request.query.scheduleDigest === undefined
          ? scheduleDescriptors.schedules
          : scheduleDescriptors.schedules.filter(
              (schedule) => schedule.scheduleDigest === request.query.scheduleDigest
            );
      const page = paginate(filteredSchedules, pagination.limit, pagination.offset);
      const actorId = sanitizeOptionalPublicIdentifier(
        readSingleHeader(request.headers["x-testhistory-actor-id"])
      );

      return {
        kind: "attachment-preview-retention-dry-run-schedule",
        scope: {
          projectId: launch.projectId,
          launchId: launch.id,
          ...(actorId !== undefined ? { actorId } : {})
        },
        access: {
          scope: artifactRetentionReadScope,
          projectScoped: true,
          actorScoped: actorId !== undefined,
          mutation: false,
          redacted: true
        },
        query: {
          scheduleDigest: sanitizeScheduleDigest(request.query.scheduleDigest) ?? null,
          limit: pagination.limit,
          cursor: pagination.offset === 0 ? null : String(pagination.offset),
          scheduleSize: pagination.scheduleSize
        },
        boundary: {
          scope: "closed-launch",
          eligibleLaunchStatus: "closed",
          workerScheduled: false,
          closedLaunchScoped: true,
          descriptorSource: "artifact-schedule-descriptor-read-model",
          rawMaterialReturned: false
        },
        execution: previewRetentionScheduleExecution(),
        page: page.metadata,
        summary: summarizePreviewRetentionScheduleDescriptors(
          scheduleDescriptors,
          filteredSchedules
        ),
        transitions: [
          {
            state: "preview_retention_schedule_descriptors_read",
            at: new Date().toISOString()
          }
        ],
        batches: page.items.map(serializePreviewRetentionScheduleDescriptor),
        diagnostics: [],
        policy: previewRetentionScheduleReadPolicy()
      };
    }
  );
}
