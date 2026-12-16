import type { CaseLibraryItem, CaseRevision, CaseRevisionInfo } from "@testhistory/contracts";
export type {
  CaseLibraryItem,
  CaseLibraryContent,
  CaseRevision,
  CaseRevisionInfo
} from "@testhistory/contracts";

export type CaseAuthoringRepository = {
  listLibrary(projectId: string): Promise<CaseLibraryItem[]>;
  saveLibrary(item: CaseLibraryItem): Promise<void>;
  hasRevisions(projectId: string, caseId: string): Promise<boolean>;
  listRevisions(projectId: string, caseId: string): Promise<CaseRevisionInfo[]>;
  getRevision(projectId: string, caseId: string, id: string): Promise<CaseRevision | undefined>;
  appendRevisions(items: CaseRevision[]): Promise<void>;
};
