import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  createSecurityAuditEvent,
  type Project,
  type ProjectApiTokenRecord
} from "@testhistory/domain";
import { hashApiTokenSecret } from "./project-auth.js";
import {
  advanceSectionVersions,
  buildRoleChangedEvents,
  defaultProjectArtifactRetentionSettings,
  getProjectAccessSettings,
  patchedSections,
  projectSectionVersions,
  serializeApiToken,
  serializeProjectAccessSettings,
  serializeProjectArtifactSettings,
  validateAccessSettingsPatch,
  validateApiTokenCreateRequest,
  validateArtifactSettingsPatch,
  type AccessSettingsPatch,
  type ApiTokenCreateRequest,
  type ArtifactSettingsPatch
} from "./projectSettings.js";
import type { ProjectChange } from "./projectSettingsWrite.js";

function conflict(): ProjectChange {
  return {
    status: 409,
    body: { error: "ProjectSettingsConflict", message: "Project settings changed", redacted: true }
  };
}

export function patchProjectAccess(
  project: Project,
  body: AccessSettingsPatch,
  actorId: string
): ProjectChange {
  const { expectedVersion, ...patch } = body;
  const validation = validateAccessSettingsPatch(patch);
  if (validation) return { status: 400, body: { message: validation, redacted: true } };
  const current = getProjectAccessSettings(project, project.createdAt);
  const sections = patchedSections(patch);
  if (expectedVersion !== undefined) {
    const [section] = sections;
    if (section === undefined || sections.length !== 1) {
      return {
        status: 400,
        body: { message: "A versioned patch must target one settings section" }
      };
    }
    if (expectedVersion !== projectSectionVersions(current)[section]) return conflict();
  }

  const now = new Date().toISOString();
  const events = buildRoleChangedEvents({
    actorId,
    nextMemberships: patch.memberships,
    now,
    previousMemberships: current.memberships,
    projectId: project.id,
    route: "/api/v1/projects/:projectId/settings/access"
  });
  if (patch.memberships !== undefined) {
    const previous = new Map(current.memberships.map((member) => [member.subject, member]));
    patch.memberships = patch.memberships.map((member) => {
      const existing = previous.get(member.subject);
      return {
        ...member,
        createdAt: existing?.createdAt ?? member.createdAt ?? now,
        updatedAt: now,
        ...(existing?.lastActiveAt && { lastActiveAt: existing.lastActiveAt })
      };
    });
  }
  project.accessSettings = {
    ...current,
    ...patch,
    apiTokens: current.apiTokens,
    sectionVersions: advanceSectionVersions(current, sections),
    updatedAt: now
  };
  return { status: 200, body: serializeProjectAccessSettings(project), events };
}

export function patchProjectArtifacts(
  project: Project,
  body: ArtifactSettingsPatch
): ProjectChange {
  const { expectedVersion, ...patch } = body;
  const validation = validateArtifactSettingsPatch(patch);
  if (validation) return { status: 400, body: { message: validation } };
  const current =
    project.artifactRetention ?? defaultProjectArtifactRetentionSettings(project.createdAt);
  const version = current.version ?? 0;
  if (expectedVersion !== undefined && expectedVersion !== version) return conflict();
  project.artifactRetention = {
    ...current,
    ...patch,
    version: version + 1,
    updatedAt: new Date().toISOString()
  };
  return { status: 200, body: serializeProjectArtifactSettings(project) };
}

export function createProjectToken(
  project: Project,
  body: ApiTokenCreateRequest,
  actorId: string
): ProjectChange {
  const validation = validateApiTokenCreateRequest(body);
  if (validation) return { status: 400, body: { message: validation, redacted: true } };
  const now = new Date().toISOString();
  const current = getProjectAccessSettings(project, project.createdAt);
  const prefix = `th_live_${randomBytes(4).toString("hex")}`;
  const secret = `${prefix}_${randomBytes(24).toString("base64url")}`;
  const token: ProjectApiTokenRecord = {
    createdAt: now,
    createdBy: actorId,
    fingerprint: createHash("sha256").update(secret).digest("hex").slice(0, 16),
    id: randomUUID(),
    name: body.name.trim(),
    ownerSubject: body.ownerSubject.trim(),
    prefix,
    scopes: body.scopes,
    secretHash: hashApiTokenSecret(secret),
    status: "active",
    updatedAt: now,
    ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt } : {})
  };
  project.accessSettings = {
    ...current,
    apiTokens: [token, ...current.apiTokens],
    updatedAt: now
  };
  return {
    status: 201,
    headers: { "cache-control": "no-store" },
    body: {
      kind: "project-api-token-created",
      projectId: project.id,
      token: serializeApiToken(token),
      secret,
      secretShownOnce: true
    },
    events: [tokenAudit(project.id, token, actorId)]
  };
}

export function revokeProjectToken(
  project: Project,
  tokenId: string,
  actorId: string
): ProjectChange {
  const current = getProjectAccessSettings(project, project.createdAt);
  const token = current.apiTokens.find((item) => item.id === tokenId);
  if (!token) return { status: 404, body: { message: "API token not found" } };
  const now = new Date().toISOString();
  const revoked: ProjectApiTokenRecord =
    token.status === "revoked"
      ? token
      : {
          ...token,
          revokedAt: now,
          revokedBy: actorId,
          status: "revoked",
          updatedAt: now
        };
  if (token !== revoked) {
    project.accessSettings = {
      ...current,
      apiTokens: current.apiTokens.map((item) => (item.id === token.id ? revoked : item)),
      updatedAt: now
    };
  }
  return {
    status: 200,
    body: {
      kind: "project-api-token-revoked",
      projectId: project.id,
      token: serializeApiToken(revoked)
    },
    events: token !== revoked ? [tokenAudit(project.id, revoked, actorId)] : []
  };
}

function tokenAudit(projectId: string, token: ProjectApiTokenRecord, actorId: string) {
  const revoked = token.status === "revoked";
  return createSecurityAuditEvent({
    actor: { type: "actor", actorId },
    metadata: {
      fingerprint: token.fingerprint,
      ownerSubject: token.ownerSubject,
      prefix: token.prefix,
      scopes: token.scopes,
      status: token.status
    },
    occurredAt: token.updatedAt,
    outcome: "allowed",
    projectId,
    request: {
      method: revoked ? "DELETE" : "POST",
      route: revoked
        ? "/api/v1/projects/:projectId/settings/access/tokens/:tokenId"
        : "/api/v1/projects/:projectId/settings/access/tokens"
    },
    resource: { type: "api-token", id: token.id, name: token.name },
    type: revoked ? "auth.token.revoked" : "auth.token.created"
  });
}
