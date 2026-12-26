import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { migrationText } from "../i18n/migrationText.js";
import { testRailText } from "../i18n/testRailText.js";
import { useId } from "react";
import type {
  TestRailImportCounts,
  TestRailJobStage as JobStage,
  TestRailJob,
  TestRailExtrasReport,
  TestRailJobIssue
} from "@testhistory/contracts";
import { stageIssueGroups, StageStatus } from "./TestRailStageIssues.js";
import { Badge } from "./ProjectSettingsReferenceCommon.js";
import {
  CaseCounts,
  GroupedCounts,
  groups,
  hasChanges,
  stageNames,
  type ImportReport
} from "./TestRailAnalyzerImport.js";

export const jobStages: JobStage[] = ["cases", "authoring", "runs", "details", "extras"];
type Report = ImportReport | TestRailExtrasReport;

export function StageSelector({
  stages,
  disabled,
  onSelect
}: {
  stages: readonly JobStage[];
  disabled: boolean;
  onSelect: (items: JobStage[]) => void;
}) {
  const dependsOnCases =
    !stages.includes("cases") && (stages.includes("authoring") || stages.includes("runs"));
  const dependsOnRuns = stages.includes("details") && !stages.includes("runs");
  const all = stages.length === jobStages.length;
  return (
    <fieldset disabled={disabled} className="rail-stages">
      <legend>{migrationText.dataToImport}</legend>
      <div className="rail-stage-heading">
        <strong>{migrationText.dataToImport}</strong>
        <button
          type="button"
          className="rail-scope-toggle"
          onClick={() => onSelect(all ? [] : jobStages)}
        >
          {all ? commonText.deselect : migrationText.selectAll}
        </button>
      </div>
      <div className="rail-stage-options">
        {jobStages.map((stage) => (
          <label key={stage} className="rail-check">
            <input
              name="stages"
              type="checkbox"
              value={stage}
              checked={stages.includes(stage)}
              onChange={(event) =>
                onSelect(
                  jobStages.filter((key) =>
                    key === stage ? event.target.checked : stages.includes(key)
                  )
                )
              }
            />
            <span>{stageNames[stage]}</span>
          </label>
        ))}
      </div>
      {!stages.length && <p role="alert">{migrationText.selectLeastOneSectionImport}</p>}
      {dependsOnCases && <p>{migrationText.fieldsTemplatesSharedStepsTest}</p>}
      {dependsOnRuns && <p>{migrationText.resultAttachmentsWillOnlyBe}</p>}
      {stages.includes("details") && <p>{migrationText.usersWillAppearDirectoryWithout}</p>}
      {stages.includes("extras") && <p>{migrationText.revisionHistoryAdditionalFilesWill}</p>}
    </fieldset>
  );
}
type Reports = TestRailJob["reports"];
export type ProjectProgress = {
  mode: ImportReport["mode"];
  stage: JobStage;
  stages: readonly JobStage[];
  reports: Reports;
  batches?: number;
  estimates?: Partial<Record<JobStage, number>>;
};

// Cases and independent plans/runs are windowed. The authoring and details
// stages also process their catalogs once, even when their first window is empty.
export function projectUnits(report: Report) {
  const total = (item: TestRailImportCounts) => item.created + item.updated + item.unchanged;
  if ("sharedSteps" in report)
    return (
      report.processed + total(report.fields) + total(report.templates) + total(report.sharedSteps)
    );
  if ("milestones" in report)
    return report.processed + total(report.users) + total(report.milestones);
  return report.processed;
}

export function previewEstimates(progress: ProjectProgress) {
  if (progress.mode === "apply") return progress.estimates;
  const estimates: Partial<Record<JobStage, number>> = {};
  for (const key of progress.stages) {
    const report = progress.reports[key];
    if (report && report.nextOffset === undefined) estimates[key] = projectUnits(report);
  }
  return estimates;
}

function countText(progress: ProjectProgress, stage: JobStage) {
  const report = progress.reports[stage];
  const current = report ? projectUnits(report) : 0;
  const estimate = progress.estimates?.[stage];
  const n = current.toLocaleString(locale);
  if (
    estimate &&
    (current === estimate || (current < estimate && (!report || report.nextOffset !== undefined)))
  )
    return n + (" " + commonText.of + " ") + estimate.toLocaleString(locale);
  return report ? n : undefined;
}

export function projectStatus(progress: ProjectProgress) {
  const { stage, stages } = progress;
  const count = countText(progress, stage);
  return (
    migrationText.stage +
    " " +
    (stages.indexOf(stage) + 1) +
    (" " + commonText.of + " ") +
    stages.length +
    " · " +
    stageNames[stage] +
    (count ? " " + migrationText.processedSuffix + count + ")" : "")
  );
}

