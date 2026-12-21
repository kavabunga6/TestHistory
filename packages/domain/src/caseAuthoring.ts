import type {
  CaseLibraryItem,
  CaseRevision,
  CaseRevisionInfo,
  TestRailField
} from "@testhistory/contracts";
import type { PersistentTestCase } from "./persistence.js";
export type {
  CaseLibraryItem,
  CaseLibraryContent,
  CaseRevision,
  CaseRevisionInfo
} from "@testhistory/contracts";

export type CaseCoverageMetadata = Partial<
  Pick<
    PersistentTestCase,
    | "name"
    | "allureId"
    | "fullName"
    | "layer"
    | "members"
    | "tags"
    | "testKeys"
    | "issues"
    | "links"
    | "workflowStatus"
    | "automationId"
    | "automationIds"
    | "customFields"
    | "caseProperties"
  >
>;

export type CaseCoverageChange = {
  testCaseId: string;
  date: string;
  current: boolean;
  linked: boolean;
  metadata?: CaseCoverageMetadata;
};

export type CaseAuthoringRepository = {
  listFolderSets(projectId: string): Promise<{ sourceId: string; paths: string[] }[]>;
  saveFolderSet(projectId: string, sourceId: string, paths: string[]): Promise<void>;
  listRailFields(projectId: string): Promise<TestRailField[]>;
  saveRailFields(items: TestRailField[]): Promise<void>;
  listLibrary(projectId: string): Promise<CaseLibraryItem[]>;
  // Null inserts only. A supplied timestamp must match the existing item.
  saveLibrary(item: CaseLibraryItem, expectedUpdatedAt?: string | null): Promise<void>;
  hasRevisions(projectId: string, caseId: string): Promise<boolean>;
  // Last snapshot per manual case and UTC day, ascending within each case.
  // Snapshots before the window are folded into the first day.
  listCoverageChanges(
    projectId: string,
    since: string,
    fields?: (keyof CaseCoverageMetadata)[]
  ): Promise<CaseCoverageChange[]>;
  listRevisions(projectId: string, caseId: string): Promise<CaseRevisionInfo[]>;
  getRevision(projectId: string, caseId: string, id: string): Promise<CaseRevision | undefined>;
  appendRevisions(items: CaseRevision[]): Promise<void>;
};
