import type { ArtifactDescriptor } from "@testhistory/artifacts";
import { detectArtifactContentType } from "@testhistory/artifacts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { hashOpaqueSecret } from "../passwordHash.js";
import { getRequestUserPrincipal, setRequestUserPrincipal } from "../requestAuthContext.js";
import type { AppStore } from "../store.js";
import { authorizeProjectScope } from "./project-auth.js";

type Grant = { sessionId: string; artifactId: string; until: number };
const lifetime = 15 * 60;
const cookieName = "testhistory_playback";
const url = "/api/v1/artifacts/:artifactId/playback";
type Route = { Params: { artifactId: string } };
const params = {
  type: "object",
  required: ["artifactId"],
  properties: { artifactId: { type: "string", pattern: "^[a-f0-9]{64}$" } }
};

export function playableType(artifact: ArtifactDescriptor) {
  const media = detectArtifactContentType(artifact.path, artifact.contentType);
  if (
    media &&
    ["video/mp4", "video/webm", "video/quicktime"].includes(media) &&
    artifact.compression === "none"
  )
    return media;
}

// HTML media elements cannot set an Authorization header. An opaque, short-lived
// cookie has authority for just this playback path and never for the normal API.
export function registerArtifactPlayback(
  app: FastifyInstance,
  store: AppStore,
  send: (
    request: FastifyRequest,
    reply: import("fastify").FastifyReply,
    artifact: ArtifactDescriptor,
    media: string
  ) => Promise<unknown>
) {
  const grants = new Map<string, Grant>();
  function authorized(request: FastifyRequest, id: string, sessionId: string) {
    const session = store.userSessions.get(sessionId);
    if (!session || !(Date.parse(session.expiresAt) > Date.now())) return;
    const user = store.users.get(session.userId);
    const artifact = store.artifacts.get(id);
    if (!artifact || user?.status !== "active") return;
    const projectId = artifact.projectId ?? store.launches.get(artifact.launchId)?.projectId;
    const project = projectId ? store.projects.get(projectId) : undefined;
    const media = playableType(artifact);
    if (!media || !project) return;
    setRequestUserPrincipal(request, { method: "session", sessionId, user });
    if (!authorizeProjectScope(request, project, "artifacts:read")) return { artifact, media };
  }
  app.post<Route>(url, { schema: { tags: ["artifacts"], params } }, async (request, reply) => {
    reply.header("cache-control", "private, no-store");
    const id = request.params.artifactId;
    const principal = getRequestUserPrincipal(request);
    if (principal?.method !== "session" || !authorized(request, id, principal.sessionId))
      return reply.code(403).send({ redacted: true });
    const now = Date.now();
    for (const [key, value] of grants) {
      if (value.until <= now) grants.delete(key);
      else break;
    }
    if (grants.size >= 4096) return reply.code(429).send({ redacted: true });
    const secret = randomBytes(32).toString("base64url");
    grants.set(hashOpaqueSecret(secret), {
      sessionId: principal.sessionId,
      artifactId: id,
      until: now + lifetime * 1000
    });
    const path = url.replace(":artifactId", id);
    const secure = request.protocol === "https" ? "; Secure" : "";
    reply.header(
      "set-cookie",
      cookieName +
        "=" +
        secret +
        "; Path=" +
        path +
        "; HttpOnly; SameSite=Strict; Max-Age=" +
        lifetime +
        secure
    );
    return { expiresInSeconds: lifetime };
  });
  app.route<Route>({
    method: ["GET", "HEAD"],
    url,
    exposeHeadRoute: false,
    schema: { tags: ["artifacts"], params },
    async handler(request, reply) {
      reply
        .header("cache-control", "private, no-store")
        .header("cross-origin-resource-policy", "same-origin");
      const site = request.headers["sec-fetch-site"];
      const header = request.headers.cookie
        ?.split(";")
        .map((value) => value.trim())
        .find((value) => value.startsWith(cookieName + "="));
      const key = header ? hashOpaqueSecret(header.slice(cookieName.length + 1)) : undefined;
      const grant = key ? grants.get(key) : undefined;
      const principal = getRequestUserPrincipal(request);
      if (
        !grant ||
        grant.until <= Date.now() ||
        grant.artifactId !== request.params.artifactId ||
        request.headers.authorization ||
        (principal &&
          (principal.method !== "session" || principal.sessionId !== grant.sessionId)) ||
        (site && site !== "same-origin" && site !== "none")
      ) {
        return reply.code(403).send({ redacted: true });
      }
      const allowed = authorized(request, grant.artifactId, grant.sessionId);
      if (!allowed) return reply.code(403).send({ redacted: true });
      return send(request, reply, allowed.artifact, allowed.media);
    }
  });
  app.addHook("onClose", async () => {
    grants.clear();
  });
}
