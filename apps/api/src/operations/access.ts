import type { FastifyRequest } from "fastify";
import type { AppStore } from "../store.js";
import { getRequestUserPrincipal } from "../requestAuthContext.js";
export function sessionUser(request: FastifyRequest, store: AppStore) {
  const principal = getRequestUserPrincipal(request);
  if (principal?.method !== "session") return;
  return activeUser(store, principal.user.id, principal.sessionId);
}
function activeUser(store: AppStore, userId: string, sessionId: string) {
  const session = store.userSessions.get(sessionId);
  const user = store.users.get(userId);
  if (
    user?.status === "active" &&
    session?.userId === user.id &&
    Date.parse(session.expiresAt) > Date.now()
  )
    return user;
}
export function adminCheck(request: FastifyRequest, store: AppStore) {
  const principal = getRequestUserPrincipal(request);
  if (principal?.method !== "session") return () => false;
  const userId = principal.user.id,
    sessionId = principal.sessionId;
  return () => activeUser(store, userId, sessionId)?.role === "admin";
}
