import { createHash } from "node:crypto";
import {
  createSecurityAuditEvent,
  evaluateQualityGate,
  type IntegrationDelivery,
  type Launch as DomainLaunch,
  type Project,
  type OutboundIntegrationEvent,
  type PersistentIntegrationDelivery,
  type SecurityAuditActor,
  type TestHistoryRepositories
} from "@testhistory/domain";
import { appendMemorySecurityEvent } from "./memoryAuditRepositories.js";
import { stabilityNotifications } from "./operations/stabilityReport.js";
import { getProjectAccessSettings, persistSecurityEvents } from "./routes/projectSettings.js";
import type { AppStore, Launch, TestCaseRecord } from "./store.js";

export type NotificationRequest = {
  projectId: string;
  event: OutboundIntegrationEvent;
  sourceId: string;
  integrationId?: string;
  payload: Record<string, unknown>;
};

export function planNotifications(project: Project | undefined, input: NotificationRequest) {
  if (project === undefined) return [];
  const integrations =
    getProjectAccessSettings(project, project.createdAt).notificationIntegrations ?? [];
  const deliveries: PersistentIntegrationDelivery[] = [];
  for (const integration of integrations) {
    if (!integration.enabled || !integration.events.includes(input.event)) continue;
    if (input.integrationId !== undefined && input.integrationId !== integration.id) continue;
    if (
      input.event === "test-stability.regression" &&
      (!input.integrationId || !integration.stabilityOwner)
    )
      continue;
    const delivery = newDelivery({
      id: deterministicDeliveryId(integration.id, input.event, input.sourceId),
      projectId: input.projectId,
      integrationId: integration.id,
      kind: "notification",
      event: input.event,
      payload: input.payload
    });

    deliveries.push(delivery);
  }
  return deliveries;
}

export function planLaunchNotifications(
  store: AppStore,
  launch: Launch,
  cases: Map<string, TestCaseRecord>,
  project: Project | undefined
) {
  if (
    !project ||
    !project.accessSettings?.notificationIntegrations?.some((integration) => integration.enabled)
  )
    return [];
  if (launch.status !== "closed" && launch.status !== "failed") return [];
  const event = launch.status === "failed" ? "launch.failed" : "launch.closed";
  const deliveries = planNotifications(project, {
    projectId: launch.projectId,
    event,
    sourceId: launch.id,
    payload: {
      event,
      projectId: launch.projectId,
      launch: {
        id: launch.id,
        name: launch.name,
        status: launch.status,
        resultCount: launch.results.length
      }
    }
  });
  if (launch.status === "closed") {
    for (const alert of stabilityNotifications(store, project, launch, cases)) {
      deliveries.push(
        ...planNotifications(project, {
          projectId: launch.projectId,
          event: "test-stability.regression",
          sourceId: launch.id,
          integrationId: alert.integrationId,

          payload: {
            event: "test-stability.regression",
            projectId: launch.projectId,
            launch: { id: launch.id },
            stability: alert.summary
          }
        })
      );
    }
    const gate = evaluateQualityGate(launch as DomainLaunch);
    if (gate.status === "failed") {
      deliveries.push(
        ...planNotifications(project, {
          projectId: launch.projectId,
          event: "quality-gate.failed",
          sourceId: launch.id,
          payload: {
            event: "quality-gate.failed",
            projectId: launch.projectId,
            launch: { id: launch.id, name: launch.name },
            qualityGate: { status: gate.status, score: gate.score, metrics: gate.metrics }
          }
        })
      );
    }
  }
  return deliveries;
}

export async function saveNotificationQueue(
  repositories: TestHistoryRepositories,
  items: PersistentIntegrationDelivery[],
  actor: SecurityAuditActor
) {
  const repo = repositories.integrationDeliveries;
  const deliveries: PersistentIntegrationDelivery[] = [];
  for (const delivery of items) {
    if (repo.insertOnce) {
      if (!(await repo.insertOnce(delivery))) continue;
    } else {
      if (await repo.findById(delivery.projectId, delivery.id)) continue;
      await repo.save(delivery);
    }
    deliveries.push(delivery);
  }
  if (deliveries.length)
    await persistSecurityEvents(
      repositories,
      deliveryAudit(deliveries, "integration-delivery.queued", "allowed", actor)
    );
  return deliveries;
}

// The close publisher can roll back all three maps and the audit log together
// if writing the file snapshot fails. No asynchronous work inside publication.
export function stageLocalNotifications(
  store: AppStore,
  items: PersistentIntegrationDelivery[],
  actor: SecurityAuditActor
) {
  const count = store.securityAuditEvents.length;
  const created: PersistentIntegrationDelivery[] = [];
  const undo = () => {
    for (const item of created) store.integrationDeliveries.delete(item.id);
    store.securityAuditEvents.length = count;
  };
  try {
    for (const item of items) {
      if (store.integrationDeliveries.has(item.id)) continue;
      store.integrationDeliveries.set(item.id, item);
      created.push(item);
    }
    for (const event of deliveryAudit(created, "integration-delivery.queued", "allowed", actor))
      appendMemorySecurityEvent(store.securityAuditEvents, event);
    return undo;
  } catch (error) {
    undo();
    throw error;
  }
}

export function newDelivery(
  input: Pick<
    IntegrationDelivery,
    "id" | "projectId" | "integrationId" | "kind" | "event" | "payload"
  >
): PersistentIntegrationDelivery {
  const now = new Date().toISOString();
  return {
    ...input,
    status: "pending",
    attempts: 0,
    maxAttempts: 5,
    nextAttemptAt: now,
    createdAt: now,
    updatedAt: now,
    version: 1
  };
}

export function deliveryAudit(
  deliveries: PersistentIntegrationDelivery[],
  type:
    | "integration-delivery.queued"
    | "integration-delivery.delivered"
    | "integration-delivery.failed",
  outcome: "allowed" | "failed",
  actor: SecurityAuditActor
) {
  const occurredAt = new Date().toISOString();
  return deliveries.map((delivery) =>
    createSecurityAuditEvent({
      projectId: delivery.projectId,
      type,
      outcome,
      occurredAt,
      actor,
      resource: { type: "integration-delivery", id: delivery.id },
      metadata: {
        integrationId: delivery.integrationId,
        kind: delivery.kind,
        event: delivery.event,
        attempts: delivery.attempts
      }
    })
  );
}

function deterministicDeliveryId(integrationId: string, event: string, sourceId: string) {
  return `delivery:${createHash("sha256").update(`${integrationId}\0${event}\0${sourceId}`).digest("hex")}`;
}
