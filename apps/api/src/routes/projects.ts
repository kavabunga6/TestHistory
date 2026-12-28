import { retentionLimits, type AuthTokenScope, type ProjectRole } from "@testhistory/contracts";
import type { Project } from "@testhistory/domain";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { randomUUID } from "node:crypto";
import type { AppStore } from "../store.js";
import { toPersistentProject } from "../storeMappers.js";
import { authenticateUser } from "./auth.js";
import { persistenceUnavailable } from "./system.js";
import {
  actorIdHeader,
  authorizeProjectScope,
  authorizeProjectVisibilityRead,
  hasProjectAuthSignals,
  parseBearerToken,
  parseHeaderList,
  principalMembership,
  requiresProjectAuth
} from "./project-auth.js";
import {
  defaultProjectArtifactRetentionSettings,
  getProjectAccessSettings,
  serializeProjectAccessSettings,
  serializeProjectArtifactSettings,
  serializeProjectSummary,
  type AccessSettingsPatch,
  type ApiTokenCreateRequest,
  type ArtifactSettingsPatch
} from "./projectSettings.js";
import {
  patchProjectAccess,
  patchProjectArtifacts,
  createProjectToken,
  revokeProjectToken
} from "./projectSettingsMutations.js";
import {
  type ProjectChange,
  readProjectSettings,
  recoverUnconfirmedProjects,
  writeProjectSettings
} from "./projectSettingsWrite.js";

const settingsReadScope: AuthTokenScope = "settings:read";
const settingsWriteScope: AuthTokenScope = "settings:write";
const settingsReadRoles: readonly ProjectRole[] = ["owner", "maintainer"];
const settingsWriteRoles: readonly ProjectRole[] = ["owner"];

