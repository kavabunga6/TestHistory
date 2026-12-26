import type { ProjectRole } from "@testhistory/contracts";
import {
  createSecurityAuditEvent,
  type Milestone,
  type Project,
  type TestHistoryRepositories,
  type TestRun,
  type TestRunCase
} from "@testhistory/domain";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppStore } from "../store.js";
import { withRunLock } from "../testManagement/runLock.js";
import { linkedRuns } from "../testrail/linkedDetails.js";
import {
  actorIdHeader,
  authorizeProjectMutation,
  authorizeProjectVisibilityRead
} from "./project-auth.js";

const planWriteRoles: readonly ProjectRole[] = ["owner", "maintainer", "editor"];

export function planningWriteDenial(
  request: FastifyRequest,
  project: Project,
  message = "Actor role is not allowed to manage test plans, test runs or milestones"
) {
  return authorizeProjectMutation(request, project, "test-cases:write", planWriteRoles, message);
}

export function planningProject(
  store: AppStore,
  request: FastifyRequest<{ Params: { projectId: string } }>,
  reply: FastifyReply,
  write = false
) {
  const project = store.projects.get(request.params.projectId);
  if (!project) {
    reply.code(404).send({ message: "Project not found" });
    return;
  }
  const denied = write
    ? planningWriteDenial(request, project)
    : authorizeProjectVisibilityRead(request, project, "test-cases:read");
  if (denied) {
    reply.code(403).send(denied);
    return;
  }
  return project;
}

type PlanningChange =
  | { resource: TestRun | Milestone; changedCase?: TestRunCase }
  | { code: 400 | 404 | 409; message: string };

export function createPlanningWriter(store: AppStore) {
  return async function write(
    request: FastifyRequest,
    reply: FastifyReply,
    change: (repositories: TestHistoryRepositories) => Promise<PlanningChange>
  ) {
    const creating = request.method === "POST";
    const apply = () =>
      store.transaction(async (repositories) => {
        const result = await change(repositories);
        if ("code" in result) return result;
        const { resource, changedCase } = result;
        const isRun = "cases" in resource;
        if (isRun) {
          if (creating) await repositories.testRuns.create(resource);
          else await repositories.testRuns.update(resource, changedCase);
        } else {
          await repositories.milestones.save(resource);
        }
        const kind = isRun ? "test-run" : "milestone";
        const event = createSecurityAuditEvent({
          projectId: resource.projectId,
          type: `${kind}.${creating ? "created" : "updated"}`,
          outcome: "allowed",
          occurredAt: new Date().toISOString(),
          actor: { type: "actor", actorId: actorIdHeader(request) ?? "system" },
          resource: { type: kind, id: resource.id, name: resource.name },
          metadata: {
            status: resource.status,
            ...(isRun
              ? { caseCount: resource.cases.length, milestoneId: resource.milestoneId ?? null }
              : {}),
            ...(changedCase ? { caseId: changedCase.id, result: changedCase.result } : {})
          },
          request: {
            method: request.method,
            requestId: request.id,
            ...(request.routeOptions.url !== undefined ? { route: request.routeOptions.url } : {})
          }
        });
        await repositories.securityAudit.append({
          ...event,
          createdAt: event.occurredAt,
          updatedAt: event.occurredAt,
          version: 1
        });
        return { resource };
      });
    const result = await withRunLock(store, apply);
    if ("code" in result) return reply.code(result.code).send({ message: result.message });
    const resource = result.resource;
    return reply
      .code(creating ? 201 : 200)
      .send(
        "cases" in resource && resource.context?.testRail
          ? (await linkedRuns(store.repositories.testInventory, resource.projectId, [resource]))[0]
          : resource
      );
  };
}
