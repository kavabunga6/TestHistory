import type { Project, SecurityAuditEvent } from "@testhistory/domain";
import type { FastifyReply } from "fastify";
import { appendMemorySecurityEvent } from "../memoryAuditRepositories.js";
import { projectStoreId } from "../projectAccess.js";
import { serializeWrites } from "../serializeWrites.js";
import type { AppStore } from "../store.js";
import { persistSecurityEvents } from "./projectSettings.js";

export type ProjectChange = {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  events?: SecurityAuditEvent[];
};

export async function readProjectSettings(
  store: AppStore,
  id: string
): Promise<Project | undefined> {
  if (store.driver !== "postgres") return store.projects.get(id);
  const key = projectStoreId(store, id);
  return serializeWrites(store.projects, [key], () => refreshProject(store, key));
}

async function refreshProject(store: AppStore, key: string) {
  const saved = await store.repositories.projects.findById(key);
  if (saved) store.projects.set(saved.id, saved);
  else store.projects.delete(key);
  store.unconfirmedProjectIds.delete(key);
  return saved;
}

export async function recoverUnconfirmedProjects(store: AppStore) {
  for (const id of [...store.unconfirmedProjectIds]) {
    await readProjectSettings(store, id);
  }
}

// Keep the update, snapshot and rollback synchronous. An unrelated flush or
// reader must never see just one half of a settings change and its audit trail.
function saveLocalSettings(store: AppStore, project: Project, events: SecurityAuditEvent[]) {
  const previous = store.projects.get(project.id);
  const count = store.securityAuditEvents.length;
  try {
    for (const event of events) appendMemorySecurityEvent(store.securityAuditEvents, event);
    store.projects.set(project.id, project);
    store.flushPersistence?.();
  } catch (error) {
    store.securityAuditEvents.length = count;
    if (previous) store.projects.set(project.id, previous);
    else store.projects.delete(project.id);
    throw new Error("Could not save project settings", { cause: error });
  }
}

// Every settings writer resolves permissions and builds its change from the locked row.
export async function writeProjectSettings(
  store: AppStore,
  projectId: string,
  reply: FastifyReply,
  apply: (project: Project) => ProjectChange,
  missing: ProjectChange = { status: 404, body: { message: "Project not found" } }
) {
  const key = projectStoreId(store, projectId);
  const change = await serializeWrites(store.projects, [key], async () => {
    let submitted = false;
    const result = await store
      .transaction(async (repositories) => {
        const current = await repositories.projects.findById(key, true);
        if (!current) return { change: missing };
        const project = structuredClone(current);
        const change = apply(project);
        if (change.status >= 400) return { change, observed: current };
        if (store.driver === "postgres") {
          project.version++;
          project.updatedAt = new Date().toISOString();
          await repositories.projects.save(project);
          await persistSecurityEvents(repositories, change.events ?? []);
          submitted = true;
        }
        return { change, project };
      })
      .catch(async (error: unknown) => {
        if (submitted) {
          // COMMIT may have succeeded. Never retry a write or publish the draft on
          // this path. Remove the old permissions until a separate read succeeds.
          store.projects.delete(key);
          store.unconfirmedProjectIds.add(key);
          await refreshProject(store, key).catch(() => undefined);
        }
        throw error;
      });
    if (result.project) {
      if (store.driver === "postgres") {
        store.projects.set(result.project.id, result.project);
        store.unconfirmedProjectIds.delete(key);
      } else saveLocalSettings(store, result.project, result.change.events ?? []);
    } else if (result.observed && store.unconfirmedProjectIds.has(key)) {
      store.projects.set(result.observed.id, result.observed);
      store.unconfirmedProjectIds.delete(key);
    }
    return result.change;
  });
  if (change.headers) reply.headers(change.headers);
  return reply.code(change.status).send(change.body);
}
