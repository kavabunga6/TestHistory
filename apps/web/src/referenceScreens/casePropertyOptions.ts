import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseFieldsText } from "../i18n/caseFieldsText.js";
import { commonText } from "../i18n/commonText.js";
import type { CaseProperties } from "../m1WorkspaceTypes.js";

type Labels<K extends keyof CaseProperties> = Record<Extract<CaseProperties[K], string>, string>;

export const templateLabels: Labels<"template"> = {
  steps: caseFieldsText.stepsWithExpectedResults,
  checklist: caseCommonText.checklist,
  text: caseCommonText.textScenario
};

export const priorityLabels: Labels<"priority"> = {
  low: caseFieldsText.low,
  medium: caseFieldsText.medium,
  high: caseFieldsText.high,
  critical: caseFieldsText.critical
};

export const automationStatusLabels: Labels<"automationStatus"> = {
  evaluate: caseFieldsText.underEvaluation,
  planned: caseFieldsText.planned,
  in_progress: commonText.inProgress,
  automated: caseFieldsText.automated,
  not_planned: caseFieldsText.notPlanned
};

export const casePropertyLabels = {
  section: commonText.section,
  template: caseFieldsText.template,
  type: commonText.testType,
  priority: commonText.priority,
  assignee: commonText.assignee,
  estimate: caseFieldsText.timeEstimate,
  references: caseFieldsText.linksAndIssues,
  automationType: commonText.automationType,
  automationStatus: commonText.automationStatus
} satisfies Record<keyof CaseProperties, string>;
