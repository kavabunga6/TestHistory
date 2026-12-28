import {
  createSecurityAuditEvent,
  type Project,
  type PersistentIntegrationDelivery
} from "@testhistory/domain";
import { appendMemorySecurityEvent } from "../memoryAuditRepositories.js";
import { persistSecurityEvents } from "../routes/projectSettings.js";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore } from "../store.js";
import { canRetryNotice } from "./jobHistory.js";

export function retryDelivery(
  store: AppStore,
  projectId: string,
  id: string,
  revision: number,
  canManage: (project: Project) => string | undefined
) {
  function plan(project: Project | undefined, saved: PersistentIntegrationDelivery | undefined) {
    const actorId = project && canManage(project);
    if (!actorId || !project) return "denied";
    if (!saved || saved.version !== revision || !canRetryNotice(project, saved)) return "conflict";
    const now = new Date().toISOString();
    const next: PersistentIntegrationDelivery = {
      ...saved,
      status: "pending",
      updatedAt: now,
      nextAttemptAt: now,
      maxAttempts: saved.attempts + 1,
      version: revision + 1
    };
    delete next.lastError;
    delete next.responseStatus;
    const event = createSecurityAuditEvent({
      projectId,
      type: "integration-delivery.queued",
      outcome: "allowed",
      occurredAt: now,
      actor: { type: "actor", actorId },
      resource: { type: "integration-delivery", id },
      metadata: { kind: "notification", attempts: saved.attempts }
    });
    return { next, event };
  }
  return serializeWrites(store.projects, [projectId], async () => {
    if (store.driver === "postgres") {
      return store.transaction(async (repo) => {
        const project = await repo.projects.findById(projectId, true);
        const saved = await repo.integrationDeliveries.findById(projectId, id, { forUpdate: true });
        const action = plan(project, saved);
        if (typeof action === "string") return action;
        await repo.integrationDeliveries.save(action.next);
        await persistSecurityEvents(repo, [action.event]);
        return "queued";
      });
    }
    const saved = store.integrationDeliveries.get(id);
    const action = plan(store.projects.get(projectId), saved);
    if (typeof action === "string") return action;
    const length = store.securityAuditEvents.length;
    try {
      appendMemorySecurityEvent(store.securityAuditEvents, action.event);
      store.integrationDeliveries.set(id, action.next);
      store.flushPersistence?.();
    } catch (error) {
      store.integrationDeliveries.set(id, saved!);
      store.securityAuditEvents.length = length;
      throw error;
    }
    return "queued";
  });
}
