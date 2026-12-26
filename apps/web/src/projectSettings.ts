import type { CurrentUser } from "./auth.js";
import { commonText } from "./i18n/commonText.js";
import { locale } from "./i18n/language.js";
import { settingsText } from "./i18n/settingsText.js";
import type {
  ApiTokenScope,
  ApiTokenStatus,
  CustomFieldMapping,
  IntegrationLinkProvider,
  ProjectAccessChange,
  ProjectApiToken,
  ProjectArtifactRetention,
  ProjectMember,
  ProjectMemberStatus,
  ProjectRole,
  ProjectSettings,
  ProjectSettingsAccess,
  RetentionPolicy,
  VisibilityPolicy
} from "./projectSettingsTypes.js";
import {
  fetchForUi,
  readJsonForUi,
  requireOkForUi,
  UserFacingRequestError
} from "./userFacingErrors.js";
export type * from "./projectSettingsTypes.js";
export { roleLabels, tokenScopeLabels } from "./projectSettingsTypes.js";

export function buildProviderLink(provider: IntegrationLinkProvider, value: string): string {
  const suffix = provider.suffixTemplate.replaceAll("{value}", value);
  return `${provider.baseUrl}${provider.encodeSuffix ? encodeURIComponent(suffix) : suffix}`;
}

export function resolveIssueTrackerLink(
  providers: IntegrationLinkProvider[],
  value: string
): string | undefined {
  const provider = providers.find(
    (candidate) =>
      candidate.enabled &&
      (candidate.source.kind === "issue" ||
        (candidate.source.kind === "label" && candidate.preset === "jira"))
  );

  return provider === undefined ? undefined : buildProviderLink(provider, value);
}

type ApiProjectReadModel = {
  id: string;
  key: string;
  name: string;
};

type ApiProjectAccessSettingsReadModel = {
  kind: "project-access-settings";
  sectionVersions?: ProjectSettings["sectionVersions"];
  project: {
    id: string;
    key: string;
    name: string;
    visibility: ProjectSettings["project"]["visibility"];
  };
  memberships: Array<{
    id: string;
    displayName: string;
    subject: string;
    email?: string;
    role: ProjectRole;
    source: ProjectMember["source"];
    status: ProjectMemberStatus;
    lastActiveAt?: string;
  }>;
  apiTokens: Array<{
    id: string;
    name: string;
    prefix: string;
    ownerSubject: string;
    status: ApiTokenStatus;
    scopes: ApiTokenScope[];
    createdAt: string;
    lastUsedAt?: string;
    expiresAt?: string;
  }>;
  visibilityPolicies: VisibilityPolicy[];
  integrationProviders: Array<Omit<IntegrationLinkProvider, "previewValue">>;
  customFieldMappings: CustomFieldMapping[];
};

type ApiProjectArtifactSettingsReadModel = {
  kind: "project-artifact-settings";
  projectId: string;
  retention: ProjectArtifactRetention;
  retentionPolicies?: RetentionPolicy[];
};

type ApiTokenCreateResponse = {
  secret: string;
  token: ApiProjectAccessSettingsReadModel["apiTokens"][number];
};

export async function loadProjectSettingsFromApi(
  projectId?: string,
  signal?: AbortSignal
): Promise<ProjectSettings> {
  const project =
    projectId !== undefined
      ? { id: projectId }
      : (
          await getProjectSettingsJson<ApiProjectReadModel[]>(
            "/api/v1/projects",
            signal ? { signal } : undefined
          )
        )[0];
  if (project === undefined) {
    throw new Error(settingsText.noProjectsAvailableCreateProject);
  }

  const payload = await getProjectSettingsJson<ApiProjectAccessSettingsReadModel>(
    `/api/v1/projects/${encodeURIComponent(project.id)}/settings/access`,
    {
      signal: signal ?? null,
      headers: projectSettingsHeaders(project.id, "settings:read")
    }
  );
  const artifactPayload = await getProjectSettingsJson<ApiProjectArtifactSettingsReadModel>(
    `/api/v1/projects/${encodeURIComponent(project.id)}/settings/artifacts`,
    {
      signal: signal ?? null,
      headers: projectSettingsHeaders(project.id, "settings:read")
    }
  );

  if (payload.project.id !== project.id || artifactPayload.projectId !== project.id) {
    throw new UserFacingRequestError("invalid-response");
  }
  return mapApiProjectSettings(payload, {
    ...artifactPayload.retention,
    retentionPolicies:
      artifactPayload.retentionPolicies ?? artifactPayload.retention.retentionPolicies ?? []
  });
}

