import type { FastifyInstance } from "fastify";
import { summarizeStoredLaunch, type AppStore, type Launch } from "../store.js";
import { authorizeProjectMutation, authorizeProjectVisibilityRead } from "./project-auth.js";
import {
  compareLaunches,
  isPaginationValidationError,
  launchSortFields,
  matchesLaunchSearch,
  maxListLimit,
  paginate,
  paginationValidationError,
  parseListPagination,
  serializeLaunch,
  type LaunchListQuery
} from "./launchHelpers.js";
import { openUpload } from "./uploadOpen.js";
import { replayLaunch, uploadIdentity } from "./uploadReplay.js";

const launchWriteRoles = ["owner", "maintainer", "editor", "ci"] as const;

export function registerProjectLaunchRoutes(app: FastifyInstance, store: AppStore) {
  app.get<{
    Params: { projectId: string };
    Querystring: LaunchListQuery;
  }>(
    "/api/v1/projects/:projectId/launches",
    {
      attachValidation: true,
      schema: {
        tags: ["launches"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        querystring: {
          type: "object",
          properties: {
            status: {
              type: "string",
              enum: ["open", "processing", "closed", "failed", "archived"]
            },
            branch: { type: "string" },
            q: { type: "string" },
            search: { type: "string" },
            sort: {
              type: "string",
              enum: launchSortFields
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
          .send(paginationValidationError("invalid launch list query controls"));
      }

      const project = store.projects.get(request.params.projectId);
      if (project === undefined) {
        return reply.code(404).send({ message: "Project not found" });
      }
      const authDenial = authorizeProjectVisibilityRead(request, project, "launches:read");
      if (authDenial !== undefined) {
        return reply.code(403).send(authDenial);
      }

      const pagination = parseListPagination(request.query, launchSortFields);
      if (isPaginationValidationError(pagination)) {
        return reply.code(400).send(pagination);
      }

      const items = (Array.from(store.launches.values()) as Launch[])
        .filter((launch) => launch.projectId === request.params.projectId)
        .filter(
          (launch) => request.query.status === undefined || launch.status === request.query.status
        )
        .filter(
          (launch) => request.query.branch === undefined || launch.branch === request.query.branch
        )
        .filter((launch) => matchesLaunchSearch(launch, request.query.q ?? request.query.search))
        .sort(compareLaunches(pagination.sort, pagination.order))
        .map(serializeLaunch);

      const page = paginate(items, pagination.limit, pagination.offset);
      return {
        kind: "launch-list",
        projectId: request.params.projectId,
        page: page.metadata,
        items: page.items
      };
    }
  );

  app.post<{
    Params: { projectId: string };
    Body: { name: string; branch?: string; commitSha?: string; buildNumber?: string };
  }>(
    "/api/v1/projects/:projectId/launches",
    {
      schema: {
        tags: ["launches"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        body: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string" },
            branch: { type: "string" },
            commitSha: { type: "string" },
            buildNumber: { type: "string" }
          }
        }
      }
    },
    async (request, reply) => {
      const project = store.projects.get(request.params.projectId);
      if (project === undefined) {
        return reply.code(404).send({ message: "Project not found" });
      }
      const authDenial = authorizeProjectMutation(
        request,
        project,
        "launches:write",
        launchWriteRoles,
        "Actor role is not allowed to mutate launches"
      );
      if (authDenial !== undefined) {
        return reply.code(403).send(authDenial);
      }

      const key = request.headers["idempotency-key"];
      const id = uploadIdentity("launch", project.id, key);
      if (!id) return reply.code(400).send({ message: "Invalid idempotency key" });
      const launch: Launch = {
        id,
        projectId: request.params.projectId,
        name: request.body.name,
        status: "open",
        ...(request.body.branch !== undefined ? { branch: request.body.branch } : {}),
        ...(request.body.commitSha !== undefined ? { commitSha: request.body.commitSha } : {}),
        ...(request.body.buildNumber !== undefined
          ? { buildNumber: request.body.buildNumber }
          : {}),
        createdAt: new Date().toISOString(),
        results: []
      };

      if (!(await openUpload(store, { launch, newLaunch: true, replayable: key !== undefined }))) {
        const previous = await replayLaunch(store, launch);
        if (!previous) return reply.code(409).send({ message: "Conflicting launch request" });
        return reply.code(200).send(summarizeStoredLaunch(previous));
      }
      return reply.code(201).send(summarizeStoredLaunch(launch));
    }
  );
}
