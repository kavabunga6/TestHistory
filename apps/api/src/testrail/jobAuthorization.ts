import type { RailJobRecord } from "@testhistory/domain";
import type { AppStore } from "../store.js";
import { trustedHeaderAuthEnabled } from "../requestAuthContext.js";
import { principalMembership, projectMemberships } from "../routes/project-auth.js";

type Token = { status: string; expiresAt?: string; scopes: readonly string[] };
function active(token: Token | undefined) {
  return (
    token?.status === "active" &&
    (!token.expiresAt || Date.parse(token.expiresAt) > Date.now()) &&
    token.scopes.includes("settings:write") &&
    token.scopes.includes("test-cases:write")
  );
}

// The accepted job outlives the initiating browser session. Recheck the
// account or named token on takeover without retaining its bearer secret.
export async function canRecover(store: AppStore, { actorId, grant, job }: RailJobRecord) {
  const project = await store.repositories.projects.findById(job.projectId);
  if (!project || project.archivedAt || project.deletedAt || !grant) return false;
  if (grant.kind === "project-token") {
    return active(project.accessSettings?.apiTokens.find((t) => t.id === grant.tokenId));
  }
  if (grant.kind === "trusted") {
    return (
      trustedHeaderAuthEnabled() &&
      projectMemberships(project).some(
        (m) =>
          m.subject === actorId &&
          m.status === "active" &&
          (m.role === "owner" || m.role === "maintainer")
      )
    );
  }
  const user = store.users.get(actorId);
  if (!user || user.status !== "active") return false;
  if (grant.kind === "personal-token") {
    const token = store.personalApiTokens.get(grant.tokenId);
    if (token?.userId !== actorId || !token.scopes.includes("profile:read") || !active(token))
      return false;
  }
  if (user.role === "admin") return true;
  const membership = principalMembership(project, user.id, user.email);
  return membership?.role === "owner" || membership?.role === "maintainer";
}
