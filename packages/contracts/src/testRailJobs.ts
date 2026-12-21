import type {
  TestRailConnection,
  TestRailImportCounts,
  TestRailImportStage,
  TestRailProjectBatch
} from "./testRail.js";

export type TestRailAsset = {
  id: string;
  projectId: string;
  sourceId: string;
  kind: string;
  sourceKey: string;
  ownerId?: string;
  data: Record<string, unknown>;
  digest: string;
  size?: number;
  name?: string;
};

export type TestRailExtrasCursor =
  | { phase: "catalogs"; caseIds: number[]; sectionIds: number[]; index: number; master?: string }
  | { phase: "changes" | "sections"; caseIds: number[]; sectionIds: number[]; index: number }
  | { phase: "runs"; index: number };

type RailIssue = {
  reason: string;
  caseId?: number;
  suiteId?: number;
  sectionId?: number;
  fieldId?: number;
  planId?: number;
  groupId?: number;
  runId?: number;
  testId?: number;
  resultId?: number;
  templateId?: number;
  sharedStepId?: number;
  milestoneId?: number;
  userId?: number;
};

export type TestRailExtrasReport = {
  omitted?: number;
  mode: "preview" | "apply";
  status: "complete" | "partial";
  processed: number;
  suites: TestRailImportCounts;
  baselines: TestRailImportCounts;
  configurations: TestRailImportCounts;
  caseTypes: TestRailImportCounts;
  priorities: TestRailImportCounts;
  statuses: TestRailImportCounts;
  resultFields: TestRailImportCounts;
  changes: TestRailImportCounts;
  planEntries: TestRailImportCounts;
  files: TestRailImportCounts;
  sections: TestRailImportCounts;
  caseMetadata: TestRailImportCounts;
  resultValues: TestRailImportCounts;
  runMetadata: TestRailImportCounts;
  conflicts: number;
  failed: number;
  skipped: number;
  issues: (RailIssue & { kind?: "error" })[];
  nextOffset?: number;
};
export type TestRailJobStage = TestRailImportStage | "extras";
export type TestRailJobIssue = RailIssue & {
  stage: TestRailJobStage;
  batch: number;
  kind?: "error" | "notice" | "event";
};
type JobReport<T> = T & { noticeCount?: number };
export type TestRailJob = {
  id: string;
  projectId: string;
  sourceProjectId: number;
  deployment: TestRailConnection["deployment"];
  mode: "preview" | "apply";
  stages: TestRailJobStage[];
  stage: TestRailJobStage;
  estimates?: Partial<Record<TestRailJobStage, number>>;
  status: "running" | "paused" | "failed" | "completed" | "partial";
  createdAt: string;
  updatedAt: string;
  batches: number;
  reports: {
    [K in TestRailImportStage]?: JobReport<Extract<TestRailProjectBatch, { stage: K }>["report"]>;
  } & { extras?: JobReport<TestRailExtrasReport> };
  log: TestRailJobIssue[];
  omitted: number;
  reason?: string;
  needsConnection?: boolean;
  pauseRequested?: boolean;
};
