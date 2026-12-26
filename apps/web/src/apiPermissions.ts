import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import type {
  AuthTokenScope,
  DeniedUiModel,
  DeniedUiSurface,
  PermissionDeniedError,
  PermissionDeniedReason
} from "./apiTypes.js";

export const M5_DENIED_SURFACES: DeniedUiSurface[] = [
  {
    id: "project",
    title: workspaceText.projectAccessDenied,
    badge: commonText.ready,
    copy: workspaceText.projectMetadataMembersSettingsAre,
    actionLabel: workspaceText.requestAccess
  },
  {
    id: "launch",
    title: workspaceText.launchesHidden,
    badge: commonText.ready,
    copy: workspaceText.launchListsResultsTracesDiagnostics,
    actionLabel: commonText.openLaunch
  },
  {
    id: "artifact",
    title: workspaceText.attachmentsRestricted,
    badge: commonText.ready,
    copy: workspaceText.fileNamesDownloadLinksStorage,
    actionLabel: commonText.downloadAttachment
  },
  {
    id: "mutation",
    title: workspaceText.changesDisabled,
    badge: commonText.ready,
    copy: workspaceText.editingUploadingChangingQualityGates,
    actionLabel: workspaceText.saveChange
  }
];

export function getDeniedUiModel(denied: PermissionDeniedError): DeniedUiModel {
  return {
    shape: "PermissionDeniedError",
    title:
      denied.reason === "missing_token" ? workspaceText.signInRequired : workspaceText.accessDenied,
    message: getSafeDeniedMessage(denied),
    reason: formatDeniedReason(denied.reason),
    resource: formatDeniedResource(denied.resource?.type ?? "project"),
    surfaces: M5_DENIED_SURFACES
  };
}

export function getSafeDeniedMessage(denied: PermissionDeniedError): string {
  return deniedCopyForReason(denied.reason);
}

function deniedCopyForReason(reason: PermissionDeniedReason): string {
  if (reason === "missing_token") {
    return workspaceText.thereNoActiveSessionWorkspace;
  }
  if (reason === "invalid_token") {
    return workspaceText.serviceRejectedCredentials;
  }
  if (reason === "insufficient_scope") {
    return workspaceText.youDoNotHavePermission;
  }
  if (reason === "project_access_denied") {
    return workspaceText.projectAccessDenied;
  }

  return workspaceText.accessDenied;
}

function formatDeniedReason(reason: PermissionDeniedReason): string {
  if (reason === "missing_token") {
    return workspaceText.noActiveSession;
  }
  if (reason === "invalid_token") {
    return workspaceText.authenticationFailed;
  }
  if (reason === "insufficient_scope") {
    return workspaceText.insufficientPermissions;
  }
  if (reason === "project_access_denied") {
    return workspaceText.projectAccessDeniedLowercase;
  }

  return commonText.accessDenied;
}

function formatDeniedResource(resource: string): string {
  if (resource === "project") {
    return workspaceText.project;
  }
  if (resource === "launch") {
    return commonText.launchOne;
  }
  if (resource === "artifact") {
    return workspaceText.attachment;
  }

  return workspaceText.resourceLowercase;
}

export async function readPermissionDeniedError(
  response: Response
): Promise<PermissionDeniedError | undefined> {
  if (response.status !== 401 && response.status !== 403) {
    return undefined;
  }

  try {
    const value = (await response.clone().json()) as unknown;
    return toPermissionDeniedError(value);
  } catch {
    return undefined;
  }
}

function isPermissionDeniedError(value: unknown): value is PermissionDeniedError {
  if (!isRecord(value)) {
    return false;
  }

  return (
    value.error === "permission_denied" &&
    typeof value.message === "string" &&
    isPermissionDeniedReason(value.reason)
  );
}

function toPermissionDeniedError(value: unknown): PermissionDeniedError | undefined {
  if (isPermissionDeniedError(value)) {
    return value;
  }

  if (
    !isRecord(value) ||
    value.error !== "PermissionDeniedError" ||
    typeof value.message !== "string"
  ) {
    return undefined;
  }

  const denied: PermissionDeniedError = {
    error: "permission_denied",
    message: value.message,
    reason: "permission_denied"
  };

  if (Array.isArray(value.requiredScopes)) {
    denied.requiredScopes = value.requiredScopes.filter(isAuthTokenScope);
  }
  if (typeof value.projectId === "string") {
    denied.projectId = value.projectId;
  }

  return denied;
}

function isPermissionDeniedReason(value: unknown): value is PermissionDeniedReason {
  return (
    value === "missing_token" ||
    value === "invalid_token" ||
    value === "insufficient_scope" ||
    value === "project_access_denied" ||
    value === "permission_denied"
  );
}

function isAuthTokenScope(value: unknown): value is AuthTokenScope {
  return (
    value === "mcp:discover" ||
    value === "projects:read" ||
    value === "projects:write" ||
    value === "launches:read" ||
    value === "launches:write" ||
    value === "uploads:read" ||
    value === "uploads:write" ||
    value === "results:read" ||
    value === "results:write" ||
    value === "test-cases:read" ||
    value === "test-cases:write" ||
    value === "artifacts:read" ||
    value === "artifacts:write" ||
    value === "defects:read" ||
    value === "defects:write" ||
    value === "quarantine:write" ||
    value === "settings:read" ||
    value === "settings:write" ||
    value === "exports:read" ||
    value === "security:audit:read" ||
    value === "quality-gates:evaluate"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export class PermissionDeniedHttpError extends Error {
  constructor(readonly denied: PermissionDeniedError) {
    super(getSafeDeniedMessage(denied));
    this.name = "PermissionDeniedHttpError";
  }
}
