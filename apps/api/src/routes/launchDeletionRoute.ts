import type { FastifyInstance } from "fastify";

import type { AppStore } from "../store.js";
import { authorizeProjectMutation } from "./project-auth.js";
import { deleteLaunch } from "./launchDeletion.js";
import { cleanupLaunchArtifacts } from "./launchDeletionCleanup.js";

export function registerLaunchDeletionRoute(app: FastifyInstance, store: AppStore) {
  app.delete<{ Params: { launchId: string } }>(
    "/api/v1/launches/:launchId",
    {
      schema: {
        tags: ["launches"],
        params: {
          type: "object",
          additionalProperties: false,
          required: ["launchId"],
          properties: { launchId: { type: "string", minLength: 1 } }
        },
        response: {
          200: { type: "object", additionalProperties: true },
          403: { type: "object", additionalProperties: true },
          404: { type: "object", additionalProperties: true },
          409: { type: "object", additionalProperties: true }
        }
      }
    },
    async (request, reply) => {
      const launch = store.launches.get(request.params.launchId);
      if (launch === undefined) {
        return reply.code(404).send({ message: "Launch not found", redacted: true });
      }
      const project = store.projects.get(launch.projectId);
      if (project === undefined) {
        return reply.code(404).send({ message: "Project not found", redacted: true });
      }
      const authDenial = authorizeProjectMutation(
        request,
        project,
        "launches:write",
        ["owner", "maintainer"],
        "Actor role is not allowed to delete launches"
      );
      if (authDenial !== undefined) {
        return reply.code(403).send(authDenial);
      }
      const removed = await deleteLaunch(store, launch).catch(() => {
        throw new Error("Could not delete launch");
      });
      if ("statusCode" in removed) {
        return reply.code(removed.statusCode).send({ message: removed.message, redacted: true });
      }
      if (!(await cleanupLaunchArtifacts(store, launch.id))) {
        app.log.warn("Launch artifact cleanup pending, will retry");
      }
      return reply.send({
        kind: "launch-deletion",
        launchId: launch.id,
        projectId: launch.projectId,
        removed
      });
    }
  );
}
