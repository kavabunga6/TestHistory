import { uiExamples, uiTerms } from "../i18n/interfaceTerms.js";
import { analyzerText } from "../i18n/analyzerText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { testRailText } from "../i18n/testRailText.js";
import { useEffect, useRef, useState } from "react";
import { ClipboardList, Download, ChevronDown } from "lucide-react";
import type {
  TestRailConnection,
  TestRailProject,
  TestRailReport,
  TestRailJobStage as Stage
} from "@testhistory/contracts";
import { requestJson } from "../apiHttp.js";
import { toUserErrorMessage, UserFacingRequestError } from "../userFacingErrors.js";
import { Badge, PanelTitle } from "./ProjectSettingsReferenceCommon.js";
import { TestRailFields } from "./TestRailFields.js";
import { useTestRailActor, useTestRailMigrationLog } from "./TestRailMigrationLog.js";
import { TestRailDirectory } from "./TestRailDirectory.js";
import { jobStages, StageSelector, previewEstimates } from "./TestRailProjectImport.js";
import { JobPanel, TestRailEncryptionRequired, useTestRailJobs } from "./TestRailJobs.js";
import { TestRailArchive } from "./TestRailArchive.js";
import { downloadReport } from "./TestRailDownload.js";
import "./TestRailAnalyzer.css";

