import type { FastifyInstance } from "fastify";
import { type AppStore, type Launch } from "../store.js";
import { enqueueLaunchNotifications } from "../integrationDeliveryService.js";
import { openUpload } from "./uploadOpen.js";
import { closeLaunch } from "./launchClose.js";

import { importFiles, ensureLaunchAcceptsUploads } from "./uploadCore.js";
import { serializeUploadJob } from "./uploadSerialization.js";
import { isAllureCtlSession } from "./uploadSessionStore.js";
import {
  allureCtlError,
  allureCtlLaunchResponse,
  allureCtlSessionResponse,
  allureCtlLaunch,
  createAllureCtlSession,
  handleAllureCtlBatchUpload,
  normalizeAllureCtlFiles,
  resolveAllureCtlAccess,
  resolveAllureCtlProjectId,
  resolveAllureCtlSession,
  resolveOrCreateAllureCtlLaunch,
  updateAllureCtlSessionFromFiles
} from "./uploadAllureCtl.js";
import {
  type AllureCtlLaunchRequest,
  type AllureCtlQuery,
  type AllureCtlSessionRequest,
  type AllureCtlUploadRequest
} from "./uploadTypes.js";

export async function registerUploadAllureCtlRoutes(app: FastifyInstance, store: AppStore) {
  app.post<{ Body: AllureCtlLaunchRequest; Querystring: AllureCtlQuery }>(
    "/api/rs/launch",
    {
      schema: {
        tags: ["uploads"],
        body: { type: "object", additionalProperties: true }
      }
    },
    async (request, reply) => {
      const projectId = resolveAllureCtlProjectId(request.body.projectId, request.query.projectId);
      if (projectId === undefined) {
        return reply.code(400).send(allureCtlError("allurectl.project_id.required"));
      }

      const launch = allureCtlLaunch(store, projectId, request.body);
      const access = resolveAllureCtlAccess(store, request, launch, "launch");
      if (!access.project) return reply.code(access.code).send(access.body);
      await openUpload(store, { launch, project: access.project, newLaunch: true });
      return reply.code(201).send(allureCtlLaunchResponse(launch, request.headers.host));
    }
  );

  app.post<{ Params: { launchId: string } }>(
    "/api/rs/launch/:launchId/close",
    { schema: { tags: ["uploads"], params: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      const launch = store.launches.get(request.params.launchId) as Launch | undefined;
      if (launch === undefined) {
        return reply.code(404).send({ message: "Launch not found" });
      }

      const access = resolveAllureCtlAccess(store, request, launch, "launch");
      if (!access.project) return reply.code(access.code).send(access.body);
      const closeResult = await closeLaunch(store, launch);
      if (closeResult.closed === false) {
        return reply.code(409).send({
          message: closeResult.message,
          ...allureCtlLaunchResponse(launch, request.headers.host),
          closePipeline: launch.closePipeline
        });
      }
      if (closeResult.changed)
        await enqueueLaunchNotifications(store, launch, {
          type: "service",
          serviceId: "allurectl"
        });
      return allureCtlLaunchResponse(launch, request.headers.host);
    }
  );

  app.post<{ Body: AllureCtlSessionRequest; Querystring: AllureCtlQuery }>(
    "/api/rs/session",
    { schema: { tags: ["uploads"], body: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      const launch = resolveOrCreateAllureCtlLaunch(store, request.body, request.query);
      if (launch === undefined) {
        return reply.code(400).send(allureCtlError("allurectl.launch.required"));
      }

      const access = resolveAllureCtlAccess(store, request, launch, "upload");
      if (!access.project) return reply.code(access.code).send(access.body);
      const uploadStateError = ensureLaunchAcceptsUploads(launch);
      if (uploadStateError !== undefined) {
        return reply.code(409).send(uploadStateError);
      }

      const session = createAllureCtlSession(launch);
      const opening = store.launches.has(launch.id)
        ? { launch, session }
        : { launch, session, project: access.project, newLaunch: true as const };
      if (!(await openUpload(store, opening))) {
        return reply.code(409).send({ message: "Launch no longer accepts uploads" });
      }
      return reply.code(201).send(allureCtlSessionResponse(session, launch, request.headers.host));
    }
  );

  app.post<{
    Params: { sessionId: string };
    Body: AllureCtlUploadRequest;
    Querystring: AllureCtlQuery;
  }>(
    "/api/rs/session/:sessionId/file",
    { schema: { tags: ["uploads"], body: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      const access = await resolveAllureCtlSession(store, request, "upload");
      if (!("session" in access)) return reply.code(access.code).send(access.body);
      const { session, launch } = access;
      if (session.status !== "open") {
        return reply.code(409).send({ message: `Upload session is ${session.status}` });
      }
      const files = normalizeAllureCtlFiles(request.body, request.query);
      if (files.length === 0) {
        return reply.code(400).send(allureCtlError("allurectl.files.required"));
      }

      const uploadStateError = ensureLaunchAcceptsUploads(launch);
      if (uploadStateError !== undefined) {
        return reply.code(409).send(uploadStateError);
      }

      const result = await importFiles(store, launch.id, files, undefined, {
        session: {
          id: session.id,
          update(current) {
            if (!isAllureCtlSession(current)) throw new Error("Upload session type changed");
            const next = { ...current, files: new Map(current.files) };
            updateAllureCtlSessionFromFiles(next, files);
            return next;
          }
        }
      });
      return reply.code(result.job.errors.length > 0 ? 207 : 200).send({
        kind: "allurectl-file-upload",
        accepted: true,
        session: allureCtlSessionResponse(
          store.uploadSessions.get(session.id)!,
          launch,
          request.headers.host
        ),
        upload: serializeUploadJob(result.job),
        imported: result.imported,
        results: result.results,
        compatibilityFiles: result.compatibilityFiles,
        artifacts: result.artifacts,
        launch: result.launch
      });
    }
  );

  app.post<{ Params: { sessionId: string } }>(
    "/api/rs/session/:sessionId/close",
    { schema: { tags: ["uploads"], params: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      const access = await resolveAllureCtlSession(store, request, "upload-and-close");
      if (!("session" in access)) return reply.code(access.code).send(access.body);
      const { session, launch } = access;
      if (session.status !== "open" && session.status !== "completed") {
        return reply.code(409).send({ message: `Upload session is ${session.status}` });
      }
      const closeResult = await closeLaunch(store, launch, session);
      const current = store.uploadSessions.get(session.id);
      const closed =
        current?.launchId === launch.id && isAllureCtlSession(current) ? current : session;
      if (closeResult.closed === false) {
        return reply.code(409).send({
          message: closeResult.message,
          session: allureCtlSessionResponse(closed, launch, request.headers.host),
          closePipeline: launch.closePipeline
        });
      }
      if (closeResult.changed)
        await enqueueLaunchNotifications(store, launch, {
          type: "service",
          serviceId: "allurectl"
        });
      return allureCtlSessionResponse(closed, launch, request.headers.host);
    }
  );

  app.get<{ Params: { sessionId: string } }>(
    "/api/rs/session/:sessionId",
    { schema: { tags: ["uploads"], params: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      const access = await resolveAllureCtlSession(store, request, "read");
      if (!("session" in access)) return reply.code(access.code).send(access.body);
      const { session, launch } = access;
      return allureCtlSessionResponse(session, launch, request.headers.host);
    }
  );

  app.post<{
    Params: { projectId: string };
    Body: AllureCtlUploadRequest;
    Querystring: AllureCtlQuery;
  }>(
    "/api/rs/import/:projectId",
    { schema: { tags: ["uploads"], body: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      return handleAllureCtlBatchUpload(store, request, reply, request.params.projectId);
    }
  );

  app.post<{
    Body: AllureCtlUploadRequest;
    Querystring: AllureCtlQuery;
  }>(
    "/api/allurectl/upload",
    { schema: { tags: ["uploads"], body: { type: "object", additionalProperties: true } } },
    async (request, reply) => {
      return handleAllureCtlBatchUpload(store, request, reply);
    }
  );
}
