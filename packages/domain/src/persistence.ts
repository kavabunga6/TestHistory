import type {
  AllureParameter,
  AllureStatus,
  AllureStatusDetails,
  DashboardPreferences,
  DashboardPreferencesUpdate,
  NormalizedTestResult,
  TestCaseProperties
} from "@testhistory/contracts";
import type {
  IdentityCorrectionAuditEvent,
  IdentityCorrectionAuditKind
} from "./identity-audit.js";
import type { DefectMuteAuditEvent } from "./defect-mute-types.js";
import type { DefectDispositionEvent } from "./defect-dispositions.js";
import type { SecurityAuditEvent } from "./security-audit.js";
import type { AutomationJob, TestPlan } from "./automation.js";
import type { IntegrationDelivery } from "./integrations.js";
import type { Launch, Project } from "./index.js";

export type IsoDateTimeString = string;

export type PersistenceDriver = "file" | "memory" | "postgres";

export type PersistenceHealth = {
  driver: PersistenceDriver;
  writable: boolean;
  migrated: boolean;
  migrationVersion?: string;
};

export type RepositoryPage<T> = {
  items: T[];
  nextCursor?: string;
};

export type RepositoryListQuery = {
  limit?: number;
  cursor?: string;
};

export type PersistentRecord = {
  id: string;
  createdAt: IsoDateTimeString;
  updatedAt: IsoDateTimeString;
  deletedAt?: IsoDateTimeString;
  version: number;
};

export type LaunchStatus = "open" | "processing" | "closed" | "failed" | "archived";

export type PersistentProject = Project &
  PersistentRecord & {
    archivedAt?: IsoDateTimeString;
  };

export type PersistentLaunch = Omit<Launch, "status" | "results"> &
  PersistentRecord & {
    status: LaunchStatus;
    closedAt?: IsoDateTimeString;
    archivedAt?: IsoDateTimeString;
    failedAt?: IsoDateTimeString;
    closePipeline?: PersistentLaunchClosePipeline;
    resultCount: number;
  };

export type PersistentLaunchClosePipeline = {
  status: "pending_uploads" | "processing" | "closed" | "failed";
  requestedAt: IsoDateTimeString;
  updatedAt: IsoDateTimeString;
  startedAt?: IsoDateTimeString;
  finishedAt?: IsoDateTimeString;
  pendingUploadIds: string[];
  processedTestCases: number;
  errors: Array<{ scope: "upload" | "close"; id?: string; path?: string; message: string }>;
};

export type PersistentLaunchResult = NormalizedTestResult &
  PersistentRecord & {
    launchId: string;
    projectId: string;
    resultUuid: string;
    source?: PersistentLaunchResultSource;
  };

export type PersistentLaunchResultSource = {
  uploadJobId?: string;
  path: string;
  importedAt: IsoDateTimeString;
};

export type UploadJobStatus =
  "queued" | "processing" | "completed" | "completed_with_errors" | "failed";

export type ArchiveManifestMetadata = {
  name?: string;
  format: "allure-results-archive-manifest";
  totalEntries: number;
  supportedFiles: number;
  attachmentFiles: number;
  ignoredFiles: number;
  totalUncompressedBytes: number;
  totalCompressedBytes: number;
  workerBoundary: "archive-unpack-planned";
  storesArchivePayload: false;
  payloadsAcceptedOnThisEndpoint: false;
};

export type PersistentUploadJob = PersistentRecord & {
  launchId: string;
  status: UploadJobStatus;
  receivedFiles: number;
  importedResults: number;
  duplicateResults: number;
  storedArtifacts: number;
  errors: Array<{ path: string; errors: string[]; warnings: string[] }>;
  results?: Array<{
    path: string;
    resultId: string;
    resultUrl: string;
    status: "imported" | "duplicate";
  }>;
  lease?: {
    claimedBy: string;
    claimedAt: IsoDateTimeString;
    expiresAt: IsoDateTimeString;
    claimToken: string;
  };
  source?:
    | { mode: "chunked-session"; sessionId: string; payloadAvailable: true }
    | {
        mode: "archive-manifest-intake";
        payloadAvailable: false;
        archive: ArchiveManifestMetadata;
      };
};

export type UploadSessionStatus =
  "open" | "completing" | "completed" | "aborted" | "expired" | "failed";

