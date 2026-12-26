import { commonText } from "../i18n/commonText.js";
import { importReportText } from "../i18n/importReportText.js";
import { locale } from "../i18n/language.js";
import { testRailText } from "../i18n/testRailText.js";
import { useState } from "react";
import type {
  TestRailAuthoringImportReport as AuthoringReport,
  TestRailCaseImportReport as CaseReport,
  TestRailDetailsImportReport as DetailsReport,
  TestRailRunImportReport as RunReport,
  TestRailExtrasReport,
  TestRailImportCounts,
  TestRailJobStage,
  TestRailJobIssue
} from "@testhistory/contracts";

type GroupedReport = RunReport | DetailsReport | AuthoringReport;
export type ImportReport = CaseReport | GroupedReport;
export type ImportIssue = Omit<TestRailJobIssue, "stage" | "batch"> & {
  stage?: TestRailJobStage;
  batch?: number;
};

export const stageNames: Record<TestRailJobStage, string> = {
  cases: importReportText.testCasesFoldersStepsAttachments,
  authoring: importReportText.customFieldsTemplatesSharedSteps,
  runs: importReportText.plansTestRunsResultHistory,
  details: importReportText.milestonesUsersResultAttachments,
  extras: importReportText.suitesConfigurationsReferenceDataResult
};

const caseCounts = {
  processed: importReportText.testCasesChecked,
  created: testRailText.created,
  updated: testRailText.updated,
  unchanged: testRailText.unchanged,
  conflicts: importReportText.conflicts,
  failed: commonText.errors,
  skipped: commonText.skippedCount,
  files: commonText.attachments
};
export function groups(
  report: GroupedReport | TestRailExtrasReport,
  caseLabel = commonText.cases
): Record<string, TestRailImportCounts> {
  if ("suites" in report)
    return {
      [commonText.suites]: report.suites,
      [commonText.baselines]: report.baselines,
      [commonText.sections]: report.sections,
      [commonText.testRunGroups]: report.planEntries,
      [commonText.configurations]: report.configurations,
      [commonText.testCaseTypes]: report.caseTypes,
      [commonText.priorities]: report.priorities,
      [commonText.statuses]: report.statuses,
      [commonText.resultFields]: report.resultFields,
      [commonText.resultFieldValues]: report.resultValues,
      [commonText.testCaseProperties]: report.caseMetadata,
      [importReportText.testRunProperties]: report.runMetadata,
      [commonText.testCaseRevisionHistory]: report.changes,
      [commonText.additionalAttachments]: report.files
    };
  if ("sharedSteps" in report)
    return {
      [commonText.fields]: report.fields,
      [commonText.templates]: report.templates,
      [testRailText.sharedSteps]: report.sharedSteps,
      [caseLabel]: report.cases
    };
  return "milestones" in report
    ? {
        [commonText.milestones]: report.milestones,
        [commonText.users]: report.users,
        [importReportText.resultAttachments]: report.files
      }
    : {
        [commonText.testPlans]: report.plans,
        [commonText.runs]: report.runs,
        [testRailText.resultRecords]: report.results
      };
}
export const issues: Record<string, string> = {
  paused: importReportText.userPausedJob,
  interrupted: importReportText.jobWasInterruptedConnectionDetails,
  recovered: importReportText.serverAutomaticallyResumedJobFrom,
  access_revoked: importReportText.projectAccessChangedCheckImport,
  connection_unavailable: importReportText.couldntDecryptOrVerifySaved,
  source_changed: importReportText.contentsTestrailProjectHaveChanged,
  invalid_history: importReportText.couldntParseTestCaseRevision,
  invalid_suite: importReportText.checkSuiteSettingsTestrail,
  invalid_configuration: importReportText.checkConfigurationsTestrail,
  missing_suite: importReportText.linkedSuiteNotFound,
  missing_configuration: importReportText.linkedConfigurationNotFound,
  "http-401": importReportText.checkTestrailUsernameApiKey,
  local_changes: importReportText.thereAreLocalChanges,
  invalid_case: importReportText.checkTestCaseFieldsTestrail,
  invalid_field: importReportText.checkFieldSettingsTestrail,
  catalog_changed: importReportText.referenceDataChangedDuringImport,
  authoring_unavailable: importReportText.testrailVersionOrPermissionsPrevent,
  invalid_field_value: importReportText.checkFieldValueTestrail,
  unsupported_field: importReportText.fieldTypeIsntSupported,
  invalid_template: importReportText.checkTemplateTestrail,
  invalid_shared_step: importReportText.checkSharedStepTestrail,
  missing_template: importReportText.testCaseTemplateNotFound,
  missing_field: importReportText.testCaseFieldNotFound,
  missing_shared_step: importReportText.sharedStepNotFound,
  scenario_changed: importReportText.scenarioChangedReimportTestCases,
  ambiguous_step: importReportText.couldntDetermineExactlyWhereShared,
  field_limit: importReportText.fieldCountLimitExceeded,
  unsupported_steps: importReportText.sharedStepsAreUnavailableCheck,
  invalid_section: importReportText.testCaseSectionNotFound,
  shared_step_unavailable: importReportText.couldntRetrieveSharedStep,
  save_failed: importReportText.couldntSaveDataRetryImport,
  deleted: importReportText.testCaseWasDeletedTestrail,
  duplicate: importReportText.duplicateIdSource,
  project_mismatch: importReportText.recordBelongsDifferentProject,
  missing_case: importReportText.testCaseHasntBeenImported,
  no_linked_cases: importReportText.noLinkedTestCasesMigrate,
  source_removed: importReportText.previouslyImportedDataMissingFrom,
  unsupported_status: importReportText.noVerdictMatchesTestrailStatus,
  custom_status: importReportText.testrailStatusSavedLocalVerdict,
  active_filter: importReportText.versionTestrailServerDoesntSupport,
  invalid_run: importReportText.checkTestsOtherDetailsTest,
  invalid_result: importReportText.checkResultDetailsTestrail,
  invalid_plan: importReportText.checkContentsDetailsTestPlan,
  invalid_user: importReportText.checkUserDetailsTestrail,
  invalid_milestone: importReportText.checkMilestoneDetailsHierarchyTestrail,
  missing_milestone: importReportText.linkedMilestoneNotFound,
  missing_result: importReportText.couldntDetermineWhichResultAttachment,
  attachments_skipped: importReportText.oneFileFailedDownloadSo,
  unsupported_users: importReportText.userDirectoryUnavailableCheckTestrail,
  unsupported_attachments: importReportText.resultAttachmentsAreUnavailableCheck,
  "attachment-conflict": importReportText.attachmentAlreadyLinkedAnotherRecord,
  import_limit: importReportText.importSizeLimitExceeded,
  "invalid-folder": importReportText.checkSectionNamesHierarchy,
  "folder-too-long": importReportText.folderPathExceeds200Characters,
  "invalid-step": importReportText.checkScenarioStepsAreFilled,
  "missing-shared-step": importReportText.couldntExpandSharedStep,
  "scenario-too-long": importReportText.scenarioExceedsStepCountOr,
  "invalid-attachment": importReportText.checkTheAttachmentDetails,
  "missing-attachment": importReportText.stepAttachmentMissingFromFile,
  "attachment-size": importReportText.attachmentSizeDiffersFromReported,
  "attachment-limit": importReportText.addUp10AttachmentsLimit,
  "request-limit": importReportText.testrailRequestLimitExceeded,
  "row-limit": importReportText.testrailRecordLimitExceeded,
  "oversized-page": importReportText.testrailResponseTooLarge,
  "invalid-response": importReportText.checkFormatTestrailResponse,
  "http-403": importReportText.youDontHaveAccessData,
  "http-404": importReportText.recordNotFoundTestrail,
  "http-429": importReportText.testrailsRequestRateLimitWas,
  pagination: importReportText.testrailReturnedPagesOutSequence,
  deadline: importReportText.processingTimedOutTryAgain,
  timeout: importReportText.timedOutWaitingResponseFrom,
  connection: importReportText.checkConnectionTestrailApi
};

