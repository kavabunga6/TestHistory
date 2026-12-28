import type { Project } from "@testhistory/domain";
import type { FastifyRequest } from "fastify";
import type { AppStore, Launch } from "../store.js";
import { authorizeProjectMutation } from "./project-auth.js";
import { authorizeArchiveStatusRead } from "./uploadArchiveAuth.js";
import { runUploadSession } from "./uploadSessionLifecycle.js";
import { refreshCommittedUpload } from "./uploadRefresh.js";
import { findUploadJob, type SessionCommand } from "./uploadSessionStore.js";
import { uploadWriteRoles } from "./uploadTypes.js";

export function authorizeUploadWrite(request: FastifyRequest, project: Project) {
  return authorizeProjectMutation(
    request,
    project,
    "uploads:write",
    uploadWriteRoles,
    "Actor role is not allowed to upload launch results"
  );
}

export function resolveUploadAccess(
  store: AppStore,
  request: FastifyRequest,
  launchId: string,
  mode: "read" | "write"
) {
  const launch = store.launches.get(launchId) as Launch | undefined;
  if (!launch) return { code: 404, body: { message: "Launch not found" } };
  const project = store.projects.get(launch.projectId);
  if (!project) return { code: 404, body: { message: "Project not found" } };
  const denial =
    mode === "read"
      ? authorizeArchiveStatusRead(store, request, project.id)
      : authorizeUploadWrite(request, project);
  return denial ? { code: 403, body: denial } : { launch };
}

export async function runRequestedUploadSession(
  store: AppStore,
  request: FastifyRequest<{ Params: { uploadId: string } }>,
  command?: SessionCommand,
  missingMessage = "Upload session not found"
) {
  if (store.driver === "postgres") {
    const id = request.params.uploadId;
    const session =
      store.uploadSessions.get(id) ?? (await store.repositories.uploadSessions.findById(id));
    if (!session || !(await refreshCommittedUpload(store, session.launchId, false)))
      return { code: 404, body: { message: missingMessage } };
  }
  // Check the locked row, including a reservation retry. A missing or stale
  // session cache must never decide which project grants access.
  let denial: { code: number; body: Record<string, unknown> } | undefined;
  const change = await runUploadSession(store, request.params.uploadId, command, ({ launchId }) => {
    const access = resolveUploadAccess(store, request, launchId, command ? "write" : "read");
    if (access.launch) return true;
    denial = access;
    return false;
  });
  if (!denial && store.driver === "postgres" && change?.session.completedJobId) {
    await findUploadJob(store, change.session.completedJobId);
  }
  return denial ?? change ?? { code: 404, body: { message: missingMessage } };
}