export async function loadIntegrationLinkProvidersFromApi(
  projectId?: string
): Promise<IntegrationLinkProvider[]> {
  const project =
    projectId !== undefined
      ? { id: projectId }
      : (await getProjectSettingsJson<ApiProjectReadModel[]>("/api/v1/projects"))[0];
  if (project === undefined) {
    return [];
  }

  const payload = await getProjectSettingsJson<ApiProjectAccessSettingsReadModel>(
    `/api/v1/projects/${encodeURIComponent(project.id)}/settings/access`,
    { headers: projectSettingsHeaders(project.id, "settings:read") }
  );

  return payload.integrationProviders.map((provider) => ({
    ...provider,
    previewValue:
      provider.preset === "testrail" ? "1042" : provider.preset === "custom" ? "REQ-84" : "AUTH-912"
  }));
}

export async function createProjectSettingsApiToken(input: {
  projectId: string;
  name: string;
  ownerSubject: string;
  scopes: ApiTokenScope[];
  expiresAt: string;
}): Promise<{ secret: string; token: ProjectApiToken }> {
  const payload = await getProjectSettingsJson<ApiTokenCreateResponse>(
    `/api/v1/projects/${encodeURIComponent(input.projectId)}/settings/access/tokens`,
    {
      body: JSON.stringify({
        expiresAt: normalizeTokenExpiry(input.expiresAt),
        name: input.name,
        ownerSubject: input.ownerSubject,
        scopes: input.scopes
      }),
      headers: {
        ...projectSettingsHeaders(input.projectId, "settings:write"),
        "content-type": "application/json"
      },
      method: "POST"
    }
  );

  return {
    secret: payload.secret,
    token: mapApiToken(payload.token)
  };
}

export async function revokeProjectSettingsApiToken(
  projectId: string,
  tokenId: string
): Promise<ProjectApiToken> {
  const payload = await getProjectSettingsJson<{ token: ApiTokenCreateResponse["token"] }>(
    `/api/v1/projects/${encodeURIComponent(
      projectId
    )}/settings/access/tokens/${encodeURIComponent(tokenId)}`,
    {
      headers: projectSettingsHeaders(projectId, "settings:write"),
      method: "DELETE"
    }
  );

  return mapApiToken(payload.token);
}

function accessPatch(change: ProjectAccessChange) {
  switch (change.section) {
    case "memberships":
      return {
        memberships: change.members.map((member) => ({
          displayName: member.name,
          email: member.email,
          id: member.id,
          role: member.role,
          source: member.source,
          status: member.status,
          subject: member.subject ?? member.email
        }))
      };
    case "visibility":
      return {
        visibility: change.visibility,
        visibilityPolicies: change.visibilityPolicies
      };
    case "integrationProviders":
      return {
        integrationProviders: change.integrationProviders.map(
          ({ previewValue: _previewValue, ...provider }) => provider
        )
      };
    case "customFieldMappings":
      return { customFieldMappings: change.customFieldMappings };
  }
}

export async function saveProjectAccessSettings(
  settings: ProjectSettings,
  change: ProjectAccessChange
): Promise<ProjectSettings> {
  const payload = await getProjectSettingsJson<ApiProjectAccessSettingsReadModel>(
    `/api/v1/projects/${encodeURIComponent(settings.project.id)}/settings/access`,
    {
      body: JSON.stringify({
        ...accessPatch(change),
        expectedVersion: settings.sectionVersions?.[change.section]
      }),
      headers: {
        ...projectSettingsHeaders(settings.project.id, "settings:write"),
        "content-type": "application/json"
      },
      method: "PATCH"
    }
  );

  if (payload.project.id !== settings.project.id)
    throw new UserFacingRequestError("invalid-response");
  return mapApiProjectSettings(payload, settings.artifactRetention);
}

export async function saveProjectArtifactSettings(
  projectId: string,
  retention: ProjectArtifactRetention
): Promise<ProjectArtifactRetention> {
  const payload = await getProjectSettingsJson<ApiProjectArtifactSettingsReadModel>(
    `/api/v1/projects/${encodeURIComponent(projectId)}/settings/artifacts`,
    {
      body: JSON.stringify({
        expectedVersion: retention.version,
        attachmentRetentionDays: retention.attachmentRetentionDays,
        cleanupGraceDays: retention.cleanupGraceDays,
        compressRetainedTextArtifacts: retention.compressRetainedTextArtifacts,
        deleteBinaryArtifactsAfterRetention: retention.deleteBinaryArtifactsAfterRetention,
        retentionPolicies: retention.retentionPolicies
      }),
      headers: {
        ...projectSettingsHeaders(projectId, "settings:write"),
        "content-type": "application/json"
      },
      method: "PATCH"
    }
  );

  if (payload.projectId !== projectId) throw new UserFacingRequestError("invalid-response");
  return {
    ...payload.retention,
    retentionPolicies: payload.retentionPolicies ?? payload.retention.retentionPolicies ?? []
  };
}