const labels: Record<string, string> = {
  suites: commonText.suites,
  baselines: commonText.baselines,
  sections: commonText.sections,
  cases: commonText.cases,
  deletedCases: analyzerText.deletedTestCases,
  shared_steps: testRailText.sharedSteps,
  templates: commonText.templates,
  case_types: commonText.testCaseTypes,
  priorities: commonText.priorities,
  users: commonText.users,
  milestones: commonText.milestones,
  plans: analyzerText.plans,
  planEntries: commonText.testRunGroups,
  runs: commonText.allTestRuns,
  standaloneRuns: analyzerText.standaloneTestRuns,
  closedRuns: commonText.completedFilter,
  configurationGroups: analyzerText.configurationGroups,
  configurations: commonText.configurations,
  tests: analyzerText.tests,
  results: testRailText.resultRecords,
  repeatResults: analyzerText.repeatVerdicts,
  notes: analyzerText.recordsWithoutAVerdict,
  changes: analyzerText.testCaseChanges,
  attachments: commonText.attachments,
  attachmentBytes: analyzerText.sizeInBytes
};
const warnings: Record<string, string> = {
  largeRuns: analyzerText.testRunsMoreThan10,
  missingCases: analyzerText.testsWithoutAccessibleTestCase,
  orphanResults: analyzerText.recordsWithoutAccessibleTest,
  unknownStatuses: analyzerText.recordsUnknownStatus,
  typedFields: analyzerText.fieldsSpecializedDataTypes,
  customStatuses: analyzerText.customStatuses,
  linkedSteps: analyzerText.testCasesSharedStepGroups,
  longScenarios: analyzerText.scenariosMoreThan500Steps,
  manyFields: analyzerText.testCasesMoreThan100,
  largeGroups: analyzerText.groupsMoreThan200Configurations,
  largeResultFiles: analyzerText.testResultFilesLargerThan,
  largeCaseFiles: analyzerText.testCaseFilesLargerThan,
  nestedMilestones: analyzerText.nestedMilestones
};
function Report({ report }: { report: TestRailReport }) {
  const partial = report.status === "partial";
  return (
    <section className="rail-report" aria-label={analyzerText.testrailReport}>
      <div className="rail-row">
        <strong>{report.project.name}</strong>
        <Badge tone={partial ? "amber" : "green"}>
          {partial ? analyzerText.partialReport : analyzerText.analysisComplete}
        </Badge>
        <button
          className="project-settings__button"
          type="button"
          onClick={() => downloadReport("testrail-" + report.project.id, report)}
        >
          <Download size={16} />
          {testRailText.downloadJson}
        </button>
      </div>
      {partial && (
        <div role="status">
          {analyzerText.dataIncompleteCountsIncludeOnly}
          <ul>
            {report.issues.map((i) => (
              <li key={i.endpoint + i.reason}>
                {i.endpoint} · {i.reason} × {i.count}
              </li>
            ))}
          </ul>
        </div>
      )}
      <dl>
        {Object.entries(labels).map(
          ([key, label]) =>
            report.counts[key] !== undefined && (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{report.counts[key].toLocaleString(locale)}</dd>
              </div>
            )
        )}
      </dl>
      <p>
        {analyzerText.requestsToTestrail}
        {report.requests}).{" "}
        {report.detailed
          ? analyzerText.availableFileMetadataWasChecked
          : analyzerText.analysisExcludedRevisionHistoryAttachments}
      </p>
      {Object.keys(report.findings).length > 0 && (
        <div>
          <strong>{analyzerText.reviewBeforeMigration}</strong>
          <ul>
            {Object.entries(report.findings).map(([key, value]) => (
              <li key={key}>
                {warnings[key] ?? key} ({value})
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!report.statuses.length && (
        <details>
          <summary>
            {analyzerText.statusesAndVerdictCounts}
            {report.statuses.length})
          </summary>
          <ul>
            {report.statuses.map((s) => (
              <li key={s.id}>
                {s.name} ({s.results})
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!report.fields.length && (
        <details>
          <summary>
            {analyzerText.projectFields}
            {report.fields.length})
          </summary>
          <ul>
            {report.fields.map((f, i) => (
              <li key={i}>
                {f.scope === "case" ? commonText.testCase : commonText.result} · {f.name}{" "}
                {analyzerText.type} {f.typeId}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
function railMessage(error: unknown, deployment: string, project: boolean) {
  if (error instanceof TestRailEncryptionRequired)
    return analyzerText.encryptionSavedConnectionDetailsIsnt;
  if (error instanceof UserFacingRequestError) {
    if (project && error.status === 500) return testRailText.testhistoryCouldntProcessBatchCheck;
    if (project && error.status === 409) return analyzerText.makeSureYouveSelectedSame;
    if (project && error.status === 413) return analyzerText.projectExceedsPreviewMemoryLimit;
    if (error.status === 422) return analyzerText.checkTestrailUsernameApiKey;
    if (error.status === 400)
      return deployment === "server"
        ? analyzerText.checkHttpsUrlMakeSure
        : analyzerText.enterHttpsProjectUrlOn;
    if (error.status === 409) return analyzerText.anotherOperationProgressWaitFinish;
    if (error.status === 429) return analyzerText.testrailsRequestRateLimitWas;
    if (error.status === 502) return analyzerText.noResponseFromTestrailApi;
  }
  return toUserErrorMessage(error, analyzerText.couldntVerifyTheSource);
}

export function TestRailAnalyzer({ projectId }: { projectId: string }) {
  const actor = useTestRailActor();
  return <TestRailPanel key={JSON.stringify([projectId, actor])} projectId={projectId} />;
}

type Operation = "analyze" | "preview" | "apply" | "pause" | "resume";

function TestRailPanel({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [deployment, setDeployment] = useState<TestRailConnection["deployment"]>("cloud");
  const [projects, setProjects] = useState<TestRailProject[]>();
  const [report, setReport] = useState<TestRailReport>();
  const [stages, setStages] = useState<Stage[]>(jobStages);
  const [selectedProjectId, setSelectedProjectId] = useState<number>();
  const [baseUrl, setBaseUrl] = useState<string>();
  const [operation, setOperation] = useState<Operation>();
  const [error, setError] = useState("");
  const endpoint = "/api/v1/projects/" + encodeURIComponent(projectId) + "/integrations/testrail/";
  const jobs = useTestRailJobs(endpoint + "jobs");
  const { job } = jobs;
  const running = job?.status === "running";
  const importing = running && job.mode === "apply";
  const loading = operation !== undefined || running;
  const controller = useRef<AbortController | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const legacyLog = useTestRailMigrationLog(projectId, {
    busy: loading,
    baseUrl,
    deployment,
    sourceProjectId: selectedProjectId,
    onRetry: (items) => {
      clearResults();
      setStages(items);
      formRef.current?.querySelector(".rail-stages")?.scrollIntoView({ block: "center" });
    }
  });
  function clearResults() {
    setReport(undefined);
    setError("");
    jobs.hide();
  }
  function reset() {
    setReport(undefined);
    setError("");
    setProjects(undefined);
    setBaseUrl(undefined);
    setStages(jobStages);
    setSelectedProjectId(undefined);
  }
  function stopAnalysis() {
    if (operation !== "analyze") return;
    controller.current?.abort();
    controller.current = null;
    setOperation(undefined);
  }
  useEffect(() => () => controller.current?.abort(), []);

  function fromJob(action: "pause" | "resume" | "preview" | "apply", chosen = job?.stages) {
    if (!job || !chosen) return;
    const form = formRef.current;
    const needsForm = action !== "pause" && (action !== "resume" || job.needsConnection);
    if (needsForm && (!form || deployment !== job.deployment || !form.reportValidity())) {
      if (!form || deployment !== job.deployment) {
        reset();
        setDeployment(job.deployment);
        setOpen(true);
      }
      setError(analyzerText.enterUrlSameTestrailInstance + job.sourceProjectId + ".");
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLInputElement>("input[name=baseUrl]")?.focus()
      );
      return;
    }
    void submit(form, action, chosen, true);
  }

  async function submit(
    form: HTMLFormElement | null,
    action: Operation = "analyze",
    chosen: Stage[] = stages,
    fromPrevious = false
  ) {
    if (
      controller.current ||
      (running && action !== "pause") ||
      (action !== "analyze" && !chosen.length)
    )
      return;
    const data = form ? new FormData(form) : new FormData();
    const sourceProjectId =
      fromPrevious && job ? job.sourceProjectId : Number(data.get("sourceProjectId"));
    const connection = {
      deployment,
      baseUrl: data.get("baseUrl"),
      email: data.get("email"),
      apiKey: data.get("apiKey")
    };
    const request = new AbortController();
    controller.current = request;
    setOperation(action);
    setError("");
    setReport(undefined);
    try {
      if (action === "pause" || action === "resume") {
        const sendKey = action === "resume" && job?.needsConnection;
        await jobs.change(action, sendKey ? connection : {}, request.signal);
        return;
      }
      if (action !== "analyze") {
        const estimates = fromPrevious && job ? previewEstimates(job) : undefined;
        const body = {
          ...connection,
          sourceProjectId,
          mode: action,
          stages: chosen,
          previousJobId: fromPrevious ? job?.id : undefined,
          estimates:
            estimates &&
            Object.fromEntries(
              chosen.filter((k) => estimates[k] !== undefined).map((k) => [k, estimates[k]])
            )
        };
        if (fromPrevious && projects?.some((item) => item.id === sourceProjectId)) {
          setSelectedProjectId(sourceProjectId);
          setStages(chosen);
        }
        await jobs.change("start", body, request.signal);
        return;
      }
      const result = await requestJson<
        { projects: TestRailProject[] } | { report: TestRailReport }
      >(endpoint + "analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: request.signal,
        body: JSON.stringify({
          ...connection,
          ...(projects?.length ? { sourceProjectId, detailed: data.has("detailed") } : {})
        })
      });
      if (request.signal.aborted) return;
      if ("report" in result) setReport(result.report);
      else {
        setProjects(result.projects);
        setBaseUrl(String(connection.baseUrl));
        setSelectedProjectId(result.projects[0]?.id);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        const message = railMessage(error, deployment, action !== "analyze");
        if (action === "resume" && !form && !(error instanceof TestRailEncryptionRequired)) {
          setOpen(true);
          if (job) setDeployment(job.deployment);
        }
        setError(message);
      }
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setOperation(undefined);
      }
    }
  }
  return (
    <section className="project-settings__panel rail-panel">
      <div className="project-settings__panel-row">
        <PanelTitle
          title={analyzerText.testrailAnalysisAndImport}
          icon={<ClipboardList size={18} />}
        />
        <button
          type="button"
          className="project-settings__button"
          aria-expanded={open}
          onClick={() => {
            stopAnalysis();
            reset();
            setOpen(!open);
          }}
        >
          {open ? commonText.close : analyzerText.connectTestrail}
        </button>
      </div>
      {open && (
        <form
          ref={formRef}
          className="rail-form"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <p>{analyzerText.analysisPreviewLeaveProjectData}</p>
          <fieldset
            disabled={loading}
            onChange={() => {
              if (projects && job?.status !== "paused" && job?.status !== "failed") jobs.hide();
              reset();
            }}
            className="rail-connection"
          >
            <legend>{analyzerText.testrailConnection}</legend>
            <label>
              {analyzerText.deployment}
              <span className="rail-select">
                <select
                  value={deployment}
                  onChange={(e) => setDeployment(e.target.value === "server" ? "server" : "cloud")}
                >
                  <option value="cloud">{uiTerms.cloud}</option>
                  <option value="server">{uiTerms.server}</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
            <label>
              {analyzerText.testrailUrl}
              <input
                name="baseUrl"
                key={deployment}
                type="url"
                required
                maxLength={2048}
                pattern="https://.+"
                placeholder={
                  deployment === "cloud" ? uiExamples.testRailCloud : uiExamples.testRailServer
                }
              />
            </label>
            <label>
              {commonText.emailOrUsername}
              <input name="email" required maxLength={320} autoComplete="off" spellCheck={false} />
            </label>
            <label>
              {analyzerText.apiKey}
              <input
                name="apiKey"
                key={deployment}
                type="password"
                autoComplete="new-password"
                maxLength={2048}
                required
              />
            </label>
          </fieldset>
          {deployment === "server" && <p>{analyzerText.testrailServerAddHostTesthistory}</p>}
          {projects?.length === 0 && <p role="status">{analyzerText.accountNoAvailableProjects}</p>}
          {!!projects?.length && (
            <div className="rail-source" onChange={clearResults}>
              <fieldset disabled={loading} className="rail-connection">
                <legend>{analyzerText.projectAndMigrationScope}</legend>
                <label>
                  {analyzerText.testrailProject}
                  <span className="rail-select">
                    <select
                      name="sourceProjectId"
                      value={selectedProjectId}
                      onChange={(event) => setSelectedProjectId(Number(event.target.value))}
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.id} · {p.name}
                          {p.completed ? " " + analyzerText.completed : ""}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} aria-hidden="true" />
                  </span>
                </label>
              </fieldset>
              <StageSelector
                stages={stages}
                disabled={loading}
                onSelect={(items) => {
                  clearResults();
                  setStages(items);
                }}
              />
              <label className="rail-check">
                <input name="detailed" type="checkbox" disabled={loading} />
                {analyzerText.includeRevisionHistoryAttachmentsAnalysis}
              </label>
            </div>
          )}
          {error && <div role="alert">{error}</div>}
          <div className="rail-row">
            <button
              type="submit"
              className={
                projects?.length
                  ? "project-settings__button"
                  : "project-settings__button project-settings__button--primary"
              }
              disabled={loading}
            >
              {projects?.length ? analyzerText.analyze : analyzerText.fetchProjects}
            </button>
            {!!projects?.length && (
              <button
                type="button"
                className="project-settings__button project-settings__button--primary"
                disabled={loading || jobs.reading || !stages.length}
                onClick={(event) => {
                  const form = event.currentTarget.form;
                  if (form?.reportValidity()) void submit(form, "preview");
                }}
              >
                {analyzerText.importPreview}
              </button>
            )}
            {operation === "analyze" && (
              <>
                <button type="button" className="project-settings__button" onClick={stopAnalysis}>
                  {commonText.stop}
                </button>
                <span role="status">
                  {projects?.length ? analyzerText.analyzingProject : analyzerText.checkingAccess}
                </span>
              </>
            )}
            {operation && operation !== "analyze" && (
              <span role="status">{analyzerText.updatingJob}</span>
            )}
          </div>
          {report && <Report report={report} />}
        </form>
      )}
      {!open && error && (
        <div className="rail-form">
          <div role="alert">{error}</div>
        </div>
      )}
      <JobPanel
        jobs={jobs}
        busy={operation !== undefined}
        onPause={() => fromJob("pause")}
        onResume={() => fromJob("resume")}
        onApply={() => fromJob("apply")}
        onRetry={(items) => job && fromJob(job.mode, items)}
      />
      {legacyLog}
      {open && !(importing && job.stages.includes("extras")) && (
        <TestRailArchive endpoint={endpoint + "archive"} />
      )}

      {open && !(importing && job.stages.includes("details")) && (
        <TestRailDirectory projectId={projectId} />
      )}
      {open && !(importing && job.stages.includes("authoring")) && (
        <div className="rail-form rail-fields-directory">
          <TestRailFields projectId={projectId} />
        </div>
      )}
    </section>
  );
}
