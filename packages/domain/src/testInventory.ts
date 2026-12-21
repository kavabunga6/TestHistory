import type { TestRunCase, TestCaseAuthoring } from "./persistence.js";

type NamedItem = { id: string; projectId: string; name: string; createdAt: string };
export type TestSuite = NamedItem & { caseIds: string[] };
export type ConfigurationGroup = NamedItem & { values: { id: string; name: string }[] };
export type RunConfiguration = { groupId: string; group: string; id: string; name: string };
export type BaselineCase = Omit<TestRunCase, "result" | "comment"> &
  Pick<TestCaseAuthoring, "manualSteps" | "precondition" | "caseProperties" | "caseFiles"> & {
    scenario?: string;
    expectedResult?: string;
    description?: string;
    customFields?: Record<string, string>;
    updatedAt?: string;
  };
export type SuiteBaseline = NamedItem & { suiteId: string; cases: BaselineCase[] };
export type RunContext = {
  testRail?: {
    runId: number;
    sourceProjectId: number;
    planId?: number;
    entryId?: string;
    createdBy?: number;
    completedAt?: string;
    description?: string;
    config?: string;
    configIds?: number[];
    suiteId?: number;
    milestoneId?: number;
    tests: {
      testId: number;
      caseId: number;
      statusId?: number;
      status?: string;
      assignedTo?: number;
    }[];
    digest?: string;
  };
  suiteId?: string;
  baselineId?: string;
  configurations?: RunConfiguration[];
};

export type ResultFile = { id: string; name: string; size: number };
// An external project directory, separate from users with login credentials.
export type RailUser = {
  id: string;
  projectId: string;
  sourceProjectId: number;
  userId: number;
  name: string;
  active: boolean;
  email?: string;
};
export type RailFile = ResultFile & {
  projectId: string;
  runId: string;
  testId: number;
  resultId: number;
  attachmentId: string;
  sha256: string;
};
export type ManualResult = {
  testRail?: import("@testhistory/contracts").TestRailResultSource;
  id: string;
  caseId: string;
  kind: "legacy" | "result" | "comment";
  actorId?: string;
  createdAt?: string;
  result: TestRunCase["result"];
  comment?: string;
  files?: ResultFile[];
};

export type TestInventoryRepository = {
  listRailUsers(projectId: string): Promise<RailUser[]>;
  saveRailUsers(items: RailUser[]): Promise<void>;
  listRailFiles(
    projectId: string,
    runId: string,
    filter?: number[] | { ids: string[] }
  ): Promise<RailFile[]>;
  saveRailFile(file: RailFile, body: Uint8Array): Promise<void>;
  listGroups(projectId: string): Promise<ConfigurationGroup[]>;
  addGroup(value: ConfigurationGroup): Promise<void>;
  listSuites(projectId: string): Promise<TestSuite[]>;
  findSuite(projectId: string, id: string): Promise<TestSuite | undefined>;
  addSuite(value: TestSuite): Promise<void>;
  listBaselines(projectId: string, suiteId: string): Promise<Omit<SuiteBaseline, "cases">[]>;
  findBaseline(projectId: string, id: string): Promise<SuiteBaseline | undefined>;
  addBaseline(value: SuiteBaseline): Promise<void>;
  listResults(
    projectId: string,
    runId: string,
    caseId: string,
    limit: number,
    offset: number
  ): Promise<ManualResult[]>;
  appendResults(
    projectId: string,
    runId: string,
    items: ManualResult[],
    bodies: Map<string, string>
  ): Promise<void>;
  readFile(projectId: string, runId: string, fileId: string): Promise<string | undefined>;
};

export function selectConfigurations(groups: ConfigurationGroup[], ids: string[]) {
  const values = new Map<string, RunConfiguration>();
  for (const group of groups)
    for (const value of group.values)
      values.set(value.id, { ...value, groupId: group.id, group: group.name });
  const result: RunConfiguration[] = [];
  const selected = new Set<string>();
  for (const id of ids) {
    const value = values.get(id);
    if (!value || selected.has(value.groupId)) return undefined;
    selected.add(value.groupId);
    result.push(value);
  }
  return result;
}

// Preserve the last known state of pre-history runs without inventing actors/timestamps.
export function legacyResult(item: TestRunCase): ManualResult[] {
  return item.result === "untested" && !item.comment
    ? []
    : [
        {
          id: "legacy",
          kind: "legacy",
          caseId: item.id,
          result: item.result,
          ...(item.comment ? { comment: item.comment } : {})
        }
      ];
}
