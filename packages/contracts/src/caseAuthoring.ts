import type { TestCaseProperties } from "./testCases.js";

export type CaseLibraryContent = {
  manualSteps: Array<{ action: string; expected: string }>;
  description?: string;
  precondition?: string;
  expectedResult?: string;
  tags?: string[];
  caseProperties?: TestCaseProperties;
  customFields?: Record<string, string>;
};
export type CaseLibraryItem = {
  testRail?: {
    sourceProjectId: number;
    sourceId: number;
    digest: string;
    isDefault?: boolean;
    fieldIds?: number[];
  };
  id: string;
  projectId: string;
  name: string;
  kind: "step" | "template";
  content: CaseLibraryContent;
  actorId: string;
  updatedAt: string;
  archived: boolean;
};
export type CaseRevisionInfo = {
  id: string;
  projectId: string;
  testCaseId: string;
  actorId: string;
  createdAt: string;
  action: "created" | "edited" | "initial" | "archived" | "restored";
  fields: string[];
};
export type CaseRevision = CaseRevisionInfo & { snapshot: Record<string, unknown> };
