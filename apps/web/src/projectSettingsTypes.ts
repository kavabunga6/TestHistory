import { commonText } from "./i18n/commonText.js";
import { settingsText } from "./i18n/settingsText.js";
export type ProjectRole = "owner" | "maintainer" | "editor" | "viewer" | "ci";

export type ProjectMemberStatus = "active" | "invited" | "disabled";

export type ApiTokenStatus = "active" | "expired" | "revoked";

export type LinkProviderPreset = "jira" | "youtrack" | "github" | "linear" | "testrail" | "custom";

export type LinkProviderSourceKind =
  | "label"
  | "customField"
  | "issue"
  | "testKey"
  | "link"
  | "testCaseId"
  | "historyId"
  | "fullName"
  | "name";

export type ProjectMember = {
  id: string;
  name: string;
  email: string;
  role: ProjectRole;
  source: "manual" | "sso" | "scim" | "token";
  status: ProjectMemberStatus;
  lastActive: string;
  subject?: string;
};

export type ApiTokenScope =
  | "launches:read"
  | "launches:write"
  | "uploads:read"
  | "uploads:write"
  | "results:read"
  | "results:write"
  | "artifacts:read"
  | "defects:read"
  | "defects:write"
  | "quarantine:write"
  | "settings:read"
  | "settings:write"
  | "exports:read"
  | "security:audit:read";

export type ProjectApiToken = {
  id: string;
  name: string;
  prefix: string;
  owner: string;
  status: ApiTokenStatus;
  scopes: ApiTokenScope[];
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
};

export type VisibilityPolicy = {
  id: string;
  label: string;
  description: string;
  owner: string;
  mode: "enabled" | "limited" | "blocked";
};

export type IntegrationLinkProvider = {
  id: string;
  enabled: boolean;
  name: string;
  preset: LinkProviderPreset;
  source: {
    kind: LinkProviderSourceKind;
    name?: string;
    matchMode: "first" | "all" | "regex";
    regex?: string;
  };
  baseUrl: string;
  suffixTemplate: string;
  encodeSuffix: boolean;
  previewValue: string;
};

export type RetentionPolicy = {
  id: string;
  artifact: string;
  passedDays: number;
  failedDays: number;
  quarantinedDays: number;
  maxSizeMb: number;
};

export type CustomFieldMapping = {
  id: string;
  field: string;
  source: string;
  fallback: string;
  required: boolean;
};

export type ProjectAccessChange =
  | { section: "memberships"; members: ProjectMember[] }
  | {
      section: "visibility";
      visibility: ProjectSettings["project"]["visibility"];
      visibilityPolicies: VisibilityPolicy[];
    }
  | { section: "integrationProviders"; integrationProviders: IntegrationLinkProvider[] }
  | { section: "customFieldMappings"; customFieldMappings: CustomFieldMapping[] };

export type ProjectSettings = {
  sectionVersions?: Partial<Record<ProjectAccessChange["section"], number>>;
  project: {
    id: string;
    key: string;
    name: string;
    visibility: "private" | "internal" | "public-demo";
  };
  owners: string[];
  members: ProjectMember[];
  apiTokens: ProjectApiToken[];
  visibilityPolicies: VisibilityPolicy[];
  integrationProviders: IntegrationLinkProvider[];
  retentionPolicies: RetentionPolicy[];
  artifactRetention: ProjectArtifactRetention;
  customFieldMappings: CustomFieldMapping[];
};

export type ProjectArtifactRetention = {
  version?: number;
  attachmentRetentionDays: number;
  cleanupGraceDays: number;
  compressRetainedTextArtifacts: boolean;
  deleteBinaryArtifactsAfterRetention: boolean;
  retentionPolicies: RetentionPolicy[];
  updatedAt?: string;
};

export type ProjectSettingsAccess = {
  actorId: string;
  role?: ProjectRole;
  canReadSettings: boolean;
  canWriteSettings: boolean;
  canManageTokens: boolean;
  state: "denied" | "read-only" | "write";
};

export const roleLabels: Record<ProjectRole, string> = {
  ci: "CI",
  editor: commonText.editor,
  maintainer: settingsText.maintainer,
  owner: commonText.owner,
  viewer: commonText.viewer
};

export const tokenScopeLabels: Record<ApiTokenScope, string> = {
  "uploads:read": settingsText.uploadsRead,
  "uploads:write": settingsText.uploadsWrite,
  "artifacts:read": settingsText.artifactsRead,
  "defects:read": settingsText.defectsRead,
  "defects:write": settingsText.defectsWrite,
  "exports:read": settingsText.exportsRead,
  "launches:read": settingsText.launchesRead,
  "launches:write": settingsText.launchesWrite,
  "quarantine:write": settingsText.quarantineWrite,
  "results:read": settingsText.resultsRead,
  "results:write": settingsText.resultsWrite,
  "security:audit:read": settingsText.auditLogRead,
  "settings:read": settingsText.settingsRead,
  "settings:write": settingsText.settingsWrite
};