export function GroupedCounts({ report }: { report: GroupedReport }) {
  const preview = report.mode === "preview";
  const details = "milestones" in report;
  const authoring = "sharedSteps" in report;
  const counts: Record<string, number> = {
    ...(details
      ? {
          [preview ? importReportText.plansToLink : importReportText.plansLinked]:
            report.linkedPlans,
          [preview ? importReportText.testRunsToLink : importReportText.testRunsLinked]:
            report.linkedRuns,
          [importReportText.unlinked]: report.unlinked
        }
      : { [importReportText.unlinkedTestCases]: report.missingCases }),
    [importReportText.conflicts]: report.conflicts,
    [commonText.errors]: report.failed,
    [commonText.skippedCount]: report.skipped
  };
  return (
    <>
      <div className={authoring ? "rail-run-totals rail-authoring-totals" : "rail-run-totals"}>
        {Object.entries(groups(report)).map(([title, changes]) => (
          <div key={title}>
            <strong>{title}</strong>
            <dl aria-label={title}>
              <div>
                <dt>{preview ? importReportText.toCreate : testRailText.created}</dt>
                <dd>{changes.created.toLocaleString(locale)}</dd>
              </div>
              <div>
                <dt>{preview ? importReportText.toUpdate : testRailText.updated}</dt>
                <dd>{changes.updated.toLocaleString(locale)}</dd>
              </div>
              <div>
                <dt>{testRailText.unchanged}</dt>
                <dd>{changes.unchanged.toLocaleString(locale)}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
      <dl className={details ? "rail-detail-issues" : "rail-run-issues"}>
        {Object.entries(counts).map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count.toLocaleString(locale)}</dd>
          </div>
        ))}
      </dl>
      {details && report.unlinked > 0 && <p>{importReportText.makeSureAllPlansTest}</p>}
      {!details && report.missingCases > 0 && (
        <p>
          {!authoring && importReportText.testsWithoutLinkedTestCase + " "}
          {importReportText.importMissingTestCasesFrom}
        </p>
      )}
    </>
  );
}