export async function registerProjectRoutes(app: FastifyInstance, store: AppStore) {
  app.get(
    "/api/v1/projects",
    {
      schema: {
        tags: ["projects"]
      }
    },
    async (request, reply) => {
      if (store.unconfirmedProjectIds.size) await recoverUnconfirmedProjects(store);
      const projects = Array.from(store.projects.values());
      if (!hasProjectAuthSignals(request)) {
        if (requiresProjectAuth()) {
          return reply.code(403).send({
            error: "PermissionDeniedError",
            message: "Authentication is required to list projects",
            redacted: true,
            requiredScopes: ["projects:read"]
          });
        }
        return projects.map(serializeProjectSummary);
      }

      return projects
        .filter(
          (project) =>
            authorizeProjectVisibilityRead(request, project, "projects:read") === undefined
        )
        .map(serializeProjectSummary);
    }
  );

  app.post<{ Body: { key: string; name: string } }>(
    "/api/v1/projects",
    {
      schema: {
        tags: ["projects"],
        body: {
          type: "object",
          required: ["key", "name"],
          additionalProperties: false,
          properties: {
            key: { type: "string", minLength: 1, maxLength: 40, pattern: "^[A-Za-z0-9_-]+$" },
            name: { type: "string", minLength: 1, maxLength: 160 }
          }
        },
        response: {
          201: { type: "object", additionalProperties: true },
          400: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          409: { type: "object", additionalProperties: true },
          503: { type: "object", additionalProperties: true }
        }
      }
    },
    async (request, reply) => {
      if (requiresProjectAuth()) {
        const scopes = parseHeaderList(request.headers["x-testhistory-scopes"]);
        const actorId = parseHeaderList(request.headers["x-testhistory-actor-id"])[0];
        if (actorId === undefined || !scopes.includes("projects:write")) {
          return reply.code(403).send({
            error: "PermissionDeniedError",
            message: "Authentication is required to create projects",
            redacted: true,
            requiredScopes: ["projects:write"]
          });
        }
      }

      const key = request.body.key.trim().toUpperCase();
      const name = request.body.name.trim();
      if (name.length === 0) {
        return reply.code(400).send({
          error: "ProjectValidationError",
          field: "name",
          message: "Project name must not be blank",
          redacted: true
        });
      }
      const duplicate = Array.from(store.projects.values()).find(
        (project) => project.key.trim().toUpperCase() === key
      );
      if (duplicate !== undefined) {
        return reply.code(409).send({
          error: "ProjectConflictError",
          field: "key",
          message: `Project key ${key} already exists`,
          projectId: duplicate.id,
          redacted: true
        });
      }

      const now = new Date().toISOString();
      const project: Project = {
        id: randomUUID(),
        key,
        name,
        createdAt: now,
        artifactRetention: defaultProjectArtifactRetentionSettings(now)
      };

      if (store.driver === "postgres") {
        await store.repositories.projects.save(toPersistentProject(project));
      }
      store.projects.set(project.id, project);
      if (store.driver === "file") {
        try {
          store.flushPersistence?.();
        } catch {
          store.projects.delete(project.id);
          return persistenceUnavailable(reply);
        }
      }
      return reply.code(201).send(serializeProjectSummary(project));
    }
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/v1/projects/:projectId/settings/artifacts",
    {
      schema: {
        tags: ["projects"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true }
        }
      }
    },
    async (request, reply) => {
      const project = await readProjectSettings(store, request.params.projectId);
      if (project === undefined) {
        return reply.code(404).send({ message: "Project not found" });
      }
      const denied = authorizeProjectSettings(request, project, settingsReadScope, store);
      if (denied !== undefined) {
        return reply.code(403).send(denied);
      }

      return serializeProjectArtifactSettings(project);
    }
  );

  app.patch<{ Params: { projectId: string }; Body: ArtifactSettingsPatch }>(
    "/api/v1/projects/:projectId/settings/artifacts",
    {
      schema: {
        tags: ["projects"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            expectedVersion: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
            attachmentRetentionDays: {
              type: "integer",
              minimum: 1,
              maximum: retentionLimits.maxDays
            },
            cleanupGraceDays: {
              type: "integer",
              minimum: 0,
              maximum: retentionLimits.maxGraceDays
            },
            compressRetainedTextArtifacts: { type: "boolean" },
            deleteBinaryArtifactsAfterRetention: { type: "boolean" },
            retentionPolicies: {
              type: "array",
              items: {
                type: "object",
                required: [
                  "id",
                  "artifact",
                  "passedDays",
                  "failedDays",
                  "quarantinedDays",
                  "maxSizeMb"
                ],
                additionalProperties: false,
                properties: {
                  id: { type: "string", minLength: 1, maxLength: 80 },
                  artifact: { type: "string", minLength: 1, maxLength: 120 },
                  passedDays: { type: "integer", minimum: 0, maximum: retentionLimits.maxDays },
                  failedDays: { type: "integer", minimum: 0, maximum: retentionLimits.maxDays },
                  quarantinedDays: {
                    type: "integer",
                    minimum: 0,
                    maximum: retentionLimits.maxDays
                  },
                  maxSizeMb: { type: "integer", minimum: 1, maximum: 102400 }
                }
              }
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
      }
    },
    (request, reply) =>
      changeSettings(store, request, reply, (project) =>
        patchProjectArtifacts(project, request.body)
      )
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/v1/projects/:projectId/settings/access",
    {
      schema: {
        tags: ["projects", "security"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true }
        }
      }
    },
    async (request, reply) => {
      const project = await readProjectSettings(store, request.params.projectId);
      if (project === undefined) {
        return reply.code(404).send({ message: "Project not found" });
      }
      const denied = authorizeProjectSettings(request, project, settingsReadScope, store);
      if (denied !== undefined) {
        return reply.code(403).send(denied);
      }

      return serializeProjectAccessSettings(project);
    }
  );

  app.patch<{ Params: { projectId: string }; Body: AccessSettingsPatch }>(
    "/api/v1/projects/:projectId/settings/access",
    {
      schema: {
        tags: ["projects", "security"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            expectedVersion: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
            visibility: { type: "string", enum: ["private", "internal", "public-demo"] },
            memberships: { type: "array", items: { type: "object", additionalProperties: true } },
            visibilityPolicies: {
              type: "array",
              items: { type: "object", additionalProperties: true }
            },
            integrationProviders: {
              type: "array",
              items: { type: "object", additionalProperties: true }
            },
            customFieldMappings: {
              type: "array",
              items: { type: "object", additionalProperties: true }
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
      }
    },
    (request, reply) =>
      changeSettings(store, request, reply, (project) =>
        patchProjectAccess(project, request.body, actorIdHeader(request) ?? "system")
      )
  );

  app.post<{ Params: { projectId: string }; Body: ApiTokenCreateRequest }>(
    "/api/v1/projects/:projectId/settings/access/tokens",
    {
      schema: {
        tags: ["projects", "security"],
        params: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        },
        body: {
          type: "object",
          required: ["name", "ownerSubject", "scopes"],
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 120 },
            ownerSubject: { type: "string", minLength: 1, maxLength: 160 },
            scopes: { type: "array", items: { type: "string" }, minItems: 1 },
            expiresAt: { type: "string" }
          }
        },
        response: {
          201: { type: "object", additionalProperties: true },
          400: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true }
        }
      }
    },
    (request, reply) =>
      changeSettings(store, request, reply, (project) =>
        createProjectToken(project, request.body, actorIdHeader(request) ?? "system")
      )
  );

  app.delete<{ Params: { projectId: string; tokenId: string } }>(
    "/api/v1/projects/:projectId/settings/access/tokens/:tokenId",
    {
      schema: {
        tags: ["projects", "security"],
        params: {
          type: "object",
          required: ["projectId", "tokenId"],
          properties: { projectId: { type: "string" }, tokenId: { type: "string" } }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true }
        }
      }
    },
    (request, reply) =>
      changeSettings(store, request, reply, (project) =>
        revokeProjectToken(project, request.params.tokenId, actorIdHeader(request) ?? "system")
      )
  );
}

