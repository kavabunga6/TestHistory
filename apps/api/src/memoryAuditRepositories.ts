import {
  appendDefectMuteAuditEvent,
  appendDefectDispositionEvent,
  appendSecurityAuditEvent,
  type DefectMuteAuditEvent,
  type DefectMuteAuditRepository,
  type DefectDispositionEvent,
  type DefectDispositionRepository,
  type PersistentDefectMuteAuditEvent,
  type PersistentDefectDispositionEvent,
  type PersistentSecurityAuditEvent,
  type SecurityAuditEvent,
  type SecurityAuditRepository
} from "@testhistory/domain";
import { page } from "./storeMappers.js";
import type { AppStore } from "./store.js";

// Domain appends validate duplicates and may sanitize the last event. Preserve
// the shared array without passing the entire audit history as call arguments.
function appendNew<T>(events: T[], next: T[]) {
  if (next.length > events.length) events.push(next[events.length]!);
}

export function appendMemorySecurityEvent(events: SecurityAuditEvent[], event: SecurityAuditEvent) {
  appendNew(events, appendSecurityAuditEvent(events, event));
}

export function createMemoryAuditRepositories(
  store: Pick<AppStore, "defectMuteAuditEvents" | "defectDispositionEvents" | "securityAuditEvents">
) {
  const defectMuteAudit: DefectMuteAuditRepository = {
    async listByProject(projectId, query) {
      return page(
        store.defectMuteAuditEvents
          .filter((event) => event.projectId === projectId)
          .filter((event) => query?.muteId === undefined || event.muteId === query.muteId)
          .map(toPersistentDefectMuteAuditEvent),
        query
      );
    },
    async findById(id) {
      const event = store.defectMuteAuditEvents.find((candidate) => candidate.id === id);
      return event === undefined ? undefined : toPersistentDefectMuteAuditEvent(event);
    },
    async append(event) {
      const events = store.defectMuteAuditEvents;
      appendNew(events, appendDefectMuteAuditEvent(events, event));
    }
  };

  const defectDispositions: DefectDispositionRepository = {
    async listByProject(projectId, query) {
      return page(
        store.defectDispositionEvents
          .filter((event) => event.projectId === projectId)
          .filter((event) => query?.defectId === undefined || event.defectId === query.defectId)
          .map(toPersistentDefectDispositionEvent),
        query
      );
    },
    async findById(id) {
      const event = store.defectDispositionEvents.find((candidate) => candidate.id === id);
      return event === undefined ? undefined : toPersistentDefectDispositionEvent(event);
    },
    async append(event) {
      const events = store.defectDispositionEvents;
      appendNew(events, appendDefectDispositionEvent(events, event));
    }
  };

  const securityAudit: SecurityAuditRepository = {
    async listByProject(projectId, query) {
      return page(
        store.securityAuditEvents
          .filter((event) => event.projectId === projectId)
          .filter((event) => query?.type === undefined || event.type === query.type)
          .map(toPersistentSecurityAuditEvent),
        query
      );
    },
    async findById(id) {
      const event = store.securityAuditEvents.find((candidate) => candidate.id === id);
      return event === undefined ? undefined : toPersistentSecurityAuditEvent(event);
    },
    async append(event) {
      appendMemorySecurityEvent(store.securityAuditEvents, event);
    }
  };

  return { defectMuteAudit, defectDispositions, securityAudit };
}

function toPersistentDefectMuteAuditEvent(
  event: DefectMuteAuditEvent
): PersistentDefectMuteAuditEvent {
  return {
    ...event,
    createdAt: event.occurredAt,
    updatedAt: event.occurredAt,
    version: 1
  };
}

function toPersistentDefectDispositionEvent(
  event: DefectDispositionEvent
): PersistentDefectDispositionEvent {
  return {
    ...event,
    createdAt: event.occurredAt,
    updatedAt: event.occurredAt,
    version: 1
  };
}

function toPersistentSecurityAuditEvent(event: SecurityAuditEvent): PersistentSecurityAuditEvent {
  return {
    ...event,
    createdAt: event.occurredAt,
    updatedAt: event.occurredAt,
    version: 1
  };
}
