import { workspaceText } from "./i18n/workspaceText.js";
import { PermissionDeniedHttpError, getSafeDeniedMessage } from "./apiPermissions.js";

type RequestFailureKind = "http" | "network" | "invalid-response";

export class UserFacingRequestError extends Error {
  constructor(
    readonly kind: RequestFailureKind,
    readonly status?: number
  ) {
    super(requestFailureMessage(kind, status));
    this.name = "UserFacingRequestError";
  }
}

export async function fetchForUi(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    throw new UserFacingRequestError("network");
  }
}

export function requireOkForUi(response: Response): void {
  if (!response.ok) {
    throw new UserFacingRequestError("http", response.status);
  }
}

export async function readJsonForUi<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    throw new UserFacingRequestError("invalid-response");
  }
}

export function toUserErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof UserFacingRequestError) {
    return error.message;
  }
  if (error instanceof PermissionDeniedHttpError) {
    return getSafeDeniedMessage(error.denied);
  }
  return fallback;
}

function requestFailureMessage(kind: RequestFailureKind, status?: number): string {
  if (kind === "network") {
    return workspaceText.cannotReachServerCheckConnection;
  }
  if (kind === "invalid-response") {
    return workspaceText.serviceReturnedUnexpectedResponseTry;
  }
  if (status === 401) {
    return workspaceText.cannotVerifySessionSignAgain;
  }
  if (status === 403) {
    return workspaceText.youDoNotHavePermissionLabel;
  }
  if (status === 404) {
    return workspaceText.dataNotFoundRefreshPage;
  }
  if (status === 409) {
    return workspaceText.dataChangedRefreshPageTry;
  }
  if (status === 429) {
    return workspaceText.tooManyRequestsWaitMoment;
  }
  if (status !== undefined && status >= 500) {
    return workspaceText.serviceTemporarilyUnavailableTryAgain;
  }
  return workspaceText.requestFailedCheckInputTry;
}
