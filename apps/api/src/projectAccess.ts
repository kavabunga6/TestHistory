import type { ProjectRole } from "@testhistory/contracts";
import type { Project } from "@testhistory/domain";
import type { AppStore } from "./store.js";

// PostgreSQL returns UUIDs in lowercase even when input has braces, uppercase
// digits or optional hyphens after groups of four. Local IDs are opaque.
export function projectStoreId(store: AppStore, id: string): string {
  if (store.driver !== "postgres") return id;
  const value = id.startsWith("{") && id.endsWith("}") ? id.slice(1, -1) : id;
  if (!/^(?:[\da-f]{4}-?){7}[\da-f]{4}$/i.test(value)) return id;
  const hex = value.replaceAll("-", "").toLowerCase();
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

export function projectMemberships(
  project: Project
): Array<{ role: ProjectRole; status: string; subject: string }> {
  return (
    project.accessSettings?.memberships ?? [
      {
        role: "owner",
        status: "active",
        subject: "project-owner"
      }
    ]
  );
}

export function principalMembership(project: Project, userId: string, email: string) {
  return projectMemberships(project).find(
    (item) =>
      item.status === "active" && (item.subject === userId || item.subject.toLowerCase() === email)
  );
}

export function trustedHeaderAuthEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" || process.env.TESTHISTORY_TRUSTED_HEADER_AUTH === "true"
  );
}
