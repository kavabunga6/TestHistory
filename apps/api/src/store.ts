import type { ArtifactDescriptor, ArtifactObjectStorePort } from "@testhistory/artifacts";
import type {
  AllureStatus,
  DashboardPreferences,
  TestRailAsset,
  TestRailField,
  UploadResultReferenceReadModel
} from "@testhistory/contracts";
import {
  type ArchiveManifestMetadata,
  type AutomationJob,
  type DefectMuteAuditEvent,
  type DefectDispositionEvent,
  type Launch as DomainLaunch,
  type Milestone,
  type PersistentCleanupRule,
  type PersistentIntegrationDelivery,
  type Project,
  type SecurityAuditEvent,
  type TestCaseAuthoring,
  type TestCaseHistoryCompareExecutorInput,
  type TestHistoryPersistence,
  type TestHistoryRepositories,
  type TestPlan,
  type TestRun
} from "@testhistory/domain";
import { seedDefaultUsers } from "./storeUsers.js";
import { createMemoryArtifactObjectStore } from "./artifactObjectStore.js";
import { createInMemoryRepositories } from "./inMemoryRepositories.js";
export {
  defaultUploadFieldPolicy,
  summarizeStoredLaunch,
  syncTestCasesFromLaunch
} from "./storeTestCaseSync.js";

export type LaunchStatus = "open" | "processing" | "closed" | "failed" | "archived";

export type LaunchClosePipelineStatus = "pending_uploads" | "processing" | "closed" | "failed";

export type LaunchClosePendingUpload = {
  kind: "session" | "job";
  id: string;
  status: string;
  path?: string;
  receivedChunks?: number;
  totalChunks?: number;
  receivedFiles?: number;
  expiresAt?: string;
};

export type LaunchCloseProcessingSummary = {
  totalResults: number;
  counters: Record<AllureStatus, number>;
  uploadJobs: {
    total: number;
    queued: number;
    processing: number;
    completed: number;
    completedWithErrors: number;
    failed: number;
    receivedFiles: number;
    importedResults: number;
    duplicateResults: number;
    storedArtifacts: number;
  };
  processedTestCases: number;
};

export type LaunchClosePipeline = {
  status: LaunchClosePipelineStatus;
  requestedAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  pendingUploads: LaunchClosePendingUpload[];
  summary: LaunchCloseProcessingSummary;
  processedTestCases: number;
  errors: Array<{ scope: "upload" | "close"; id?: string; path?: string; message: string }>;
};

export type LaunchResultSource = {
  path: string;
  uuid: string;
  importedAt: string;
};

export type Launch = Omit<DomainLaunch, "status"> & {
  status: LaunchStatus;
  closedAt?: string;
  archivedAt?: string;
  failedAt?: string;
  executor?: TestCaseHistoryCompareExecutorInput;
  closePipeline?: LaunchClosePipeline;
  resultSources?: Map<string, LaunchResultSource>;
};

export type UploadJob = {
  id: string;
  launchId: string;
  status: "queued" | "processing" | "completed" | "completed_with_errors" | "failed";
  receivedFiles: number;
  importedResults: number;
  duplicateResults: number;
  storedArtifacts: number;
  errors: Array<{ path: string; errors: string[]; warnings: string[] }>;
  results?: UploadResultReferenceReadModel[];
  createdAt: string;
  updatedAt: string;
  lease?: {
    claimedBy: string;
    claimedAt: string;
    expiresAt: string;
    claimToken: string;
  };
  source?: {
    mode: "chunked-session";
    sessionId: string;
    payloadAvailable: true;
  };
  archive?: ArchiveManifestMetadata;
};

export type UploadSessionFile = {
  path: string;
  totalChunks: number;
  receivedChunks: number;
  totalBytes?: number;
  receivedBytes: number;
  chunks: Map<number, UploadChunkPayload>;
};

