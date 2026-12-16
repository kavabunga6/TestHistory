import type { AuthTokenScope } from "./auth.js";

export type McpAuthCapabilityAccess = "anonymous" | "rest-authorized" | "unsupported";

export type McpAuthCapability = {
  name: string;
  access: McpAuthCapabilityAccess;
  requiredScopes: AuthTokenScope[];
  projectScoped: boolean;
  restParity?: {
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    path: string;
  };
  denialShape: "PermissionDeniedError";
  notes?: string[];
};

export type McpAuthCapabilityMetadata = {
  version: string;
  tokenTransport: "rest-authorization-header";
  noSecretsInManifest: true;
  capabilities: McpAuthCapability[];
  unsupported: McpAuthCapability[];
};

export type McpToolCatalogItem = {
  name: string;
  mode: "static" | "live-api";
  deprecated?: boolean;
};

export type McpManifestReadModel = {
  name: string;
  version: string;
  transport: "stdio";
  command: string;
  args: string[];
  tools: string[];
  toolCatalog: McpToolCatalogItem[];
  auth: McpAuthCapabilityMetadata;
  plannedStatic: {
    schemaNames: string[];
    note: string;
  };
};

// REST parity for the TMS tools is shared by the public manifest, stdio
// discovery and the dispatcher. Names here must resolve to a real operation.
const project = "/api/v1/projects/{projectId}";
const plans = project + "/test-plans";
const runs = project + "/test-runs";
const milestones = project + "/milestones";
const library = project + "/case-library";
const revisions = project + "/test-cases/{testCaseId}/revisions";

export const tmsMcpRoutes = {
  "testhistory.automation-coverage.get": [
    "GET",
    project + "/automation-coverage",
    "test-cases:read"
  ],
  "testhistory.test-case.create": ["POST", "/api/v1/test-cases", "test-cases:write"],
  "testhistory.test-case.update": ["PATCH", "/api/v1/test-cases/{testCaseId}", "test-cases:write"],
  "testhistory.case-library.find": ["GET", library, "test-cases:read"],
  "testhistory.case-library.create": ["POST", library, "test-cases:write"],
  "testhistory.case-library.update": ["PATCH", library + "/{itemId}", "test-cases:write"],
  "testhistory.test-case-revisions.find": ["GET", revisions, "test-cases:read"],
  "testhistory.test-case-revision.get": ["GET", revisions + "/{revisionId}", "test-cases:read"],
  "testhistory.thql-filters.find": ["GET", "/api/v1/thql/filters", "settings:read"],
  "testhistory.thql-filter.create": ["POST", "/api/v1/thql/filters", "settings:write"],
  "testhistory.thql-filter.delete": [
    "DELETE",
    "/api/v1/thql/filters/{filterId}",
    "settings:read",
    "settings:write"
  ],
  "testhistory.test-plans.find": ["GET", plans, "test-cases:read"],
  "testhistory.test-plan.get": ["GET", plans + "/{planId}", "test-cases:read"],
  "testhistory.test-plan.preview": ["POST", plans + "/preview", "test-cases:read"],
  "testhistory.test-plan.create": ["POST", plans, "test-cases:write"],
  "testhistory.test-plan.update": ["PATCH", plans + "/{planId}", "test-cases:write"],
  "testhistory.test-runs.find": ["GET", runs, "test-cases:read"],
  "testhistory.test-run.get": ["GET", runs + "/{runId}", "test-cases:read"],
  "testhistory.test-run.create": ["POST", runs, "test-cases:write"],
  "testhistory.test-run.update": ["PATCH", runs + "/{runId}", "test-cases:write"],
  "testhistory.milestones.find": ["GET", milestones, "test-cases:read"],
  "testhistory.milestone.create": ["POST", milestones, "test-cases:write"],
  "testhistory.milestone.update": ["PATCH", milestones + "/{milestoneId}", "test-cases:write"]
} as const;

export type TmsMcpTool = keyof typeof tmsMcpRoutes;
export const tmsMcpCapabilities: McpAuthCapability[] = Object.entries(tmsMcpRoutes).map(
  ([name, [method, path, ...requiredScopes]]) => ({
    name,
    access: "rest-authorized",
    requiredScopes,
    projectScoped: true,
    restParity: { method, path },
    denialShape: "PermissionDeniedError"
  })
);
