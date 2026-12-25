import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hashPassword, verifyPassword } from "../passwordHash.js";
import type { AppStore, UserRecord, UserSessionRecord } from "../store.js";
import { authenticateUser, persistAuthChange, serializeUser } from "./auth.js";

type PasswordBody = { currentPassword: string; newPassword: string };

export function registerAccountRoutes(app: FastifyInstance, store: AppStore) {
  function requireSession(request: FastifyRequest, reply: FastifyReply, admin = false) {
    const principal = authenticateUser(request, store);
    if (!principal) {
      reply.code(401).send({ message: "Authentication required", redacted: true });
      return;
    }
    if (principal.method !== "session" || (admin && principal.user.role !== "admin")) {
      reply.code(403).send({ message: "Access denied", redacted: true });
      return;
    }
    return principal;
  }

  app.patch<{ Body: { name: string } }>("/api/v1/auth/me", async (request, reply) => {
    const principal = requireSession(request, reply);
    if (!principal) return reply;
    const body = request.body;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 100 || Object.keys(body).length !== 1) {
      return reply.code(400).send({ message: "Invalid profile fields", redacted: true });
    }
    const updated = { ...principal.user, name, updatedAt: new Date().toISOString() };
    store.users.set(updated.id, updated);
    if (!persistAuthChange(store, reply, () => store.users.set(updated.id, principal.user)))
      return reply;
    return { kind: "profile-updated", user: serializeUser(updated) };
  });

  app.get("/api/v1/auth/sessions", async (request, reply) => {
    const principal = requireSession(request, reply);
    if (!principal) return reply;
    const now = Date.now();
    const items = sessionsOf(store, principal.user.id)
      .filter((session) => Date.parse(session.expiresAt) > now)
      .map(({ id, createdAt, expiresAt, lastUsedAt }) => ({
        id,
        createdAt,
        expiresAt,
        lastUsedAt,
        current: id === principal.sessionId
      }))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          (b.lastUsedAt ?? b.createdAt).localeCompare(a.lastUsedAt ?? a.createdAt)
      );
    return { kind: "session-list", items };
  });

  app.delete<{ Params: { sessionId: string } }>(
    "/api/v1/auth/sessions/:sessionId",
    async (request, reply) => {
      const principal = requireSession(request, reply);
      if (!principal) return reply;
      const { sessionId } = request.params;
      const session = store.userSessions.get(
        sessionId === "current" ? principal.sessionId : sessionId
      );
      if (
        !session ||
        session.userId !== principal.user.id ||
        !(Date.parse(session.expiresAt) > Date.now())
      ) {
        return reply.code(404).send({ message: "Session not found", redacted: true });
      }
      if (!revokeSessions(store, reply, [session])) return reply;
      return { kind: "session-revoked" };
    }
  );

  app.delete("/api/v1/auth/sessions", async (request, reply) => {
    const principal = requireSession(request, reply);
    if (!principal) return reply;
    if (!revokeSessions(store, reply, sessionsOf(store, principal.user.id))) return reply;
    return { kind: "sessions-revoked" };
  });

  app.get("/api/v1/auth/users", async (request, reply) => {
    const principal = requireSession(request, reply, true);
    if (!principal) return reply;
    const items = Array.from(store.users.values())
      .filter((user) => user.id !== principal.user.id && user.status === "active")
      .map(serializeUser);
    return { kind: "account-list", items };
  });

  app.post<{ Body: PasswordBody }>("/api/v1/auth/password", async (request, reply) => {
    const principal = requireSession(request, reply);
    if (!principal) return reply;
    return changePassword(
      store,
      reply,
      request.body,
      principal.user,
      principal.user,
      principal.sessionId
    );
  });

  app.post<{ Params: { userId: string }; Body: PasswordBody }>(
    "/api/v1/auth/users/:userId/password",
    async (request, reply) => {
      const principal = requireSession(request, reply, true);
      if (!principal) return reply;
      if (request.params.userId === principal.user.id) {
        return reply
          .code(403)
          .send({ message: "Use the personal password endpoint", redacted: true });
      }
      const target = store.users.get(request.params.userId);
      if (target?.status !== "active") {
        return reply.code(404).send({ message: "User not found", redacted: true });
      }
      return changePassword(store, reply, request.body, principal.user, target);
    }
  );
}

function sessionsOf(store: AppStore, userId: string) {
  return Array.from(store.userSessions.values()).filter((session) => session.userId === userId);
}

function revokeSessions(
  store: AppStore,
  reply: FastifyReply,
  sessions: UserSessionRecord[],
  previousUser?: UserRecord
) {
  for (const session of sessions) store.userSessions.delete(session.id);
  return persistAuthChange(store, reply, () => {
    if (previousUser) store.users.set(previousUser.id, previousUser);
    for (const session of sessions) store.userSessions.set(session.id, session);
  });
}

function changePassword(
  store: AppStore,
  reply: FastifyReply,
  body: PasswordBody,
  actor: UserRecord,
  target: UserRecord,
  keepSessionId?: string
) {
  if (
    typeof body?.currentPassword !== "string" ||
    !body.currentPassword ||
    typeof body.newPassword !== "string" ||
    body.newPassword.length < 8 ||
    body.newPassword.length > 256 ||
    !body.newPassword.trim() ||
    Object.keys(body).length !== 2
  ) {
    return reply.code(400).send({ message: "Invalid password fields", redacted: true });
  }
  // An admin proves their own identity. Never compare a supplied password to
  // another user's credentials or reveal whether their old password matched.
  if (!verifyPassword(body.currentPassword, actor.passwordHash)) {
    return reply.code(422).send({ message: "Incorrect current password", redacted: true });
  }
  if (body.currentPassword === body.newPassword) {
    return reply.code(409).send({ message: "Choose a different password", redacted: true });
  }
  const sessions = sessionsOf(store, target.id).filter((session) => session.id !== keepSessionId);
  store.users.set(target.id, {
    ...target,
    passwordHash: hashPassword(body.newPassword),
    updatedAt: new Date().toISOString()
  });
  if (!revokeSessions(store, reply, sessions, target)) return reply;
  return { kind: "password-changed" };
}
