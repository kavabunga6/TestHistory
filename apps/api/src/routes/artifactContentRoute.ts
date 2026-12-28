import type { ArtifactDescriptor } from "@testhistory/artifacts";
import type { FastifyRequest, FastifyReply } from "fastify";
import { registerArtifactPlayback } from "./artifactPlayback.js";
import {
  createArtifactPreviewDescriptorFromContent,
  detectArtifactContentType,
  restoreArtifactPayload
} from "@testhistory/artifacts";
import type { FastifyInstance } from "fastify";
import { basename } from "node:path";
import { parseByteRange } from "./byteRange.js";

import type { AppStore } from "../store.js";
import { authorizeArtifactRetentionRequest } from "./artifactRetentionAuth.js";
import {
  isSafeTextPreviewContentType,
  maxBrowserTextPreviewBytes
} from "./uploadAttachmentPreviews.js";

export function registerArtifactContentRoute(app: FastifyInstance, store: AppStore) {
  app.get<{ Params: { artifactId: string } }>(
    "/api/v1/artifacts/:artifactId/preview",
    {
      schema: {
        tags: ["artifacts"],
        params: {
          type: "object",
          additionalProperties: false,
          required: ["artifactId"],
          properties: { artifactId: { type: "string", minLength: 1 } }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true },
          413: { type: "object", additionalProperties: true },
          415: { type: "object", additionalProperties: true }
        }
      }
    },
    async (request, reply) => {
      const resolved = resolveAuthorizedArtifact(request.params.artifactId, request, store);
      if ("statusCode" in resolved) {
        return reply.code(resolved.statusCode).send(resolved.body);
      }

      const { artifact } = resolved;
      if (artifact.originalBytes > maxBrowserTextPreviewBytes) {
        return reply.code(413).send({
          code: "ARTIFACT_PREVIEW_TOO_LARGE",
          message: "Artifact is too large for browser preview",
          maxPreviewBytes: maxBrowserTextPreviewBytes,
          redacted: true
        });
      }
      const object = await store.artifactObjects.getObject(artifact.storageKey);
      if (object === undefined) {
        return reply.code(404).send({ message: "Artifact content not found", redacted: true });
      }
      const contentType = detectArtifactContentType(
        artifact.path,
        artifact.contentType ?? object.contentType
      );
      if (contentType === undefined || !isSafeTextPreviewContentType(contentType)) {
        return reply.code(415).send({ message: "Artifact preview is unavailable", redacted: true });
      }

      const content = restoreArtifactPayload({
        ...artifact,
        contentType,
        payload: object.body
      });
      const preview = createArtifactPreviewDescriptorFromContent({
        artifactId: artifact.id,
        content,
        contentType,
        maxPreviewBytes: maxBrowserTextPreviewBytes,
        path: artifact.path
      });
      if (preview.sha256 !== artifact.sha256) {
        return reply.code(404).send({ message: "Artifact content not found", redacted: true });
      }

      reply.header("cache-control", "private, no-store");
      reply.header("content-security-policy", "sandbox; default-src 'none'");
      reply.header("x-content-type-options", "nosniff");
      return preview;
    }
  );

  // Fastify's automatic HEAD route consumes streams or sets Content-Length to
  // zero for an empty body. Serve HEAD explicitly from the same access check.
  app.route<{ Params: { artifactId: string } }>({
    method: ["GET", "HEAD"],
    exposeHeadRoute: false,
    url: "/api/v1/artifacts/:artifactId/content",
    schema: {
      tags: ["artifacts"],
      params: {
        type: "object",
        additionalProperties: false,
        required: ["artifactId"],
        properties: { artifactId: { type: "string", minLength: 1 } }
      },
      response: {
        200: { type: "string", format: "binary" },
        206: { type: "string", format: "binary" },
        416: { type: "string" },
        403: { type: "object", additionalProperties: true },
        404: { type: "object", additionalProperties: true }
      }
    },
    async handler(request, reply) {
      const resolved = resolveAuthorizedArtifact(request.params.artifactId, request, store);
      if ("statusCode" in resolved) {
        return reply.code(resolved.statusCode).send(resolved.body);
      }
      const { artifact } = resolved;

      return sendContent(request, reply, artifact);
    }
  });
  registerArtifactPlayback(app, store, sendContent);

  async function sendContent(
    request: FastifyRequest,
    reply: FastifyReply,
    artifact: ArtifactDescriptor,
    media?: string
  ) {
    const objects = store.artifactObjects;
    const head = request.method === "HEAD";
    const etag = '"' + artifact.sha256 + '"';
    const ifRange = request.headers["if-range"];
    const range =
      !head && artifact.compression === "none" && (!ifRange || ifRange === etag)
        ? parseByteRange(request.headers.range, artifact.storedBytes)
        : undefined;
    const metadataOnly = head || range === "invalid";
    const content = metadataOnly
      ? undefined
      : objects.openObjectStream && (range || artifact.storedBytes >= 1024 * 1024)
        ? await objects.openObjectStream(artifact.storageKey, range)
        : await objects.getObject(artifact.storageKey);
    const object = metadataOnly ? await objects.headObject(artifact.storageKey) : content;
    const body = content?.body;
    // Fastify owns a stream only after send(). A slow object lookup can outlive
    // the client, so close the file ourselves if the socket has already gone.
    if (reply.raw.destroyed) {
      if (body && !Buffer.isBuffer(body)) body.destroy();
      return reply.hijack();
    }
    if (
      !object ||
      object.storedBytes !== artifact.storedBytes ||
      object.originalBytes !== artifact.originalBytes ||
      object.compression !== artifact.compression ||
      object.sha256 !== artifact.sha256
    ) {
      if (body && !Buffer.isBuffer(body)) body.destroy();
      return reply.code(404).send({ message: "Artifact content not found", redacted: true });
    }
    const downloadName =
      basename(artifact.path).replace(/[^\x20-\x21\x23-\x7e]/g, "_") || "artifact";
    reply.header("cache-control", "private, no-store");
    if (object.compression === "none") {
      reply.header("accept-ranges", "bytes").header("etag", etag);
    }
    if (range === "invalid") {
      return reply
        .code(416)
        .header("content-range", "bytes */" + object.storedBytes)
        .send();
    }
    reply.header("content-disposition", `inline; filename="${downloadName}"`);
    reply.header("content-type", media ?? artifact.contentType ?? "application/octet-stream");
    reply.header("content-length", range ? range.end - range.start + 1 : object.storedBytes);
    reply.header("x-content-type-options", "nosniff");
    if (range) {
      reply
        .code(206)
        .header("content-range", `bytes ${range.start}-${range.end}/${object.storedBytes}`);
      return reply.send(Buffer.isBuffer(body) ? body.subarray(range.start, range.end + 1) : body);
    }
    if (object.compression === "gzip") {
      reply.header("content-encoding", "gzip");
    }
    return reply.send(body);
  }
}

function resolveAuthorizedArtifact(
  artifactId: string,
  request: Parameters<typeof authorizeArtifactRetentionRequest>[0],
  store: AppStore
) {
  const artifact = store.artifacts.get(artifactId);
  if (artifact === undefined) {
    return { statusCode: 404 as const, body: { message: "Artifact not found", redacted: true } };
  }
  const projectId = artifact.projectId ?? store.launches.get(artifact.launchId)?.projectId;
  if (projectId === undefined) {
    return {
      statusCode: 404 as const,
      body: { message: "Artifact project not found", redacted: true }
    };
  }
  const authorizationDenial = authorizeArtifactRetentionRequest(request, store, projectId, false);
  if (authorizationDenial !== undefined) {
    return { statusCode: 403 as const, body: authorizationDenial };
  }
  return { artifact };
}