export type UploadChunkPayload = {
  storage: "memory" | "filesystem" | "object";
  bytes: number;
  sha256: string;
  storageKey?: string;
  buffer?: Buffer;
};

export type UploadSession = {
  id: string;
  launchId: string;
  path: string;
  status: "open" | "completing" | "completed" | "aborted" | "expired" | "failed";
  totalChunks: number;
  receivedChunks: number;
  totalBytes?: number;
  receivedBytes: number;
  chunks?: Map<number, string>;
  pendingChunkKeys?: string[];
  files: Map<string, UploadSessionFile>;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  closedAt?: string;
  cleanup?: {
    chunksClearedAt?: string;
    reason: "completed" | "aborted" | "expired" | "failed";
  };
  completedJobId?: string;
};

export type UploadPolicySource = "from_result" | "from_test_case";

export type UploadFieldName =
  | "name"
  | "layer"
  | "description"
  | "expected_result"
  | "link"
  | "tag"
  | "issue"
  | "member"
  | "custom_field";

export type TestCaseWorkflowStatus = "draft" | "active" | "deprecated" | "archived";

export type TestCaseRecord = TestCaseAuthoring & {
  id: string;
  projectId: string;
  allureId?: string;
  name: string;
  fullName?: string;
  workflowStatus: TestCaseWorkflowStatus;
  tags: string[];
  layer?: string;
  description?: string;
  customFields: Record<string, string>;
  members: string[];
  links: Array<{ name?: string; url: string; type?: string }>;
  issues: string[];
  testKeys: string[];
  relations: string[];
  scenario?: string;
  expectedResult?: string;
  historyVersions: Array<{
    launchId: string;
    resultUuid: string;
    status: AllureStatus;
    seenAt: string;
    historyId?: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type DashboardRecord = {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
};

export type WidgetRecord = {
  id: string;
  dashboardId: string;
  title: string;
  type: "metric" | "table" | "chart";
  query: Record<string, unknown>;
  layout?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type ThqlFilterScope = "global" | "personal" | "project";
export type ThqlFilterEntity = "defects" | "launchResults" | "launches" | "testCases";

export type ThqlSavedFilterRecord = {
  id: string;
  name: string;
  query: string;
  scope: ThqlFilterScope;
  entity: ThqlFilterEntity;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  ownerId?: string;
  projectId?: string;
  description?: string;
};

export type UserRecord = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: "admin" | "user";
  status: "active" | "disabled";
  createdAt: string;
  updatedAt: string;
};

export type UserSessionRecord = {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt?: string;
};

export type PersonalApiTokenRecord = {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  fingerprint: string;
  secretHash: string;
  status: "active" | "revoked";
  scopes: string[];
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  lastUsedAt?: string;
  revokedAt?: string;
};

export type PendingCaseFile = { id: string; recheckUntil?: number; retryAlone?: boolean };

export type AppStore = {
  driver: "file" | "memory" | "postgres";
  closePersistence?: (() => void | Promise<void>) | undefined;
  flushPersistence?: () => void;
  persistenceFile?: string;
  lastWriteFailureAt?: () => string | undefined;
  projects: Map<string, Project>;
  // Only for the lifetime of this process. A restart reloads the committed rows.
  unconfirmedProjectIds: Set<string>;
  unconfirmedCaseProjects: Map<string, string>;
  users: Map<string, UserRecord>;
  userSessions: Map<string, UserSessionRecord>;
  personalApiTokens: Map<string, PersonalApiTokenRecord>;
  launches: Map<string, DomainLaunch>;
  testCases: Map<string, TestCaseRecord>;
  caseLibrary: Map<string, import("@testhistory/domain").CaseLibraryItem>;
  railFields: Map<string, TestRailField>;
  caseFolderSets: Map<string, { projectId: string; sourceId: string; paths: string[] }>;
  caseRevisions: Map<string, import("@testhistory/domain").CaseRevision>;
  dashboards: Map<string, DashboardRecord>;
  dashboardPreferences: Map<string, DashboardPreferences>;
  widgets: Map<string, WidgetRecord>;
  thqlFilters: Map<string, ThqlSavedFilterRecord>;
  artifacts: Map<string, ArtifactDescriptor>;
  pendingLaunchArtifactCleanup: Map<string, ArtifactDescriptor["storageKey"][]>;
  pendingCaseFileCleanup: Map<string, PendingCaseFile[]>;
  artifactObjects: ArtifactObjectStorePort;
  uploadJobs: Map<string, UploadJob>;
  uploadSessions: Map<string, UploadSession>;
  cleanupRules: Map<string, PersistentCleanupRule>;
  testPlans: Map<string, TestPlan>;
  testRuns: Map<string, TestRun>;
  testSuites: Map<string, import("@testhistory/domain").TestSuite>;
  configurationGroups: Map<string, import("@testhistory/domain").ConfigurationGroup>;
  suiteBaselines: Map<string, import("@testhistory/domain").SuiteBaseline>;
  manualResults: Map<string, import("@testhistory/domain").ManualResult[]>;
  manualResultFiles: Map<string, string>;
  railUsers: Map<string, import("@testhistory/domain").RailUser>;
  railFiles: Map<string, import("@testhistory/domain").RailFile>;
  railJobs: Map<string, import("@testhistory/domain").RailJobRecord>;
  railAssets: Map<string, TestRailAsset>;
  milestones: Map<string, Milestone>;
  automationJobs: Map<string, AutomationJob>;
  integrationDeliveries: Map<string, PersistentIntegrationDelivery>;
  defectMuteAuditEvents: DefectMuteAuditEvent[];
  defectDispositionEvents: DefectDispositionEvent[];
  securityAuditEvents: SecurityAuditEvent[];
  repositories: TestHistoryRepositories;
  health: TestHistoryPersistence["health"];
  transaction: TestHistoryPersistence["transaction"];
};

export function createAppStore(): AppStore {
  const store = {
    driver: "memory" as const,
    projects: new Map(),
    unconfirmedProjectIds: new Set<string>(),
    unconfirmedCaseProjects: new Map(),
    users: new Map(),
    userSessions: new Map(),
    personalApiTokens: new Map(),
    launches: new Map(),
    testCases: new Map(),
    caseLibrary: new Map(),
    railFields: new Map(),
    caseFolderSets: new Map(),
    caseRevisions: new Map(),
    dashboards: new Map(),
    dashboardPreferences: new Map(),
    widgets: new Map(),
    thqlFilters: new Map(),
    artifacts: new Map(),
    pendingLaunchArtifactCleanup: new Map(),
    pendingCaseFileCleanup: new Map(),
    artifactObjects: createMemoryArtifactObjectStore(),
    uploadJobs: new Map(),
    uploadSessions: new Map(),
    cleanupRules: new Map(),
    testPlans: new Map(),
    testRuns: new Map(),
    testSuites: new Map(),
    configurationGroups: new Map(),
    suiteBaselines: new Map(),
    manualResults: new Map(),
    manualResultFiles: new Map(),
    railUsers: new Map(),
    railFiles: new Map(),
    railJobs: new Map(),
    railAssets: new Map(),
    milestones: new Map(),
    automationJobs: new Map(),
    integrationDeliveries: new Map(),
    defectMuteAuditEvents: [],
    defectDispositionEvents: [],
    securityAuditEvents: []
  } as Omit<AppStore, "repositories" | "health" | "transaction">;
  seedDefaultUsers(store);
  const repositories = createInMemoryRepositories(store);

  return {
    ...store,
    repositories,
    health: async () => ({
      driver: "memory",
      writable: true,
      migrated: true,
      migrationVersion: "memory"
    }),
    transaction: async (work) => work(repositories)
  };
}
