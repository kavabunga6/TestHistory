import type { FastifyInstance } from "fastify";
import { enqueueLaunchNotifications } from "../integrationDeliveryService.js";
import type { AppStore } from "../store.js";
import { archiveLaunch, closeLaunch } from "./launchClose.js";
import { closePipelineResponse, serializeLaunch, toApiLaunch } from "./launchHelpers.js";
import { actorIdHeader, authorizeProjectMutation } from "./project-auth.js";

const launchWriteRoles = ["owner", "maintainer", "editor", "ci"] as const;

export function registerLaunchLifecycleRoutes(app: FastifyInstance, store: AppStore) {
  app.post<{ Params: { launchId: string } }>(
    "/api/v1/launches/:launchId/close",
    { schema: launchMutationSchema },
    async (request, reply) => {
      const launch = toApiLaunch(store.launches.get(request.params.launchId));
      if (!launch) return reply.code(404).send({ message: "Launch not found" });
      const project = store.projects.get(launch.projectId);
      if (project === undefined) return reply.code(404).send({ message: "Project not found" });
      const authDenial = authorizeProjectMutation(
        request,
        project,
        "launches:write",
        launchWriteRoles,
        "Actor role is not allowed to mutate launches"
      );
      if (authDenial !== undefined) return reply.code(403).send(authDenial);

      const result = await closeLaunch(store, launch);
      if (!result.closed) {
        if (launch.status === "archived") {
          return reply.code(409).send({ message: result.message, launch: serializeLaunch(launch) });
        }
        return reply.code(409).send({
          message: result.message,
          ...closePipelineResponse(launch)
        });
      }
      if (result.changed) {
        await enqueueLaunchNotifications(store, launch, {
          type: "actor",
          actorId: actorIdHeader(request) ?? "system"
        });
      }
      return reply.send(closePipelineResponse(launch));
    }
  );

  app.post<{ Params: { launchId: string } }>(
    "/api/v1/launches/:launchId/archive",
    { schema: launchMutationSchema },
    async (request, reply) => {
      const launch = toApiLaunch(store.launches.get(request.params.launchId));
      if (!launch) return reply.code(404).send({ message: "Launch not found" });
      const project = store.projects.get(launch.projectId);
      if (project === undefined) return reply.code(404).send({ message: "Project not found" });
      const authDenial = authorizeProjectMutation(
        request,
        project,
        "launches:write",
        launchWriteRoles,
        "Actor role is not allowed to mutate launches"
      );
      if (authDenial !== undefined) return reply.code(403).send(authDenial);
      if (!(await archiveLaunch(store, launch))) {
        return reply.code(409).send({
          message: `Launch must be closed or failed before archive; current status is ${launch.status}`,
          launch: serializeLaunch(launch)
        });
      }
      return reply.send({ launch: serializeLaunch(launch) });
    }
  );
}

const launchMutationSchema = {
  tags: ["launches"],
  params: {
    type: "object",
    required: ["launchId"],
    properties: { launchId: { type: "string" } }
  }
} as const;
