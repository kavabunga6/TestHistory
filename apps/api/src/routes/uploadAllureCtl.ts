import { randomUUID } from "node:crypto";
import { defaultArtifactPolicy } from "@testhistory/artifacts";
import type { Launch as DomainLaunch, Project } from "@testhistory/domain";
import type { FastifyReply, FastifyRequest } from "fastify";
import { summarizeStoredLaunch, type AppStore, type Launch, type UploadSession } from "../store.js";
import { enqueueLaunchNotifications } from "../integrationDeliveryService.js";
import { projectStoreId } from "../projectAccess.js";
import { toUploadSession } from "../storeMappers.js";
import { hasExpired, runUploadSession } from "./uploadSessionLifecycle.js";

import { importFiles, ensureLaunchAcceptsUploads } from "./uploadCore.js";
import { serializeUploadJob } from "./uploadSerialization.js";
import { closeLaunch } from "./launchClose.js";
import {
  authorizeProjectMutation,
  parseBearerToken,
  projectTokenId,
  requiresProjectAuth
} from "./project-auth.js";
import { authorizeArchiveStatusRead } from "./uploadArchiveAuth.js";
import { authorizeUploadWrite } from "./uploadSessionAccess.js";
import { isAllureCtlSession } from "./uploadSessionStore.js";
import {
  uploadWriteRoles,
  type AllureCtlLaunchRequest,
  type AllureCtlQuery,
  type AllureCtlSessionRequest,
  type AllureCtlUploadRequest,
  type ChunkEncoding,
  type UploadFile
} from "./uploadTypes.js";

export function resolveAllureCtlProjectId(
  bodyProjectId: string | number | undefined,
  queryProjectId: string | undefined
): string | undefined {
  const candidate = bodyProjectId ?? queryProjectId;
  if (typeof candidate !== "string" && typeof candidate !== "number") {
    return undefined;
  }

  const value = String(candidate).trim();
  return value.length > 0 ? value : undefined;
}

export function ensureAllureCtlProject(store: AppStore, projectId: string) {
  const id = projectStoreId(store, projectId);
  if (!store.projects.has(id)) store.projects.set(id, allureCtlProject(id));
}

export function allureCtlProject(projectId: string): Project {
  return {
    id: projectId,
    key: `ALLURE-${projectId}`,
    name: `Allure project ${projectId}`,
    createdAt: new Date().toISOString()
  };
}

export function createAllureCtlLaunch(
  store: AppStore,
  projectId: string,
  input: AllureCtlLaunchRequest
): Launch {
  const launch = allureCtlLaunch(store, projectId, input);
  store.launches.set(launch.id, launch as DomainLaunch);
  return launch;
}

export function allureCtlLaunch(
  store: AppStore,
  projectId: string,
  input: AllureCtlLaunchRequest
): Launch {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    projectId: projectStoreId(store, projectId),
    name: normalizeAllureCtlLaunchName(input.launchName ?? input.name),
    status: "open",
    ...(input.branch !== undefined ? { branch: input.branch } : {}),
    ...(input.commitSha !== undefined ? { commitSha: input.commitSha } : {}),
    ...(input.buildNumber !== undefined ? { buildNumber: input.buildNumber } : {}),
    createdAt: now,
    results: []
  };
}

export function resolveOrCreateAllureCtlLaunch(
  store: AppStore,
  body: AllureCtlSessionRequest | AllureCtlUploadRequest,
  query: AllureCtlQuery
): Launch | undefined {
  const launchId = body.launchId ?? query.launchId;
  if (launchId !== undefined) {
    return store.launches.get(launchId) as Launch | undefined;
  }

  const projectId = resolveAllureCtlProjectId(body.projectId, query.projectId);
  if (projectId === undefined) {
    return undefined;
  }

  const launchName = body.launchName ?? query.launchName ?? query.name;
  const input = {
    projectId,
    ...(launchName !== undefined ? { launchName } : {})
  };
  return allureCtlLaunch(store, projectId, input);
}

function normalizeAllureCtlLaunchName(value: string | undefined): string {
  const normalized = typeof value === "string" ? value.trim() : undefined;
  return normalized && normalized.length > 0 ? normalized : `allurectl ${new Date().toISOString()}`;
}

export function createAllureCtlSession(launch: Launch): UploadSession {
  const now = new Date().toISOString();
  const policy = defaultArtifactPolicy();
  const session: UploadSession = {
    id: randomUUID(),
    launchId: launch.id,
    path: "__allurectl__",
    status: "open",
    totalChunks: 0,
    receivedChunks: 0,
    receivedBytes: 0,
    files: new Map(),
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(Date.parse(now) + policy.uploadSessionTtlMinutes * 60 * 1000).toISOString()
  };
  return session;
}

type AllureCtlOperation = "launch" | "read" | "upload" | "upload-and-close";