export type PersistentUploadSession = PersistentRecord & {
  launchId: string;
  path: string;
  status: UploadSessionStatus;
  totalChunks: number;
  receivedChunks: number;
  totalBytes?: number;
  receivedBytes: number;
  files: PersistentUploadSessionFile[];
  expiresAt: IsoDateTimeString;
  closedAt?: IsoDateTimeString;
  completedJobId?: string;
  cleanup?: (PersistentCleanupEvent | { reason: "pending-write" }) & {
    pendingChunkKeys?: string[];
  };
};

export type PersistentUploadSessionFile = {
  path: string;
  totalChunks: number;
  receivedChunks: number;
  totalBytes?: number;
  receivedBytes: number;
  chunks: PersistentUploadChunk[];
};

export type PersistentUploadChunk = {
  index: number;
  bytes: number;
  sha256?: string;
  objectKey?: string;
  receivedAt: IsoDateTimeString;
};

export type PersistentArtifact = PersistentRecord & {
  launchId: string;
  projectId?: string;
  path: string;
  kind: string;
  contentType?: string;
  originalBytes: number;
  storedBytes: number;
  sha256: string;
  compression: "none" | "gzip" | string;
  storageKey: string;
  storage: Record<string, unknown>;
  expiresAt: IsoDateTimeString;
  retention: Record<string, unknown>;
  cleanup: Record<string, unknown>;
  upload: Record<string, unknown>;
};

export type TestCaseFile = {
  id: string;
  name: string;
  mediaType: string;
  size: number;
  stepIndex?: number;
};

export type TestCaseAuthoring = {
  testRailImport?: {
    sourceProjectId: number;
    caseId: number;
    suiteId?: number;
    sectionId: number;
    authoring?: import("@testhistory/contracts").TestRailCaseAuthoring;
    updatedAt: string;
    digest: string;
    fileDigests: string[];
  };
  manual?: boolean;
  automationId?: string;
  automationIds?: string[];
  editedFields?: string[];
  previousWorkflowStatus?: "draft" | "active";
  precondition?: string;
  manualSteps?: Array<{ action: string; expected: string }>;
  caseFiles?: TestCaseFile[];
  caseProperties?: TestCaseProperties;
};

export type PersistentTestCase = PersistentRecord &
  TestCaseAuthoring & {
    projectId: string;
    allureId?: string;
    name: string;
    fullName?: string;
    workflowStatus: "draft" | "active" | "deprecated" | "archived";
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
  };

export type PersistentTestCaseHistoryVersion = PersistentRecord & {
  testCaseId: string;
  projectId: string;
  launchId: string;
  resultUuid: string;
  status: AllureStatus;
  seenAt: IsoDateTimeString;
  historyId?: string;
  attemptIndex?: number;
  attemptNumber?: number;
  attemptKey?: string;
  parameterVariantSignature?: string;
  parameters?: AllureParameter[];
  retry?: boolean;
  flaky?: boolean;
  startedAt?: number;
  stoppedAt?: number;
  statusDetails?: AllureStatusDetails;
};

export type PersistentIdentityCorrectionAuditEvent = IdentityCorrectionAuditEvent &
  PersistentRecord;

export type PersistentDefectMuteAuditEvent = DefectMuteAuditEvent & PersistentRecord;

export type PersistentDefectDispositionEvent = DefectDispositionEvent & PersistentRecord;

export type PersistentSecurityAuditEvent = SecurityAuditEvent & PersistentRecord;

export type PersistentTestPlan = TestPlan & PersistentRecord;

export type PersistentAutomationJob = AutomationJob & PersistentRecord;

export type PersistentIntegrationDelivery = IntegrationDelivery & PersistentRecord;

export type CleanupRuleTarget = "artifact" | "upload-session" | "launch" | "test-case-history";

export type CleanupRuleScope =
  | { type: "global" }
  | { type: "project"; projectId: string }
  | { type: "launch"; launchId: string };

export type PersistentCleanupRule = PersistentRecord & {
  target: CleanupRuleTarget;
  scope: CleanupRuleScope;
  enabled: boolean;
  selector: Record<string, unknown>;
  action: "mark_eligible" | "delete_chunks" | "delete_object" | "archive";
  graceSeconds: number;
};

export type PersistentCleanupEvent = {
  ruleId?: string;
  reason: "completed" | "aborted" | "expired" | "failed" | "retention-expired" | "manual";
  chunksClearedAt?: IsoDateTimeString;
  objectDeletedAt?: IsoDateTimeString;
  evaluatedAt?: IsoDateTimeString;
};

