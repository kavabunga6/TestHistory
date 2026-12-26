import type { FastifyInstance } from "fastify";
import { type AppStore } from "../store.js";

import { serializeUploadSession } from "./uploadSerialization.js";
import { retireSession } from "./uploadSessionLifecycle.js";
import { requiresProjectAuth } from "./project-auth.js";
import { isAuthenticatedWorker } from "./worker-auth-guard.js";
import { resolveUploadAccess, runRequestedUploadSession } from "./uploadSessionAccess.js";
import { findUploadJob, isAllureCtlSession } from "./uploadSessionStore.js";
import { processUploadJob } from "./uploadCore.js";
import { type UploadJobProcessRequest } from "./uploadTypes.js";

export async function registerUploadJobProcessRoutes(app: FastifyInstance, store: AppStore) {
  app.post<{ Params: { uploadId: string }; Body?: UploadJobProcessRequest }>(
    "/api/v1/uploads/:uploadId/process",
    {
      preValidation: (request, _reply, done) => {
        (request as { body: UploadJobProcessRequest }).body ??= {};
        done();
      },
      schema: {
        tags: ["uploads"],
        params: {
          type: "object",
          required: ["uploadId"],
          properties: { uploadId: { type: "string" } }
        },
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            claimToken: { type: "string" }
          }
        },
        response: {
          200: {
            type: "object",
            additionalProperties: true
          },
          404: {
            type: "object",
            additionalProperties: true
          },
          409: {
            type: "object",
            additionalProperties: true
          }
        }
      }
    },
    async (request, reply) => {
      const job = await findUploadJob(store, request.params.uploadId);
      if (job === undefined) {
        return reply.code(404).send({ message: "Upload job not found" });
      }

      // The service credential is independent of project tokens. In development
      // without a worker credential, honour mandatory project authentication.
      if (requiresProjectAuth() && !isAuthenticatedWorker(request)) {
        const access = resolveUploadAccess(store, request, job.launchId, "write");
        if (!access.launch) return reply.code(access.code).send(access.body);
      }
      const result = await processUploadJob(store, job, request.body?.claimToken);
      if (!result.ok) {
        return reply.code(result.statusCode).send(result.body);
      }

      return result.body;
    }
  );

  app.post<{ Params: { uploadId: string } }>(
    "/api/v1/uploads/:uploadId/abort",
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
      const change = await runRequestedUploadSession(store, request, async (session) => {
        if (isAllureCtlSession(session)) {
          return {
            session,
            error: { code: 409, body: { message: "Expected a chunked upload session" } }
          };
        }
        return { session: retireSession(session, "aborted") };
      });
      if ("code" in change) return reply.code(change.code).send(change.body);
      const { session, error } = change;
      if (error) return reply.code(error.code).send(error.body);
      if (session.status !== "aborted") {
        return reply.code(409).send({ message: `Upload session is ${session.status}` });
      }
      return serializeUploadSession(session);
    }
  );
}
