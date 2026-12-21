export type TestRailConnection = {
  deployment: "cloud" | "server";
  baseUrl: string;
  email: string;
  apiKey: string;
};
export type TestRailProject = { id: number; name: string; suiteMode: number; completed: boolean };
export type TestRailIssue = { endpoint: string; reason: string; count: number };
export type TestRailCaseCursor = { suiteId: number; pageOffset: number; skip: number };
export type TestRailImportCounts = { created: number; updated: number; unchanged: number };
export type TestRailProjectBatch = { continuation?: string } & (
  | { stage: "cases"; report: TestRailCaseImportReport }
  | { stage: "authoring"; report: TestRailAuthoringImportReport }
  | { stage: "runs"; report: TestRailRunImportReport }
  | { stage: "details"; report: TestRailDetailsImportReport }
);
export type TestRailImportStage = TestRailProjectBatch["stage"];
export type TestRailField = {
  id: string;
  projectId: string;
  sourceProjectId: number;
  fieldId: number;
  key?: string;
  label: string;
  systemName: string;
  typeId: number;
  required: boolean;
  description?: string;
  defaultValue?: string;
  options?: { id: number; label: string }[];
  templateIds?: number[];
};
export type TestRailCaseAuthoring = {
  template?: { id: string; templateId: number; name: string };
  sharedSteps: {
    id: string;
    sharedStepId: number;
    name: string;
    stepIndex: number;
    count: number;
  }[];
  fields: { id: string; fieldId: number; key: string; optionIds?: number[] }[];
};
export type TestRailAuthoringImportReport = {
  omitted?: number;
  mode: "preview" | "apply";
  status: "complete" | "partial";
  processed: number;
  fields: TestRailImportCounts;
  templates: TestRailImportCounts;
  sharedSteps: TestRailImportCounts;
  cases: TestRailImportCounts;
  missingCases: number;
  conflicts: number;
  failed: number;
  skipped: number;
  nextOffset?: number;
  nextCursor?: TestRailCaseCursor;
  issues: {
    fieldId?: number;
    caseId?: number;
    templateId?: number;
    sharedStepId?: number;
    reason: string;
    kind?: "error";
  }[];
};
export type TestRailDetailsImportReport = {
  omitted?: number;
  mode: "preview" | "apply";
  status: "complete" | "partial";
  processed: number;
  milestones: TestRailImportCounts;
  users: TestRailImportCounts;
  files: TestRailImportCounts;
  linkedPlans: number;
  linkedRuns: number;
  unlinked: number;
  conflicts: number;
  failed: number;
  skipped: number;
  issues: {
    milestoneId?: number;
    userId?: number;
    planId?: number;
    runId?: number;
    testId?: number;
    resultId?: number;
    reason: string;
    kind?: "error";
  }[];
  nextOffset?: number;
};
export type TestRailRunImportReport = {
  omitted?: number;
  nextCursor?: {
    phase: "plans" | "runs" | "active";
    pageOffset: number;
    skip: number;
    seenActive: boolean;
  };
  mode: "preview" | "apply";
  status: "complete" | "partial";
  processed: number;
  plans: TestRailImportCounts;
  runs: TestRailImportCounts;
  results: TestRailImportCounts;
  missingCases: number;
  conflicts: number;
  failed: number;
  skipped: number;
  issues: { planId?: number; runId?: number; caseId?: number; reason: string; kind?: "error" }[];
  nextOffset?: number;
};
export type TestRailResultSource = {
  createdByName?: string;
  assignedToName?: string;
  resultId: number;
  testId: number;
  statusId?: number;
  status?: string;
  version?: string;
  elapsed?: string;
  defects?: string;
  assignedTo?: number;
  steps?: {
    content?: string;
    expected?: string;
    actual?: string;
    statusId?: number;
    additionalInfo?: string;
    refs?: string;
  }[];
};
export type TestRailCaseImportReport = {
  omitted?: number;
  mode: "preview" | "apply";
  status: "complete" | "partial";
  processed: number;
  created: number;
  updated: number;
  unchanged: number;
  conflicts: number;
  failed: number;
  skipped: number;
  files: number;
  folders?: number;
  issues: { caseId?: number; reason: string; kind?: "error" }[];
  nextOffset?: number;
  nextCursor?: TestRailCaseCursor;
};
export type TestRailReport = {
  project: TestRailProject;
  deployment: TestRailConnection["deployment"];
  detailed: boolean;
  status: "partial" | "complete";
  requests: number;
  counts: Record<string, number>;
  skipped: string[];
  issues: TestRailIssue[];
  findings: Record<string, number>;
  statuses: { id: number; name: string; results: number }[];
  fields: { scope: "case" | "result"; name: string; typeId: number }[];
};