export type ProjectRepository = {
  list(query?: RepositoryListQuery): Promise<RepositoryPage<PersistentProject>>;
  findById(id: string, forUpdate?: boolean): Promise<PersistentProject | undefined>;
  findByKey(key: string): Promise<PersistentProject | undefined>;
  save(project: PersistentProject, options?: { insertOnly: boolean }): Promise<void>;
};

export type LaunchDeletionCounts = {
  launches: number;
  artifacts: number;
  historyVersions: number;
  uploadJobs: number;
  uploadSessions: number;
};

export type LaunchRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & { status?: LaunchStatus; branch?: string }
  ): Promise<RepositoryPage<PersistentLaunch>>;
  findById(id: string, options?: { forUpdate?: boolean }): Promise<PersistentLaunch | undefined>;
  save(launch: PersistentLaunch): Promise<void>;
  deleteById(id: string): Promise<LaunchDeletionCounts | void>;
  artifactCleanup?: {
    enqueue?(cleanupId: string, storageKeys: string[]): Promise<void>;
    pendingForLaunch?(launchId: string): Promise<boolean>;
    lock?(cleanupId: string): Promise<boolean>;
    listIds(after: string | undefined, limit: number): Promise<string[]>;
    unreferencedKeys(launchId: string): Promise<string[] | undefined>;
    acknowledge(launchId: string): Promise<void>;
  };
};

export type LaunchResultRepository = {
  listByLaunch(
    launchId: string,
    query?: RepositoryListQuery
  ): Promise<RepositoryPage<PersistentLaunchResult>>;
  findByLaunchAndUuid(
    launchId: string,
    resultUuid: string
  ): Promise<PersistentLaunchResult | undefined>;
  saveMany(results: PersistentLaunchResult[]): Promise<void>;
};

export type UploadJobRepository = {
  /** Lightweight status view. Excludes results, session files and chunks. */
  recentByProject?(
    projectId: string,
    limit: number
  ): Promise<{ jobs: PersistentUploadJob[]; sessions: PersistentUploadSession[] }>;
  listByLaunch(
    launchId: string,
    query?: RepositoryListQuery
  ): Promise<RepositoryPage<PersistentUploadJob>>;
  findById(id: string, options?: { forUpdate?: boolean }): Promise<PersistentUploadJob | undefined>;
  claimQueued(input: {
    source: "chunked-session";
    limit: number;
    workerId: string;
    claimedAt: IsoDateTimeString;
    leaseExpiresAt: IsoDateTimeString;
    claimToken: string;
  }): Promise<RepositoryPage<PersistentUploadJob>>;
  save(job: PersistentUploadJob): Promise<void>;
};

export type AcceptedUploadChunk = {
  sessionId: string;
  path: string;
  index: number;
  bytes: number;
  sha256: string;
  objectKey: string;
  receivedAt: IsoDateTimeString;
  receivedChunks: number;
  receivedBytes: number;
  fileChunks: number;
  fileBytes: number;
};

export type UploadSessionRepository = {
  listByLaunch(
    launchId: string,
    query?: RepositoryListQuery & { status?: UploadSessionStatus; forUpdate?: boolean }
  ): Promise<RepositoryPage<PersistentUploadSession>>;
  findById(
    id: string,
    options?: { forUpdate?: boolean }
  ): Promise<PersistentUploadSession | undefined>;
  reserveChunkKeys?(id: string, pendingChunkKeys: string[]): Promise<void>;
  lockOpenHeader?(id: string): Promise<Omit<PersistentUploadSession, "files"> | undefined>;
  acceptChunk?(part: AcceptedUploadChunk): Promise<void>;
  save(session: PersistentUploadSession): Promise<void>;
};

export type ArtifactRepository = {
  list(
    query?: RepositoryListQuery & {
      launchId?: string;
      projectId?: string;
      kind?: string;
      ids?: string[];
    }
  ): Promise<RepositoryPage<PersistentArtifact>>;
  findById(id: string): Promise<PersistentArtifact | undefined>;
  save(artifact: PersistentArtifact): Promise<void>;
  saveMany(artifacts: PersistentArtifact[]): Promise<void>;
  deleteById(id: string): Promise<void>;
};

