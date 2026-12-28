import { retentionLimits } from "@testhistory/contracts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { adminCheck, sessionUser } from "../operations/access.js";
import type { AppStore } from "../store.js";
import { createBackupService } from "../operations/backupService.js";
import { previewBackupCron } from "../operations/backupSchedule.js";
import { registerServerMetrics } from "../operations/metrics.js";
import {
  attachmentTypes,
  dataForRetention,
  planRetention,
  refreshRetentionPolicies,
  type RetentionConfirmation,
  type RetentionFilter
} from "../operations/retentionPlan.js";
import { retentionService } from "../operations/retentionApply.js";
import { registerBackupHistory } from "./backupHistory.js";

function admin(request: FastifyRequest, store: AppStore) {
  const user = sessionUser(request, store);
  return user?.role === "admin" ? user.id : undefined;
}
const filters = {
  projectId: { type: "string", minLength: 1, maxLength: 128 },
  kind: { type: "string", enum: attachmentTypes },
  minimumDays: { type: "integer", minimum: 0, maximum: retentionLimits.maxDays }
};

export function registerOperations(app: FastifyInstance, store: AppStore) {
  const metrics = registerServerMetrics(app, store);
  const backup = createBackupService(store);
  const secret = randomBytes(32);
  const retention = retentionService(store, backup, secret);
  app.addHook("onReady", async () => backup.initialize());
  app.addHook("onClose", async () => {
    await backup.close();
    await retention.settled();
  });

  const schema = { tags: ["system"] };
  app.register(async (section) => {
    section.addHook("preHandler", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      if (!admin(request, store))
        return reply.code(403).send({ error: "admin_required", redacted: true });
    });
    registerBackupHistory(section, store, backup);
    section.get("/api/v1/operations/metrics", { schema }, async () => ({
      ...(await metrics()),
      backup: backup.status()
    }));

    section.post("/api/v1/operations/backups", { schema }, async (_request, reply) => {
      if (!backup.start())
        return reply.code(409).send({
          error: backup.status().configured ? "operation_busy" : "backup_unavailable",
          redacted: true
        });
      return reply.code(202).send(backup.status());
    });

    section.post(
      "/api/v1/operations/backups/cron/preview",
      { schema, bodyLimit: 4096 },
      async (request) => previewBackupCron(request.body)
    );

    section.put("/api/v1/operations/backups/schedule", { schema }, async (request, reply) => {
      const result = await backup.updateSchedule(request.body, adminCheck(request, store));
      if (result === "saved") return backup.status();
      const code =
        result === "invalid_schedule"
          ? 400
          : result === "permission_denied"
            ? 403
            : result === "write_failed"
              ? 503
              : 409;
      return reply.code(code).send({ error: result, redacted: true });
    });

    section.post("/api/v1/operations/backups/verify", { schema }, async (request, reply) => {
      if (
        request.body !== undefined &&
        (!request.body ||
          typeof request.body !== "object" ||
          Array.isArray(request.body) ||
          Object.keys(request.body).length)
      )
        return reply.code(400).send({ error: "invalid_request", redacted: true });
      if (backup.startDrill()) return reply.code(202).send(backup.status());
      const { configured, last } = backup.status();
      const error = !configured
        ? "backup_unavailable"
        : !last
          ? "backup_missing"
          : "operation_busy";
      return reply.code(409).send({ error, redacted: true });
    });

    section.post<{ Body: RetentionFilter }>(
      "/api/v1/operations/retention/preview",
      {
        schema: {
          ...schema,
          body: { type: "object", additionalProperties: false, properties: filters }
        }
      },
      async (request, reply) => {
        await refreshRetentionPolicies(store, request.body.projectId);
        if (request.body.projectId && !store.projects.has(request.body.projectId))
          return reply.code(404).send({ error: "project_not_found" });
        return planRetention(
          dataForRetention(store),
          request.body,
          new Date().toISOString(),
          admin(request, store)!,
          secret
        ).preview;
      }
    );

    section.get("/api/v1/operations/retention/status", { schema }, async () => retention.status());
    section.post<{ Body: RetentionConfirmation; Querystring: { background?: boolean } }>(
      "/api/v1/operations/retention/apply",
      {
        schema: {
          ...schema,
          querystring: {
            type: "object",
            additionalProperties: false,
            properties: { background: { type: "boolean" } }
          },
          body: {
            type: "object",
            additionalProperties: false,
            required: ["asOf", "confirmation", "confirmed"],
            properties: {
              ...filters,
              asOf: { type: "string", maxLength: 40 },
              confirmation: { type: "string", pattern: "^[a-f0-9]{64}$" },
              confirmed: { const: true }
            }
          }
        }
      },
      async (request, reply) => {
        const actor = admin(request, store)!;
        await refreshRetentionPolicies(store, request.body.projectId);
        const run = retention.start(request.body, actor, adminCheck(request, store));
        if (run.ok && request.query.background) return reply.code(202).send(run.accepted);
        const result = run.ok ? await run.ready : run;
        if (!result.ok)
          return reply
            .code(
              result.error === "write_failed"
                ? 503
                : result.error === "permission_denied"
                  ? 403
                  : 409
            )
            .send(result);
        return result;
      }
    );
  });
}