function checkAllureCtlPermissions(
  store: AppStore,
  request: FastifyRequest,
  project: Project,
  operation: AllureCtlOperation,
  creating: boolean
) {
  if (operation === "read") {
    return authorizeArchiveStatusRead(store, request, project.id);
  }
  if (operation !== "launch") {
    const denial = authorizeUploadWrite(request, project);
    if (denial) return denial;
  }
  if (creating || operation === "launch" || operation === "upload-and-close") {
    return authorizeProjectMutation(
      request,
      project,
      "launches:write",
      uploadWriteRoles,
      "Actor role is not allowed to mutate launches"
    );
  }
}

export function resolveAllureCtlAccess(
  store: AppStore,
  request: FastifyRequest,
  launch: Launch,
  operation: AllureCtlOperation,
  routeProjectId?: string
) {
  const existing = store.projects.get(launch.projectId);
  const creating = !store.launches.has(launch.id);
  const required = requiresProjectAuth();
  if (!existing && (required || !creating || store.unconfirmedProjectIds.has(launch.projectId))) {
    return { code: 404, body: { message: "Project not found" } };
  }
  const project = existing ?? allureCtlProject(launch.projectId);
  // Local AllureCtl installations can send a placeholder bearer even for
  // automatically created projects. It is never a grant in protected mode.
  const placeholder =
    !required &&
    !project.accessSettings &&
    project.key === `ALLURE-${project.id}` &&
    parseBearerToken(request.headers.authorization) !== undefined;

  // The shared scope checker records token use on success. Stage that update
  // until all grants and IDs agree, including for a batch that closes a launch.
  const tokenId = projectTokenId(request, project);
  const token = tokenId && project.accessSettings?.apiTokens.find((item) => item.id === tokenId);
  const checked = token && { ...token };
  if (!placeholder) {
    const subject =
      checked && project.accessSettings
        ? { ...project, accessSettings: { ...project.accessSettings, apiTokens: [checked] } }
        : project;
    const view =
      checked && operation === "read"
        ? { ...store, projects: new Map([[subject.id, subject]]) }
        : store;
    const denial = checkAllureCtlPermissions(view, request, subject, operation, creating);
    if (denial) return { code: 403, body: denial };
  }
  // Supplied IDs constrain an authorized target. They never select a
  // different project for an existing launch or session.
  const body = request.body as AllureCtlUploadRequest | undefined;
  const query = request.query as AllureCtlQuery;
  const conflicts = (value: unknown, id: string, isProject = false) => {
    if (value === undefined) return false;
    if (typeof value !== "string" && typeof value !== "number") return true;
    const key = String(value).trim();
    return (isProject ? projectStoreId(store, key) : key) !== id;
  };
  if (
    [routeProjectId, body?.projectId, query.projectId].some((id) =>
      conflicts(id, project.id, true)
    ) ||
    [body?.launchId, query.launchId].some((id) => conflicts(id, launch.id))
  ) {
    return { code: 400, body: allureCtlError("allurectl.target.conflict") };
  }
  if (token && checked) Object.assign(token, checked);
  return { project };
}

export async function resolveAllureCtlSession(
  store: AppStore,
  request: FastifyRequest<{ Params: { sessionId: string } }>,
  operation: Exclude<AllureCtlOperation, "launch">
): Promise<{ session: UploadSession; launch: Launch } | { code: number; body: unknown }> {
  const { sessionId } = request.params;
  const missing = { code: 404, body: { message: "Upload session not found" } };
  let session: UploadSession | undefined;
  if (store.driver === "postgres") {
    const saved = await store.repositories.uploadSessions.findById(sessionId);
    session = saved && toUploadSession(saved);
  } else {
    session = store.uploadSessions.get(sessionId);
  }
  if (!session || !isAllureCtlSession(session)) return missing;
  const launch = store.launches.get(session.launchId) as Launch | undefined;
  if (!launch) return { code: 404, body: { message: "Launch not found" } };
  const access = resolveAllureCtlAccess(store, request, launch, operation);
  if (!access.project) return access;
  // An unauthorized read cannot trigger cleanup. Confirm that the locked row
  // still belongs to the authorized launch and is a compatibility session.
  if (hasExpired(session) || (session.cleanup && !session.cleanup.chunksClearedAt)) {
    const change = await runUploadSession(
      store,
      session.id,
      undefined,
      (current) => current.launchId === launch.id && isAllureCtlSession(current)
    );
    if (!change) return missing;
    session = change.session;
  }
  return { session, launch };
}

export function normalizeAllureCtlFiles(
  body: AllureCtlUploadRequest,
  query: AllureCtlQuery
): UploadFile[] {
  const fallbackPath = body.path ?? body.name ?? body.fileName ?? query.path ?? query.fileName;
  const rawFiles: Array<{
    path?: string;
    name?: string;
    fileName?: string;
    content?: string;
    contentEncoding?: ChunkEncoding;
  }> = body.files ?? [
    {
      ...(fallbackPath !== undefined ? { path: fallbackPath } : {}),
      ...(body.content !== undefined ? { content: body.content } : {}),
      ...(body.contentEncoding !== undefined ? { contentEncoding: body.contentEncoding } : {})
    }
  ];

  return rawFiles.flatMap((file) => {
    const path = file.path ?? file.name ?? file.fileName;
    if (path === undefined || file.content === undefined) {
      return [];
    }

    const content =
      file.contentEncoding === "base64" ? Buffer.from(file.content, "base64") : file.content;
    return [{ path, content }];
  });
}