export type TestCaseRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery
  ): Promise<RepositoryPage<PersistentTestCase>>;
  findById(projectId: string, id: string): Promise<PersistentTestCase | undefined>;
  save(testCase: PersistentTestCase, expectedUpdatedAt?: string | null): Promise<void>;
  // The transactional launch importer can lock and update a set of cases.
  // An ID missing at read time remains insert-only, even if another API races.
  listForLaunch?(
    projectId: string,
    ids: string[],
    forUpdate: boolean
  ): Promise<{ records: PersistentTestCase[]; unavailable: string[] }>;
  saveForLaunch?(cases: PersistentTestCase[], lockedIds: ReadonlySet<string>): Promise<boolean>;
  files?: {
    replace(
      projectId: string,
      testCaseId: string,
      files: TestCaseFile[],
      bodies: ReadonlyMap<string, Uint8Array>
    ): Promise<void>;
    read(projectId: string, testCaseId: string, fileId: string): Promise<Uint8Array | undefined>;
  };
};

export type TestCaseHistoryRepository = {
  listByTestCases?(projectId: string, ids: string[]): Promise<PersistentTestCaseHistoryVersion[]>;
  listByTestCase(
    testCaseId: string,
    query?: RepositoryListQuery
  ): Promise<RepositoryPage<PersistentTestCaseHistoryVersion>>;
  saveMany(history: PersistentTestCaseHistoryVersion[]): Promise<void>;
};

export type IdentityCorrectionAuditRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & {
      kind?: IdentityCorrectionAuditKind;
      beforeId?: string;
      afterId?: string;
      parameterVariantSignature?: string;
    }
  ): Promise<RepositoryPage<PersistentIdentityCorrectionAuditEvent>>;
  findByDedupeKey(dedupeKey: string): Promise<PersistentIdentityCorrectionAuditEvent | undefined>;
  saveMany(events: PersistentIdentityCorrectionAuditEvent[]): Promise<void>;
};

export type DefectMuteAuditRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & { muteId?: string }
  ): Promise<RepositoryPage<PersistentDefectMuteAuditEvent>>;
  findById(id: string): Promise<PersistentDefectMuteAuditEvent | undefined>;
  append(event: PersistentDefectMuteAuditEvent): Promise<void>;
};

export type DefectDispositionRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & { defectId?: string }
  ): Promise<RepositoryPage<PersistentDefectDispositionEvent>>;
  findById(id: string): Promise<PersistentDefectDispositionEvent | undefined>;
  append(event: PersistentDefectDispositionEvent): Promise<void>;
};

export type SecurityAuditRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & { type?: SecurityAuditEvent["type"] }
  ): Promise<RepositoryPage<PersistentSecurityAuditEvent>>;
  findById(id: string): Promise<PersistentSecurityAuditEvent | undefined>;
  append(event: PersistentSecurityAuditEvent): Promise<void>;
};

export type CleanupRuleRepository = {
  listActive(query?: {
    target?: CleanupRuleTarget;
    projectId?: string;
    launchId?: string;
  }): Promise<PersistentCleanupRule[]>;
  findById(
    id: string,
    query?: {
      projectId?: string;
      launchId?: string;
    }
  ): Promise<PersistentCleanupRule | undefined>;
  save(rule: PersistentCleanupRule): Promise<void>;
};

export type TestPlanRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & { status?: TestPlan["status"] }
  ): Promise<RepositoryPage<PersistentTestPlan>>;
  findById(
    projectId: string,
    id: string,
    forUpdate?: boolean
  ): Promise<PersistentTestPlan | undefined>;
  save(plan: PersistentTestPlan, expectedVersion?: number | null): Promise<void>;
};

export type Milestone = {
  testRail?: {
    sourceProjectId: number;
    milestoneId: number;
    parentId?: number;
    startsAt?: string;
    completedAt?: string;
    digest: string;
  };
  parentId?: string;
  id: string;
  projectId: string;
  name: string;
  status: "open" | "closed";
  createdAt: IsoDateTimeString;
  dueDate?: string;
  description?: string;
};

export type TestRunCase = {
  id: string;
  name: string;
  automationId?: string;
  automationIds?: string[];
  result: "untested" | "passed" | "failed" | "blocked" | "skipped" | "retest";
  comment?: string;
};

export type TestRun = {
  id: string;
  projectId: string;
  name: string;
  status: "open" | "closed";
  createdAt: IsoDateTimeString;
  testPlanId?: string;
  milestoneId?: string;
  cases: TestRunCase[];
  context?: import("./testInventory.js").RunContext;
};

