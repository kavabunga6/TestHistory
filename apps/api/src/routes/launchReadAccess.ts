import { replayDefectMuteAuditEvents } from "@testhistory/domain";
import type { FastifyRequest } from "fastify";
import type { AppStore } from "../store.js";
import { authorizeProjectVisibilityRead } from "./project-auth.js";
import { toApiLaunch } from "./launchHelpers.js";
import { loadProjectDefectMuteEvents } from "./defectMutations.js";

export function resolveLaunchRead(
  store: AppStore,
  request: FastifyRequest<{ Params: { launchId: string } }>,
  scope: "launches:read" | "quality-gates:evaluate"
) {
  const launch = toApiLaunch(store.launches.get(request.params.launchId));
  if (!launch) {
    return { statusCode: 404, body: { message: "Launch not found" } };
  }
  const project = store.projects.get(launch.projectId);
  if (project === undefined) {
    return { statusCode: 404, body: { message: "Project not found" } };
  }
  const authDenial = authorizeProjectVisibilityRead(request, project, scope);
  if (authDenial !== undefined) {
    return { statusCode: 403, body: authDenial };
  }
  return { launch };
}

export async function activeMutesForProject(store: AppStore, projectId: string) {
  const events = await loadProjectDefectMuteEvents(store, projectId);
  return replayDefectMuteAuditEvents(events, { projectId }).activeRecords;
}
