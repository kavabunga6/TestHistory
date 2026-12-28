import { uiTerms } from "../i18n/interfaceTerms.js";
import { statusText } from "../i18n/statusText.js";
import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileText,
  FolderOpen,
  ListTree
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ApiState } from "../api.js";
import type { TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { collapseHistoryToFinalRunResults } from "../resultHistory.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import { formatStatus } from "../resultStatus.js";
import { testCaseDetailTabs, type TestCaseDetailTab as DetailTab } from "../workspaceRouting.js";
import { CaseDetailTabs } from "./CaseDetailTabs.js";
import { CaseFileList } from "./CaseFiles.js";
import type { useCaseManagement } from "./CaseManagement.js";
import { AttachmentsTab } from "./CaseResultAttachments.js";
import { CaseResultSteps, findFirstFailedStep, firstTraceLine } from "./CaseResultSteps.js";
import { CaseRevisions } from "./CaseRevisions.js";
import {
  HistoryRail,
  HistoryTab,
  RetriesTab,
  openHistoryPoint,
  type OpenTestResult
} from "./CaseRunHistory.js";
import {
  CaseSpecification,
  CaseLinks,
  CaseFacts,
  ParametersSection,
  type OpenCase
} from "./CaseSpecification.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";
import { getTestCaseState } from "./TestCaseDetailReferenceUtils.js";
import { TestCaseDefectsTab, TestCaseQuarantineTab } from "./TestCaseDetailRelationsTabs.js";
import { TestCaseMetadataSections } from "./TestCaseMetadataSections.js";
import { useMobileWidth } from "./useMobileDetailNavigation.js";

export function TestCaseDetails({
  apiState,
  projectId,
  integrationProviders,
  manage,
  onOpenCase,
  onFilterByTag,
  onOpenResult,
  onOpenTab,
  routeTab,
  result
}: {
  apiState: ApiState;
  integrationProviders: IntegrationLinkProvider[];
  projectId: string;
  manage: ReturnType<typeof useCaseManagement>["open"];
  onOpenCase: OpenCase | undefined;
  onFilterByTag: (tag: string) => void;
  onOpenResult: OpenTestResult | undefined;
  onOpenTab?: ((tab: string) => void) | undefined;
  routeTab?: string | undefined;
  result: TestResult;
}) {
  const hasCaseFiles = Boolean(result.caseFiles?.length);
  const noResults = result.totalResults === 0;
  const tabs = testCaseDetailTabs.filter((tab) => !noResults || !requiresRun(tab.id, hasCaseFiles));
  const requestedTab = tabs.find((tab) => tab.id === routeTab)?.id ?? "overview";
  const [activeTab, setActiveTab] = useState<DetailTab>(requestedTab);
  const [failureJump, setFailureJump] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [result.id]);
  const isQuarantined = isResultQuarantined(result);
  const unavailableQuarantine =
    (routeTab === "quarantine" || activeTab === "quarantine") && (noResults || !isQuarantined);
  const failedStep = findFirstFailedStep(result.steps);
  const failureTrace = failedStep?.step.trace ?? result.trace;
  const failureReason =
    firstTraceLine(failureTrace?.message) ??
    failureTrace?.stack.map(firstTraceLine).find((line) => line !== undefined) ??
    (failedStep
      ? caseText.stepWithValue(failedStep.path, failedStep.step.name)
      : commonText.resultDidNotIncludeReason);
  const latestAvailablePoint = collapseHistoryToFinalRunResults(result.historyPoints ?? [])
    .filter((point) => point.launchId.trim() !== "" && point.resultUuid.trim() !== "")
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt))[0];
  const caseState = getTestCaseState(result);

  function openTab(tab: DetailTab) {
    setActiveTab(tab);
    onOpenTab?.(tab);
  }

  useEffect(() => {
    setActiveTab(requestedTab);
  }, [result.id, requestedTab, noResults, hasCaseFiles]);
  useEffect(() => {
    if (unavailableQuarantine) {
      setActiveTab("overview");
      onOpenTab?.("overview");
    }
  }, [unavailableQuarantine, onOpenTab]);

  return (
    <section className="tc-detail-reference-details" aria-label={caseText.selectedTestCaseDetails}>
      <header className="tc-detail-reference-detail-header">
        <div className="tc-detail-reference-primary">
          {result.suite ? (
            <div className="case-suite">
              <FolderOpen aria-hidden="true" size={16} />
              <p title={result.suite}>{result.suite}</p>
            </div>
          ) : null}
          <div className="tc-detail-reference-heading-line">
            <h2 ref={heading} tabIndex={-1} className="typography-role-title">
              {result.name}
            </h2>
            <div className="tc-detail-reference-badges">
              <span
                className={caseState.className}
                title={caseText.testCaseStatus(caseState.label)}
              >
                {caseState.label}
              </span>
              {noResults ? (
                <span>{caseCommonText.noAutomatedTestLaunches}</span>
              ) : (
                <span
                  className={`result-status-${result.status}`}
                  title={caseText.latestResult(formatStatus(result.status))}
                >
                  <StatusIcon status={result.status} size={14} />
                  {formatStatus(result.status)}
                </span>
              )}
              {isQuarantined ? <span className="muted">{statusText.quarantine.label}</span> : null}
            </div>
          </div>
        </div>
        {result.status === "failed" || result.status === "broken" ? (
          <div className={`tc-detail-reference-failure-summary ${result.status}`}>
            <CircleAlert aria-hidden="true" size={19} />
            <div>
              <strong>
                {result.status === "broken"
                  ? commonText.failureReason
                  : commonText.testFailureReason}
              </strong>
              <p>{failureReason}</p>
            </div>
            {failedStep ? (
              <button
                type="button"
                onClick={() => {
                  openTab("overview");
                  setFailureJump((value) => value + 1);
                }}
              >
                {caseText.goToStep} {failedStep.path}
                <ChevronRight aria-hidden="true" size={15} />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="tc-detail-reference-secondary">
          <CaseFacts result={result} />
          <div className="case-result-controls">
            {latestAvailablePoint !== undefined && onOpenResult !== undefined ? (
              <button
                className="tc-detail-reference-open-latest"
                type="button"
                aria-label={caseText.openResultFromHistory(latestAvailablePoint.launchName)}
                title={caseText.openResultFromLoadedHistory(latestAvailablePoint.launchName)}
                onClick={() =>
                  openHistoryPoint(
                    latestAvailablePoint,
                    onOpenResult,
                    result.automationId ?? result.id
                  )
                }
              >
                {commonText.openResult}
                <ChevronRight aria-hidden="true" size={15} />
              </button>
            ) : null}
            <details className="tc-detail-reference-quick-fields">
              <summary>
                {commonText.fieldsAndLinks} <ChevronDown aria-hidden="true" size={15} />
              </summary>
              <div className="tc-detail-reference-quick-fields-grid">
                {result.allureId && result.allureId !== result.id ? (
                  <span className="tc-detail-reference-mobile-allure-id">
                    {uiTerms.allureId}: {result.allureId}
                  </span>
                ) : null}
                <TestCaseMetadataSections
                  compact
                  integrationProviders={integrationProviders}
                  onFilterByTag={onFilterByTag}
                  result={result}
                />
                <span className="case-fields-empty">{caseText.noFieldsOrLinksSpecified}</span>
              </div>
            </details>
          </div>
        </div>
      </header>

      <CaseDetailTabs activeTab={activeTab} onSelect={openTab} result={result} tabs={tabs} />

      {activeTab === "overview" ? (
        <OverviewTab
          projectId={projectId}
          integrationProviders={integrationProviders}
          result={result}
          onFilterByTag={onFilterByTag}
          onOpenResult={onOpenResult}
          onOpenCase={onOpenCase}
          onEdit={
            manage && result.canEdit !== false && !result.deletedAt
              ? () => manage({ mode: "edit", result })
              : undefined
          }
          onHistory={() => openTab("history")}
          failureJump={failureJump}
          failurePath={failedStep?.path}
        />
      ) : null}
      {activeTab === "history" ? (
        <HistoryTab apiState={apiState} result={result} onOpenResult={onOpenResult} />
      ) : null}
      {activeTab === "changelog" ? (
        <CaseRevisions
          key={JSON.stringify([projectId, result.id, result.caseUpdatedAt])}
          projectId={projectId}
          caseId={result.id}
        />
      ) : null}
      {activeTab === "retries" ? <RetriesTab result={result} onOpenResult={onOpenResult} /> : null}
      {activeTab === "attachments" ? (
        <AttachmentsTab result={result} projectId={projectId} />
      ) : null}
      {activeTab === "quarantine" ? <TestCaseQuarantineTab result={result} /> : null}
      {activeTab === "defects" ? (
        <TestCaseDefectsTab integrationProviders={integrationProviders} result={result} />
      ) : null}
    </section>
  );
}

function requiresRun(tab: DetailTab, hasCaseFiles: boolean) {
  return tab === "retries" || tab === "quarantine" || (tab === "attachments" && !hasCaseFiles);
}

function OverviewTab({
  projectId,
  onEdit,
  onHistory,
  onOpenCase,
  failureJump,
  failurePath,
  integrationProviders,
  onFilterByTag,
  onOpenResult,
  result
}: {
  projectId: string;
  onEdit: (() => void) | undefined;
  onHistory: () => void;
  onOpenCase: OpenCase | undefined;
  failureJump: number;
  failurePath: string | undefined;
  integrationProviders: IntegrationLinkProvider[];
  onFilterByTag: (tag: string) => void;
  onOpenResult: OpenTestResult | undefined;
  result: TestResult;
}) {
  const [railCollapsed, setRailCollapsed] = useState(false);
  const stackedRail = useMobileWidth(790);
  return (
    <div className={`tc-detail-reference-overview ${railCollapsed ? "is-wide" : ""}`}>
      <div className="tc-detail-reference-overview-main">
        <div className="case-overview-info">
          <CaseLinks result={result} onOpenCase={onOpenCase} onEdit={onEdit} />
          <section>
            <h3>
              <FileText aria-hidden="true" size={17} />
              {commonText.description}
            </h3>
            <p className={!result.description ? "muted" : undefined}>
              {result.description?.trim() || caseText.noDescription}
            </p>
          </section>

          <CaseSpecification result={result} projectId={projectId} />
          <CaseFileList
            projectId={projectId}
            testCaseId={result.id}
            caseFiles={result.caseFiles?.filter((file) => file.stepIndex === undefined)}
          />
          <ParametersSection result={result} />
        </div>

        {result.totalResults !== 0 && (
          <section className="case-scenario">
            <div className="tc-detail-reference-scenario-heading">
              <h3>
                <ListTree aria-hidden="true" size={18} />
                {caseText.scenarioFromTestResult}
              </h3>
              <button
                type="button"
                aria-controls="tc-detail-reference-side-rail"
                aria-expanded={!railCollapsed}
                onClick={() => setRailCollapsed((value) => !value)}
              >
                {railCollapsed
                  ? caseText.showProperties
                  : stackedRail
                    ? caseText.hideProperties
                    : caseText.expandScenario}
              </button>
            </div>
            <CaseResultSteps result={result} failureJump={failureJump} failurePath={failurePath} />
          </section>
        )}
      </div>

      <aside
        className="tc-detail-reference-side-rail"
        id="tc-detail-reference-side-rail"
        aria-label={caseCommonText.testCaseProperties}
        hidden={railCollapsed}
      >
        <HistoryRail result={result} onOpenResult={onOpenResult} onHistory={onHistory} />

        <div className="case-metadata">
          <TestCaseMetadataSections
            integrationProviders={integrationProviders}
            onFilterByTag={onFilterByTag}
            result={result}
          />
        </div>
      </aside>
    </div>
  );
}