export type TestRunRepository = {
  listRailTargets(
    projectId: string,
    sourceId: string,
    offset: number,
    limit: number
  ): Promise<{ runId: number; testId: number; caseId: number }[]>;
  listRailMilestones(
    projectId: string,
    sourceId: string
  ): Promise<{
    plans: { planId: number; milestoneId: number }[];
    runs: { runId: number; milestoneId: number; currentId?: string }[];
  }>;
  linkRailMilestone(
    projectId: string,
    runId: string,
    milestoneId: string,
    digest: string
  ): Promise<void>;
  listHistory(
    projectId: string,
    runId: string,
    testIds?: number[]
  ): Promise<import("./testInventory.js").ManualResult[]>;
  saveImported(
    run: TestRun,
    results: import("./testInventory.js").ManualResult[],
    create: boolean
  ): Promise<void>;
  listByProject(projectId: string, milestoneId?: string): Promise<TestRun[]>;
  findById(projectId: string, id: string, forUpdate?: boolean): Promise<TestRun | undefined>;
  create(run: TestRun): Promise<void>;
  update(run: TestRun, changedCase?: TestRunCase): Promise<void>;
};

export type MilestoneRepository = {
  listByProject(projectId: string): Promise<Milestone[]>;
  findById(projectId: string, id: string, forUpdate?: boolean): Promise<Milestone | undefined>;
  save(milestone: Milestone): Promise<void>;
};

export type AutomationJobRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & { status?: AutomationJob["status"]; testPlanId?: string }
  ): Promise<RepositoryPage<PersistentAutomationJob>>;
  findById(projectId: string, id: string): Promise<PersistentAutomationJob | undefined>;
  save(job: PersistentAutomationJob): Promise<void>;
};

export type IntegrationDeliveryRepository = {
  listByProject(
    projectId: string,
    query?: RepositoryListQuery & {
      status?: IntegrationDelivery["status"];
      kind?: IntegrationDelivery["kind"];
    }
  ): Promise<RepositoryPage<PersistentIntegrationDelivery>>;
  findById(
    projectId: string,
    id: string,
    options?: { forUpdate?: boolean }
  ): Promise<PersistentIntegrationDelivery | undefined>;
  claimDispatchable(input: {
    limit: number;
    workerId: string;
    claimedAt: IsoDateTimeString;
    leaseExpiresAt: IsoDateTimeString;
    leaseToken: string;
  }): Promise<RepositoryPage<PersistentIntegrationDelivery>>;
  insertOnce?(delivery: PersistentIntegrationDelivery): Promise<boolean>;
  save(delivery: PersistentIntegrationDelivery): Promise<void>;
};

export type DashboardPreferencesRepository = {
  find(projectId: string, userId: string): Promise<DashboardPreferences | undefined>;
  // Undefined signals a stale revision. Only revision zero can create a new row.
  compareAndSet(
    projectId: string,
    userId: string,
    update: DashboardPreferencesUpdate
  ): Promise<DashboardPreferences | undefined>;
};

export type TestHistoryRepositories = {
  railMigration: import("./railMigration.js").RailMigrationRepository;
  testInventory: import("./testInventory.js").TestInventoryRepository;
  dashboardPreferences: DashboardPreferencesRepository;
  caseAuthoring: import("./caseAuthoring.js").CaseAuthoringRepository;
  projects: ProjectRepository;
  launches: LaunchRepository;
  launchResults: LaunchResultRepository;
  uploadJobs: UploadJobRepository;
  uploadSessions: UploadSessionRepository;
  artifacts: ArtifactRepository;
  testCases: TestCaseRepository;
  testCaseHistory: TestCaseHistoryRepository;
  identityCorrectionAudit?: IdentityCorrectionAuditRepository;
  defectMuteAudit: DefectMuteAuditRepository;
  defectDispositions: DefectDispositionRepository;
  securityAudit: SecurityAuditRepository;
  cleanupRules: CleanupRuleRepository;
  testPlans: TestPlanRepository;
  testRuns: TestRunRepository;
  milestones: MilestoneRepository;
  automationJobs: AutomationJobRepository;
  integrationDeliveries: IntegrationDeliveryRepository;
};

export type TestHistoryPersistence = {
  health(): Promise<PersistenceHealth>;
  repositories: TestHistoryRepositories;
  transaction<T>(work: (repositories: TestHistoryRepositories) => Promise<T>): Promise<T>;
  close?(): Promise<void>;
};

export function sanitizePersistentAttemptParameters(
  parameters: AllureParameter[] | undefined
): AllureParameter[] {
  return (parameters ?? []).map((parameter) => {
    if (parameter.mode === "hidden") {
      const copy = { ...parameter };
      delete copy.value;
      return copy;
    }

    if (parameter.mode === "masked" && parameter.value !== undefined) {
      return { ...parameter, value: "***" };
    }

    return { ...parameter };
  });
}