function changeSettings(
  store: AppStore,
  request: FastifyRequest<{ Params: { projectId: string } }>,
  reply: FastifyReply,
  apply: (project: Project) => ProjectChange
) {
  return writeProjectSettings(store, request.params.projectId, reply, (project) => {
    const denied = authorizeProjectSettings(request, project, settingsWriteScope, store);
    return denied ? { status: 403, body: denied } : apply(project);
  });
}

function authorizeProjectSettings(
  request: FastifyRequest,
  project: Project,
  requiredScope: AuthTokenScope,
  store: AppStore
) {
  const principal = authenticateUser(request, store);
  if (principal?.method === "session" && principal.user.role === "admin") return;
  if (principal === undefined) {
    if (parseBearerToken(request.headers.authorization) !== undefined) {
      return authorizeProjectScope(request, project, requiredScope);
    }
    const scopes = parseHeaderList(request.headers["x-testhistory-scopes"]);
    const projects = parseHeaderList(request.headers["x-testhistory-project-scope"]);
    if (
      !scopes.includes(requiredScope) ||
      (!projects.includes(project.id) && !projects.includes("*"))
    ) {
      return {
        error: "PermissionDeniedError",
        message: !scopes.includes(requiredScope)
          ? `Missing required ${requiredScope} scope`
          : "Actor is not allowed to manage settings for this project",
        projectId: project.id,
        redacted: true,
        requiredScopes: [requiredScope]
      };
    }
  }

  const allowedRoles =
    requiredScope === settingsWriteScope ? settingsWriteRoles : settingsReadRoles;
  const membership =
    principal?.method === "session"
      ? principalMembership(project, principal.user.id, principal.user.email)
      : getProjectAccessSettings(project, project.createdAt).memberships.find(
          (item) => item.subject === actorIdHeader(request) && item.status === "active"
        );
  if (
    membership &&
    allowedRoles.includes(membership.role) &&
    principal?.method !== "personal-token"
  )
    return;

  return {
    error: "PermissionDeniedError",
    message:
      requiredScope === settingsWriteScope
        ? "Actor role is not allowed to manage project settings"
        : "Actor role is not allowed to read project settings",
    projectId: project.id,
    redacted: true,
    requiredRoles: [...allowedRoles],
    requiredScopes: [requiredScope]
  };
}
