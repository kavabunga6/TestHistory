import { readBinaryPart } from "./uploadTransport.js";
import { replaySession, uploadIdentity } from "./uploadReplay.js";
import { defaultArtifactPolicy } from "@testhistory/artifacts";
import type { FastifyInstance } from "fastify";
import type { AppStore, UploadSession, UploadSessionFile } from "../store.js";

import { ensureLaunchAcceptsUploads } from "./uploadAdmission.js";
import {
  buildJobIngestionStatus,
  buildSessionIngestionStatus,
  serializeUploadJob,
  serializeUploadSession
} from "./uploadSerialization.js";
import { completeUpload, writeChunk, type ChunkRequest } from "./uploadChunkCommands.js";
import { resolveUploadAccess, runRequestedUploadSession } from "./uploadSessionAccess.js";
import { refreshCommittedUpload } from "./uploadRefresh.js";
import { findUploadJob, insertUploadSession } from "./uploadSessionStore.js";
import {
  normalizeChunkedUploadFiles,
  sum,
  validateChunkedUploadFiles
} from "./uploadChunkValidation.js";
import type { ChunkedUploadFileInput } from "./uploadTypes.js";

export async function registerUploadChunkedRoutes(app: FastifyInstance, store: AppStore) {
  app.get<{ Params: { uploadId: string } }>(
    "/api/v1/uploads/:uploadId/status",
    {
      schema: {
        tags: ["uploads"],
        params: {
          type: "object",
          required: ["uploadId"],
          properties: { uploadId: { type: "string" } }
        },
        response: {
          200: {
            type: "object",
            additionalProperties: true
          }
        }
      }
    },
    async (request, reply) => {
      const { uploadId } = request.params;
      const job = store.uploadSessions.has(uploadId)
        ? undefined
        : await findUploadJob(store, uploadId);
      if (job !== undefined) {
        const access = resolveUploadAccess(store, request, job.launchId, "read");
        if (!access.launch) return reply.code(access.code).send(access.body);
        return buildJobIngestionStatus(store, job);
      }

      const current = await runRequestedUploadSession(
        store,
        request,
        undefined,
        "Upload status not found"
      );
      if ("code" in current) return reply.code(current.code).send(current.body);
      return buildSessionIngestionStatus(store, current.session);
    }
  );

  app.post<{
    Params: { launchId: string };
    Body: {
      path?: string;
      totalChunks?: number;
      totalBytes?: number;
      files?: ChunkedUploadFileInput[];
    };
  }>(
    "/api/v1/launches/:launchId/uploads/chunked",
    {
      schema: {
        tags: ["uploads"],
        params: {
          type: "object",
          required: ["launchId"],
          properties: { launchId: { type: "string" } }
        },
        body: {
          type: "object",
          properties: {
            path: { type: "string" },
            totalChunks: { type: "number", minimum: 1 },
            totalBytes: { type: "number", minimum: 0 },
            files: {
              type: "array",
              items: {
                type: "object",
                required: ["path", "totalChunks"],
                properties: {
                  path: { type: "string" },
                  totalChunks: { type: "number", minimum: 1 },
                  totalBytes: { type: "number", minimum: 0 }
                }
              }
            }
          }
        }
      }
    },
    async (request, reply) => {
      if (
        store.driver === "postgres" &&
        (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(request.params.launchId) ||
          !(await refreshCommittedUpload(store, request.params.launchId, false)))
      )
        return reply.code(404).send({ message: "Launch not found" });
      const access = resolveUploadAccess(store, request, request.params.launchId, "write");
      if (!access.launch) return reply.code(access.code).send(access.body);
      const { launch } = access;
      const uploadStateError = ensureLaunchAcceptsUploads(launch);
      if (uploadStateError !== undefined) {
        return reply.code(409).send(uploadStateError);
      }

      const policy = defaultArtifactPolicy();
      const files = normalizeChunkedUploadFiles(request.body);
      const validation = validateChunkedUploadFiles(files, policy);
      if (validation !== undefined) {
        return reply.code(400).send({ message: validation });
      }

      const now = new Date().toISOString();
      const fileStates = new Map<string, UploadSessionFile>(
        files.map((file) => [
          file.path,
          {
            path: file.path,
            totalChunks: file.totalChunks,
            receivedChunks: 0,
            ...(file.totalBytes !== undefined ? { totalBytes: file.totalBytes } : {}),
            receivedBytes: 0,
            chunks: new Map()
          }
        ])
      );
      const key = request.headers["idempotency-key"];
      const id = uploadIdentity("session", launch.id, key);
      if (!id) return reply.code(400).send({ message: "Invalid idempotency key" });
      const session: UploadSession = {
        id,
        launchId: launch.id,
        path: files.length === 1 ? files[0]!.path : "__parallel__",
        status: "open",
        totalChunks: sum(files.map((file) => file.totalChunks)),
        receivedChunks: 0,
        ...(files.every((file) => file.totalBytes !== undefined)
          ? { totalBytes: sum(files.map((file) => file.totalBytes ?? 0)) }
          : {}),
        receivedBytes: 0,
        files: fileStates,
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(
          Date.parse(now) + policy.uploadSessionTtlMinutes * 60 * 1000
        ).toISOString()
      };
      if (!(await insertUploadSession(store, session, key !== undefined))) {
        if (key !== undefined) {
          const previous = await replaySession(store, session);
          if (previous) return reply.send(serializeUploadSession(previous));
          return reply.code(409).send({ message: "Conflicting session request" });
        }
        return reply.code(409).send({ message: "Launch no longer accepts uploads" });
      }

      return reply.code(201).send(serializeUploadSession(session));
    }
  );

  app.put<{
    Params: { uploadId: string; index: string };
    Body: ChunkRequest;
    Querystring: { compact?: string };
  }>(
    "/api/v1/uploads/:uploadId/chunks/:index",
    {
      schema: {
        tags: ["uploads"],
        params: {
          type: "object",
          required: ["uploadId", "index"],
          properties: {
            uploadId: { type: "string" },
            index: { type: "string" }
          }
        },
        body: {
          type: "object",
          required: ["content"],
          properties: {
            content: { type: "string" },
            path: { type: "string" },
            contentEncoding: { type: "string", enum: ["utf8", "base64"] },
            sha256: { type: "string" }
          }
        }
      }
    },
    async (request, reply) => {
      const change = await runRequestedUploadSession(
        store,
        request,
        writeChunk(store, Number(request.params.index), request.body, readBinaryPart(request))
      );
      if ("code" in change) return reply.code(change.code).send(change.body);
      const { session, error } = change;
      if (error) return reply.code(error.code).send(error.body);
      if (session.status !== "open") {
        return reply.code(409).send({
          message: `Upload session is ${session.status}`,
          session: serializeUploadSession(session)
        });
      }
      if (request.query.compact === "true")
        return {
          id: session.id,
          receivedBytes: session.receivedBytes,
          receivedChunks: session.receivedChunks
        };
      return serializeUploadSession(session);
    }
  );

  app.get<{ Params: { uploadId: string }; Querystring: { includeParts?: string } }>(
    "/api/v1/uploads/:uploadId/session",
    {
      schema: {
        tags: ["uploads"],
        params: {
          type: "object",
          required: ["uploadId"],
          properties: { uploadId: { type: "string" } }
        }
      }
    },
    async (request, reply) => {
      const change = await runRequestedUploadSession(store, request);
      if ("code" in change) return reply.code(change.code).send(change.body);
      const response = serializeUploadSession(change.session);
      if (request.query.includeParts !== "true") return response;
      return {
        ...response,
        parts: [...change.session.files.values()].flatMap((file) =>
          [...file.chunks].map(([index, chunk]) => ({
            path: file.path,
            index,
            bytes: chunk.bytes,
            sha256: chunk.sha256
          }))
        )
      };
    }
  );

  app.post<{ Params: { uploadId: string } }>(
    "/api/v1/uploads/:uploadId/complete",
    {
      schema: {
        tags: ["uploads"],
        params: {
          type: "object",
          required: ["uploadId"],
          properties: { uploadId: { type: "string" } }
        }
      }
    },
    async (request, reply) => {
      const change = await runRequestedUploadSession(store, request, completeUpload(store));
      if ("code" in change) return reply.code(change.code).send(change.body);
      const { session, job, error } = change;
      if (error) {
        return reply.code(error.code).send({
          ...error.body,
          session: serializeUploadSession(session)
        });
      }
      if (!job) {
        return reply.code(409).send({
          message: `Upload session is ${session.status}`,
          session: serializeUploadSession(session)
        });
      }

      return reply.code(202).send({
        session: serializeUploadSession(session),
        job: serializeUploadJob(job),
        accepted: true,
        processing: {
          mode: "queue",
          queue: "ingestion.parse",
          workerBoundary: "chunked-session-import",
          payloadAvailable: true,
          chunksRetainedUntilWorkerCompletion: true
        },
        links: {
          status: `/api/v1/uploads/${job.id}/status`,
          process: `/api/v1/uploads/${job.id}/process`,
          launchIngestion: `/api/v1/launches/${session.launchId}/ingestion/status`
        }
      });
    }
  );
}