export function updateAllureCtlSessionFromFiles(session: UploadSession, files: UploadFile[]) {
  for (const file of files) {
    const bytes = Buffer.isBuffer(file.content)
      ? file.content.byteLength
      : Buffer.byteLength(file.content, "utf8");
    session.files.set(file.path, {
      path: file.path,
      totalChunks: 1,
      receivedChunks: 1,
      totalBytes: bytes,
      receivedBytes: bytes,
      chunks: new Map()
    });
  }
  session.totalChunks = session.files.size;
  session.receivedChunks = session.files.size;
  session.totalBytes = Array.from(session.files.values()).reduce(
    (total, file) => total + (file.totalBytes ?? 0),
    0
  );
  session.receivedBytes = Array.from(session.files.values()).reduce(
    (total, file) => total + file.receivedBytes,
    0
  );
  session.updatedAt = new Date().toISOString();
}

export async function handleAllureCtlBatchUpload(
  store: AppStore,
  request: FastifyRequest<{ Body: AllureCtlUploadRequest; Querystring: AllureCtlQuery }>,
  reply: FastifyReply,
  routeProjectId?: string
) {
  const {
    body,
    query,
    headers: { host }
  } = request;
  const launch = resolveOrCreateAllureCtlLaunch(
    store,
    routeProjectId === undefined ? body : { ...body, projectId: routeProjectId },
    query
  );
  if (launch === undefined) {
    return reply.code(400).send(allureCtlError("allurectl.launch.required"));
  }

  const closing = body.closeLaunch === true || query.closeLaunch === "true";
  const access = resolveAllureCtlAccess(
    store,
    request,
    launch,
    closing ? "upload-and-close" : "upload",
    routeProjectId
  );
  if (!access.project) return reply.code(access.code).send(access.body);
  const uploadStateError = ensureLaunchAcceptsUploads(launch);
  if (uploadStateError !== undefined) {
    return reply.code(409).send(uploadStateError);
  }

  const files = normalizeAllureCtlFiles(body, query);
  if (files.length === 0) {
    return reply.code(400).send(allureCtlError("allurectl.files.required"));
  }

  const context = store.launches.has(launch.id)
    ? undefined
    : { newLaunch: { launch, project: access.project } };
  const result = await importFiles(store, launch.id, files, undefined, context);
  if (closing) {
    const closeResult = await closeLaunch(store, launch);
    if (!closeResult.closed) {
      return reply.code(409).send({
        message: closeResult.message,
        ...allureCtlLaunchResponse(launch, host),
        closePipeline: launch.closePipeline
      });
    }
    if (closeResult.changed) {
      await enqueueLaunchNotifications(store, launch, {
        type: "service",
        serviceId: "allurectl"
      });
    }
  }

  return reply.code(result.job.errors.length > 0 ? 207 : 200).send({
    kind: "allurectl-upload",
    accepted: true,
    launch: allureCtlLaunchResponse(launch, host),
    upload: serializeUploadJob(result.job),
    imported: result.imported,
    results: result.results,
    compatibilityFiles: result.compatibilityFiles,
    artifacts: result.artifacts
  });
}

export function allureCtlLaunchResponse(launch: Launch, host: string | undefined) {
  return {
    id: launch.id,
    launchId: launch.id,
    projectId: launch.projectId,
    name: launch.name,
    status: launch.status,
    url: allureCtlLaunchUrl(launch, host),
    links: {
      self: `/api/v1/launches/${encodeURIComponent(launch.id)}`,
      close: `/api/rs/launch/${encodeURIComponent(launch.id)}/close`,
      upload: `/api/allurectl/upload?launchId=${encodeURIComponent(launch.id)}`
    },
    counters: summarizeStoredLaunch(launch).counters
  };
}

export function allureCtlSessionResponse(
  session: UploadSession,
  launch: Launch,
  host: string | undefined
) {
  return {
    id: session.id,
    sessionId: session.id,
    uploadId: session.id,
    launchId: launch.id,
    projectId: launch.projectId,
    status: session.status,
    url: allureCtlLaunchUrl(launch, host),
    files: Array.from(session.files.values()).map((file) => ({
      path: file.path,
      totalBytes: file.totalBytes ?? file.receivedBytes,
      receivedBytes: file.receivedBytes
    })),
    links: {
      self: `/api/rs/session/${encodeURIComponent(session.id)}`,
      file: `/api/rs/session/${encodeURIComponent(session.id)}/file`,
      close: `/api/rs/session/${encodeURIComponent(session.id)}/close`,
      launch: `/api/v1/launches/${encodeURIComponent(launch.id)}`
    }
  };
}

function allureCtlLaunchUrl(launch: Launch, host: string | undefined): string {
  const base = host === undefined ? "" : `http://${host}`;
  return `${base}/#launch/${encodeURIComponent(launch.id)}`;
}

export function allureCtlError(code: string) {
  return {
    code,
    message: code,
    compatibleWith: "allurectl",
    redacted: true
  };
}