export function CaseCounts({ report }: { report: CaseReport }) {
  const preview = report.mode === "preview";
  const labels = preview
    ? { ...caseCounts, created: importReportText.toCreate, updated: importReportText.toUpdate }
    : caseCounts;
  return (
    <dl>
      {(Object.keys(labels) as (keyof typeof caseCounts)[]).map((key) => (
        <div key={key}>
          <dt>{labels[key]}</dt>
          <dd>{report[key].toLocaleString(locale)}</dd>
        </div>
      ))}
      <div>
        <dt>{preview ? testRailText.foldersToUpdate : testRailText.foldersUpdated}</dt>
        <dd>{(report.folders ?? 0).toLocaleString(locale)}</dd>
      </div>
    </dl>
  );
}

function issueLabel({
  planId,
  runId,
  caseId,
  userId,
  milestoneId,
  testId,
  resultId,
  fieldId,
  templateId,
  sharedStepId,
  suiteId,
  sectionId,
  groupId
}: ImportIssue) {
  const parts = [];
  if (suiteId) parts.push(importReportText.suite + suiteId);
  if (sectionId) parts.push(importReportText.section + sectionId);
  if (groupId) parts.push(importReportText.configurationGroup + groupId);
  if (fieldId) parts.push(importReportText.field + fieldId);
  if (templateId) parts.push(importReportText.template + templateId);
  if (sharedStepId) parts.push(importReportText.sharedStep + sharedStepId);
  if (userId) parts.push(importReportText.user + userId);
  if (milestoneId) parts.push(importReportText.milestone + milestoneId);
  if (planId) parts.push(importReportText.plan + planId);
  if (runId) parts.push(importReportText.testRun + runId);
  if (caseId) parts.push("C" + caseId);
  if (testId) parts.push("T" + testId);
  if (resultId) parts.push(commonText.resultNumber + resultId);
  return parts.length ? <strong>{parts.join(" · ")} · </strong> : null;
}

export function issueMessage(reason: string, details: boolean) {
  if (details && reason === "attachment-size")
    return importReportText.attachmentSizeDiffersFromReportedLabel;
  if (details && reason === "attachment-limit") return importReportText.numberOrTotalSizeResult;
  return Object.hasOwn(issues, reason)
    ? issues[reason]
    : importReportText.couldntProcessDataCheckAccess;
}

const pageSize = 25;

export function IssueList({
  items,
  stage,
  toggleId
}: {
  items: ImportIssue[];
  stage?: TestRailJobStage;
  toggleId?: string;
}) {
  const [limit, setLimit] = useState(pageSize);
  if (!items.length) return null;
  return (
    <>
      <ul
        className="rail-issues"
        aria-labelledby={toggleId}
        aria-label={
          stage && !toggleId ? importReportText.warnings + " " + stageNames[stage] : undefined
        }
        tabIndex={items.length > 1 ? 0 : undefined}
      >
        {items.slice(0, limit).map((issue, i) => (
          <li key={i}>
            {issueLabel(issue)}
            {issueMessage(issue.reason, (stage ?? issue.stage) === "details")}
            <p>
              {!stage && issue.stage && <>{stageNames[issue.stage]} · </>}
              {issue.batch !== undefined && (
                <>
                  {importReportText.batch} {issue.batch} ·{" "}
                </>
              )}
              <code>{issue.reason}</code>
            </p>
          </li>
        ))}
      </ul>
      {limit < items.length && (
        <button
          type="button"
          className={toggleId ? "rail-scope-toggle" : "project-settings__button"}
          onClick={() => setLimit((current) => current + pageSize)}
        >
          {commonText.showMore} {Math.min(pageSize, items.length - limit)}
        </button>
      )}
    </>
  );
}

export function hasChanges(report: ImportReport | TestRailExtrasReport) {
  if ("created" in report) return report.created + report.updated + (report.folders ?? 0) > 0;
  if ("linkedPlans" in report && (report.linkedPlans || report.linkedRuns)) return true;
  return Object.values(groups(report)).some((group) => group.created > 0 || group.updated > 0);
}
