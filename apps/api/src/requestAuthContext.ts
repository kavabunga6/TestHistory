import type { FastifyRequest } from "fastify";
import type { UserRecord } from "./store.js";

export type UserPrincipal =
  | { method: "session"; sessionId: string; user: UserRecord }
  | { method: "personal-token"; tokenId: string; scopes: string[]; user: UserRecord };

const requestPrincipals = new WeakMap<FastifyRequest, UserPrincipal>();

export function isAuthRoute(request: FastifyRequest): boolean {
  return request.routeOptions.url?.startsWith("/api/v1/auth/") === true;
}

export function getRequestUserPrincipal(request: FastifyRequest): UserPrincipal | undefined {
  return requestPrincipals.get(request);
}

export function setRequestUserPrincipal(request: FastifyRequest, principal: UserPrincipal): void {
  requestPrincipals.set(request, principal);
}

export function trustedHeaderAuthEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" || process.env.TESTHISTORY_TRUSTED_HEADER_AUTH === "true"
  );
}