function Totals({ reports, preview }: { reports: Reports; preview: boolean }) {
  const rows: [string, TestRailImportCounts][] = [];
  for (const key of jobStages) {
    const report = reports[key];
    if (!report) continue;
    if ("created" in report) rows.push([commonText.cases, report]);
    else
      rows.push(
        ...Object.entries(
          groups(report, key === "authoring" ? migrationText.testCaseLinksLibraryItems : undefined)
        )
      );
  }
  if (!rows.length) return null;
  const labels = {
    created: preview ? commonText.create : testRailText.created,
    updated: preview ? commonText.refresh : testRailText.updated,
    unchanged: testRailText.unchanged
  };
  return (
    <table className="rail-project-table" aria-label={migrationText.projectDataSummary}>
      <thead>
        <tr>
          <th scope="col">{migrationText.data}</th>
          {Object.values(labels).map((label) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, counts]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            {(["created", "updated", "unchanged"] as const).map((key) => (
              <td key={key}>
                <span aria-hidden="true">{labels[key]}</span>
                {counts[key].toLocaleString(locale)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type StageResult = { stage: JobStage; groups: ReturnType<typeof stageIssueGroups> };

function StageProgress({
  progress,
  results,
  loading,
  interrupted,
  onRetry
}: {
  progress: ProjectProgress;
  results: StageResult[];
  loading: boolean;
  interrupted: boolean;
  onRetry: (stages: JobStage[]) => void;
}) {
  const { stages, reports, mode } = progress;
  const listId = useId();
  const preview = mode === "preview";
  return (
    <ol className="rail-progress" aria-label={migrationText.migrationProgress}>
      {results.map(({ stage, groups }, index) => {
        const report = reports[stage];
        const count = countText(progress, stage);
        const pending = !report || report.nextOffset !== undefined;
        const problem = groups.length > 0;
        let state: string | undefined;
        if (pending && stage !== progress.stage) state = commonText.pending;
        else if (pending) state = interrupted ? migrationText.stopped : commonText.inProgress;
        else if (!problem) state = preview ? commonText.verified : commonText.completed;
        const retry = !preview && !loading && !interrupted && !pending && problem;
        return (
          <li key={stage}>
            <span id={listId + stage}>{stageNames[stage]}</span>
            <span className="rail-progress-count">
              {count ? migrationText.processedLabel + count + ")" : "—"}
            </span>
            <StageStatus stage={stage} labelId={listId + stage} groups={groups} status={state} />
            {retry && (
              <button
                className="project-settings__button"
                type="button"
                title={migrationText.retryStageAllSubsequentSelected}
                onClick={() => onRetry(stages.slice(index))}
              >
                {migrationText.retryImport}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function ProjectSummary({
  progress,
  journal = [],
  loading,
  interrupted,
  onApply,
  onRetry
}: {
  progress: ProjectProgress;
  loading: boolean;
  interrupted: boolean;
  journal?: TestRailJobIssue[];
  onApply: () => void;
  onRetry: (stages: JobStage[]) => void;
}) {
  const { reports, mode, stages } = progress;
  const { cases, details } = reports;
  const results = stages.map((stage) => ({
    stage,
    groups: stageIssueGroups(stage, reports[stage], journal, progress.batches)
  }));
  const preview = mode === "preview";
  const complete =
    stages.every((key) => reports[key] && reports[key]!.nextOffset === undefined) &&
    !interrupted &&
    !loading;
  const partial = results.some(({ groups }) => groups.length);
  const changes = Object.values(reports).some(hasChanges);
  const single = stages.length === 1 ? reports[stages[0]!] : undefined;
  return (
    <section className="rail-report" aria-label={migrationText.projectImportResults}>
      <div className="rail-row">
        <strong>
          {preview ? migrationText.projectImportPreview : migrationText.projectImport}
        </strong>
        {!loading && (
          <span role="status">
            <Badge tone={partial || !complete ? "amber" : "green"}>
              {!complete
                ? migrationText.interruptedStatus
                : partial
                  ? migrationText.hasWarnings
                  : commonText.ready}
            </Badge>
          </span>
        )}
      </div>
      <StageProgress
        progress={progress}
        results={results}
        loading={loading}
        interrupted={interrupted}
        onRetry={onRetry}
      />
      {preview && complete && partial && (
        <div className="rail-row rail-preview-retry">
          <p>{migrationText.newPreviewWillCheckAll}</p>
          <button
            type="button"
            className="project-settings__button"
            onClick={() => onRetry(stages.slice())}
          >
            {migrationText.retryPreview}
          </button>
        </div>
      )}
      {!preview && !loading && partial && !interrupted && (
        <p>{migrationText.retryWillStartSelectedStage}</p>
      )}
      {single && !("suites" in single) ? (
        "created" in single ? (
          <CaseCounts report={single} />
        ) : (
          <GroupedCounts report={single} />
        )
      ) : (
        <Totals reports={reports} preview={preview} />
      )}
      {cases && !single && (
        <p>
          {preview ? testRailText.foldersToUpdate : testRailText.foldersUpdated} (
          {cases.folders ?? 0}
          {migrationText.testCaseAttachments}
          {cases.files}).
        </p>
      )}
      {details && !single && (
        <p>
          {preview ? migrationText.toLinkToMilestones : migrationText.linkedToMilestones}{" "}
          {migrationText.plans} {details.linkedPlans}
          {migrationText.testRuns} {details.linkedRuns}.
        </p>
      )}
      {interrupted && (
        <p>
          {migrationText.stoppedAtStage}
          {stageNames[progress.stage]}
          {migrationText.onlyDataFromBatchesReceived}
        </p>
      )}
      {preview && complete && !partial && !changes && (
        <p>
          {stages.length === jobStages.length
            ? migrationText.allProjectDataAlreadyBeen
            : migrationText.allSelectedDataAlreadyBeen}
        </p>
      )}
      {preview && complete && changes && (
        <>
          <p>{migrationText.onceYouConfirmTesthistoryWill}</p>
          <div className="rail-row">
            <button
              type="button"
              className="project-settings__button project-settings__button--primary"
              onClick={onApply}
            >
              {migrationText.importProject}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
