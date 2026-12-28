import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { adminCheck } from "../operations/access.js";
import type { BackupDownload } from "../operations/backupDownload.js";
import { validBackupId } from "../operations/backupHistory.js";
import type { BackupService } from "../operations/backupService.js";
import { hashOpaqueSecret } from "../passwordHash.js";
import { getRequestUserPrincipal, setRequestUserPrincipal } from "../requestAuthContext.js";
import type { AppStore } from "../store.js";

const base = "/api/v1/operations/backups";
const item = base + "/:backupId";
const download = item + "/download";
const schema = { tags: ["system"] };
type Entry = { Params: { backupId: string } };
type Query = { limit?: number; offset?: number };

function rejected(reply: FastifyReply, error: string) {
  const code =
    error === "invalid_request"
      ? 400
      : error === "permission_denied"
        ? 403
        : error === "delete_failed"
          ? 503
          : 409;
  return reply.code(code).send({ error, redacted: true });
}

function disconnect(reply: FastifyReply) {
  const controller = new AbortController();
  if (reply.raw.destroyed) controller.abort();
  else reply.raw.once("close", () => controller.abort());
  return controller.signal;
}

function empty(body: unknown) {
  return (
    body === undefined ||
    (!!body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 0)
  );
}

export function registerBackupHistory(
  app: FastifyInstance,
  store: AppStore,
  backups: BackupService
) {
  app.get<{ Querystring: Query }>(
    base,
    {
      schema: {
        ...schema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            limit: { type: "integer", minimum: 1, maximum: 100 },
            offset: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }
          }
        }
      }
    },
    async (request, reply) => {
      const { offset = 0, limit = 25 } = request.query;
      const allowed = adminCheck(request, store);
      const page = await backups.list(offset, limit, disconnect(reply))?.catch(() => undefined);
      if (!allowed()) return rejected(reply, "permission_denied");
      return page ?? rejected(reply, "backup_unavailable");
    }
  );

  app.post<Entry>(item + "/verify", { schema, bodyLimit: 1024 }, async (request, reply) => {
    const id = request.params.backupId;
    if (!validBackupId(id) || !empty(request.body)) return rejected(reply, "invalid_request");
    const result = await backups.checkSelected(id, adminCheck(request, store));
    if (result !== "started") return rejected(reply, result);
    return reply.code(202).send(backups.status());
  });

  app.delete<Entry & { Body: { confirmed?: boolean; confirmation?: string } }>(
    item,
    { schema, bodyLimit: 1024 },
    async (request, reply) => {
      const id = request.params.backupId;
      if (
        !validBackupId(id) ||
        request.body?.confirmed !== true ||
        request.body.confirmation !== id ||
        Object.keys(request.body).length !== 2
      )
        return rejected(reply, "invalid_request");
      const result = await backups.remove(id, adminCheck(request, store));
      if (result !== "removed") return rejected(reply, result);
      return { removed: id };
    }
  );
  registerDownloads(app, store, backups);
}

const cookie = "testhistory_backup_download";
const lifetime = 60;

// Native downloads work on HTTP intranets too. Like media playback, use a
// path-scoped HttpOnly grant instead of a session or secret in a URL. Here it
// is single-use, and the admin session must still be live when redeemed.
function registerDownloads(app: FastifyInstance, store: AppStore, backups: BackupService) {
  type Grant = {
    sessionId: string;
    id: string;
    until: number;
    timer: NodeJS.Timeout;
    reservation: BackupDownload;
  };
  const grants = new Map<string, Grant>();
  const redeemed = new WeakMap<FastifyRequest, BackupDownload>();
  function expire(hash: string) {
    const grant = grants.get(hash);
    if (!grant) return;
    clearTimeout(grant.timer);
    grants.delete(hash);
    grant.reservation.release();
  }
  app.addHook("onClose", async () => {
    for (const key of grants.keys()) expire(key);
  });
  app.post<Entry>(download, { schema, bodyLimit: 1024 }, async (request, reply) => {
    const id = request.params.backupId;
    if (!validBackupId(id) || !empty(request.body)) return rejected(reply, "invalid_request");
    const principal = getRequestUserPrincipal(request);
    if (principal?.method !== "session") return rejected(reply, "permission_denied");
    for (const [hash, grant] of grants) {
      if (grant.until <= Date.now() || (grant.id === id && grant.sessionId === principal.sessionId))
        expire(hash);
    }
    const token = randomBytes(32).toString("base64url");
    const key = hashOpaqueSecret(token);
    const reservation = await backups.download(id, adminCheck(request, store), disconnect(reply));
    if (typeof reservation === "string") return rejected(reply, reservation);
    grants.set(key, {
      sessionId: principal.sessionId,
      id,
      reservation,
      until: Date.now() + lifetime * 1000,
      timer: setTimeout(() => expire(key), lifetime * 1000).unref()
    });
    const path = download.replace(":backupId", id);
    reply.header(
      "Set-Cookie",
      cookie +
        "=" +
        token +
        "; Path=" +
        path +
        "; HttpOnly; SameSite=Strict; Max-Age=" +
        lifetime +
        (request.protocol === "https" ? "; Secure" : "")
    );
    return { expiresInSeconds: lifetime };
  });

  async function redeem(request: FastifyRequest<Entry>, reply: FastifyReply) {
    if (getRequestUserPrincipal(request) || request.headers.authorization) return;
    const site = request.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") return;
    const value = request.headers.cookie
      ?.split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookie + "="));
    if (!value) return;
    const key = hashOpaqueSecret(value.slice(cookie.length + 1));
    const grant = grants.get(key);
    if (!grant || grant.id !== request.params.backupId) return;
    if (grant.until <= Date.now()) return expire(key);
    grants.delete(key);
    clearTimeout(grant.timer);
    redeemed.set(request, grant.reservation);
    reply.raw.once("close", grant.reservation.release);
    const session = store.userSessions.get(grant.sessionId);
    const user = session && store.users.get(session.userId);
    // The operations preHandler enforces session expiry, active user and admin role.
    if (user)
      setRequestUserPrincipal(request, { method: "session", user, sessionId: grant.sessionId });
  }

  app.get<Entry>(
    download,
    { schema, exposeHeadRoute: false, preValidation: redeem },
    async (request, reply) => {
      const id = request.params.backupId;
      if (!validBackupId(id)) return rejected(reply, "invalid_request");
      const allowed = adminCheck(request, store);
      const closed = disconnect(reply);
      const reservation = redeemed.get(request) ?? (await backups.download(id, allowed, closed));
      if (typeof reservation === "string") return rejected(reply, reservation);
      if (reply.raw.destroyed) {
        reservation.release();
        return reply.hijack();
      }
      const transfer = reservation.open(allowed, closed);
      if (typeof transfer === "string") return rejected(reply, transfer);
      return reply
        .type("application/x-tar")
        .header("Content-Disposition", 'attachment; filename="' + transfer.filename + '"')
        .header("Content-Length", transfer.size)
        .header("X-Content-Type-Options", "nosniff")
        .header("X-Accel-Buffering", "no")
        .header("Cross-Origin-Resource-Policy", "same-origin")
        .send(transfer.stream);
    }
  );
}