function mapApiProjectSettings(
  payload: ApiProjectAccessSettingsReadModel,
  artifactRetention: ProjectArtifactRetention
): ProjectSettings {
  return {
    apiTokens: payload.apiTokens.map(mapApiToken),
    ...(payload.sectionVersions && { sectionVersions: payload.sectionVersions }),
    artifactRetention,
    customFieldMappings: payload.customFieldMappings,
    integrationProviders: payload.integrationProviders.map((provider) => ({
      ...provider,
      previewValue:
        provider.preset === "testrail"
          ? "1042"
          : provider.preset === "custom"
            ? "REQ-84"
            : "AUTH-912"
    })),
    members: payload.memberships.map((member) => ({
      email: member.email ?? member.subject,
      id: member.id,
      lastActive: formatMemberActivity(member.lastActiveAt),
      name: member.displayName,
      role: member.role,
      source: member.source,
      status: member.status,
      subject: member.subject
    })),
    owners: payload.memberships
      .filter((member) => member.role === "owner" && member.status === "active")
      .map((member) => member.displayName),
    project: payload.project,
    retentionPolicies: artifactRetention.retentionPolicies,
    visibilityPolicies: payload.visibilityPolicies
  };
}

export function formatMemberActivity(value: string | undefined): string {
  if (!value) {
    return commonText.noDataLowercase;
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return value;
  }
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime())
    ? value
    : new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(timestamp);
}

function mapApiToken(
  token: ApiProjectAccessSettingsReadModel["apiTokens"][number]
): ProjectApiToken {
  return {
    createdAt: token.createdAt,
    expiresAt: token.expiresAt ?? settingsText.neverExpires,
    id: token.id,
    lastUsedAt: token.lastUsedAt ?? settingsText.neverUsed,
    name: token.name,
    owner: token.ownerSubject,
    prefix: token.prefix,
    scopes: token.scopes,
    status: token.status
  };
}

function projectSettingsHeaders(projectId: string, scope: "settings:read" | "settings:write") {
  const token = getStoredSessionToken();
  return {
    ...(token !== undefined ? { authorization: `Bearer ${token}` } : {}),
    "x-testhistory-actor-id": resolveProjectSettingsActorId(),
    "x-testhistory-project-scope": projectId,
    "x-testhistory-scopes": scope
  };
}

export function getProjectSettingsAccess(
  settings: ProjectSettings,
  actor: string | CurrentUser = resolveProjectSettingsActorId()
): ProjectSettingsAccess {
  const actorId = typeof actor === "string" ? actor : actor.email;
  const id = typeof actor === "string" ? actor : actor.id;
  const active = typeof actor === "string" || actor.status === "active";
  const admin =
    typeof actor === "string" ? resolveCurrentUserRole() === "admin" : actor.role === "admin";
  if (active && admin) {
    return {
      actorId,
      role: "owner",
      canManageTokens: true,
      canReadSettings: true,
      canWriteSettings: true,
      state: "write"
    };
  }

  const member = active
    ? settings.members.find((item) => {
        const subject = item.subject ?? item.email;
        return (
          item.status === "active" &&
          subject.length > 0 &&
          (subject === id || subject.toLowerCase() === actorId.toLowerCase())
        );
      })
    : undefined;
  const role = member?.role;
  const canReadSettings = role === "owner" || role === "maintainer";
  const canWriteSettings = role === "owner";

  return {
    actorId,
    ...(role !== undefined ? { role } : {}),
    canManageTokens: canWriteSettings,
    canReadSettings,
    canWriteSettings,
    state: canWriteSettings ? "write" : canReadSettings ? "read-only" : "denied"
  };
}

function getStoredSessionToken(): string | undefined {
  try {
    return globalThis.localStorage?.getItem("testhistory.sessionToken") ?? undefined;
  } catch {
    return undefined;
  }
}

function resolveCurrentUserRole(): string | undefined {
  try {
    return globalThis.localStorage?.getItem("testhistory.userRole") ?? undefined;
  } catch {
    return undefined;
  }
}

export function resolveProjectSettingsActorId(): string {
  try {
    const configured = globalThis.localStorage?.getItem("testhistory.actorId")?.trim();
    if (configured !== undefined && configured.length > 0) {
      return configured;
    }
  } catch {
    // localStorage may be unavailable in server-side rendering or locked-down browsers.
  }

  return "project-owner";
}

function normalizeTokenExpiry(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) && !Number.isNaN(Date.parse(value))) return value;
  // Older drafts contained the translated option label instead of the day count.
  const days = Number(value.match(/(?:^|\s)(30|90|180)(?:$|\s)/)?.[1] ?? 90);
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

async function getProjectSettingsJson<T>(url: string, init?: RequestInit): Promise<T> {
  const timeout = AbortSignal.timeout(20000);
  const response = await fetchForUi(url, {
    ...init,
    signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  });
  requireOkForUi(response);
  return readJsonForUi<T>(response);
}
