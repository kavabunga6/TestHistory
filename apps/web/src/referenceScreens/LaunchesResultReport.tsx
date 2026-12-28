import { uiTerms } from "../i18n/interfaceTerms.js";
import { statusText } from "../i18n/statusText.js";
import { commonText } from "../i18n/commonText.js";
import { resultText } from "../i18n/resultText.js";
import type { LaunchListItem } from "../m1Workspace.js";
import { formatStatus } from "../resultStatus.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import { AlertCircle, ArrowDown, ArrowUpRight, ChevronRight, LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { ScenarioStep, TestResult } from "../m1Workspace.js";
import { resolveIssueTrackerLink } from "../projectSettings.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { formatHistoryDate, isExternalUrl } from "../resultFormatters.js";
import { formatSeverity } from "./LaunchesReferenceFormatters.js";
import {
  getDefectValues,
  getQuarantineSummary,
  parseResultReportTab,
  type ResultReportTab
} from "./LaunchesReferenceModel.js";
import { ResultDiagnostics } from "./LaunchesResultDiagnostics.js";
import { getResultDefectReferences } from "./ResultDefectReferences.js";
import { ResultIdCopy } from "./ResultIdCopy.js";
import { ResultAttachmentsTab } from "./LaunchesResultAttachments.js";
import { ResultFieldsTab, ResultQuarantineTab } from "./LaunchesResultDetailsTabs.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import {
  HistoryRail,
  ResultHistoryTab,
  ResultRetriesTab,
  type OpenHistoricalResult
} from "./LaunchesResultHistory.js";
import { ScenarioSection } from "./LaunchesResultScenario.js";
import { ResultTabs } from "./LaunchesResultTabs.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";

import "./LaunchesResultReport.css";
import "./LaunchesResultReportPolish.css";
import "./LaunchesResultDiagnostics.css";
export function ResultReport({
  launch,
  integrationProviders = [],
  onFilterByTag,
  onSelectResult,
  onOpenTab,
  onOpenTestCase,
  onToggleMuteResult,
  onUnlinkResultDefect,
  routeTab,
  result
}: {
  launch?: LaunchListItem | undefined;
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  onFilterByTag?: ((tag: string) => void) | undefined;
  onSelectResult: OpenHistoricalResult | undefined;
  onOpenTab?: ((tab: string) => void) | undefined;
  onOpenTestCase?: ((testCaseId: string) => void) | undefined;
  onToggleMuteResult?: ((id: string) => void) | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
  routeTab?: string | undefined;
  result: TestResult;
}) {
  const [activeResultTab, setActiveResultTab] = useState<ResultReportTab>(
    parseResultReportTab(routeTab)
  );
  const testCaseId = result.testCaseId?.trim();
  const isQuarantined = isResultQuarantined(result);
  const quarantineActionHint = isQuarantined
    ? resultText.removeOnlyResultFromQuarantine
    : resultText.quarantineOnlyResultWillBe;
  useEffect(() => {
    setActiveResultTab(parseResultReportTab(routeTab));
  }, [result.id, routeTab]);
  useEffect(() => {
    if (activeResultTab === "quarantine" && !isQuarantined) {
      setActiveResultTab("overview");
      onOpenTab?.("overview");
    }
  }, [activeResultTab, isQuarantined, onOpenTab]);
  return (
    <section
      className="launches-reference-result-report"
      aria-label={resultText.reportForResult(result.name)}
    >
      <div className="launches-reference-result-title">
        <div className="launches-reference-result-heading">
          <div className="launches-reference-result-identity-row">
            <span
              className={`launches-reference-result-status-pill typography-role-meta ${result.status}`}
            >
              <StatusIcon status={result.status} />
              {formatStatus(result.status)}
            </span>
            <span className="launches-reference-result-duration">
              {formatResultDuration(result.duration)}
            </span>
            <small title={result.suite}>{result.suite}</small>
            {onToggleMuteResult !== undefined ? (
              <button
                className={`launches-reference-result-action ${isQuarantined ? "is-muted" : ""}`}
                type="button"
                aria-description={quarantineActionHint}
                title={quarantineActionHint}
                onClick={() => onToggleMuteResult(result.id)}
              >
                <LockKeyhole size={15} />
                <span>{isQuarantined ? commonText.restore : commonText.quarantineResult}</span>
              </button>
            ) : null}
          </div>
          <div className="launches-reference-result-headline">
            <strong className="typography-role-title">{result.name}</strong>
          </div>
          <div className="launches-reference-result-identifiers">
            <ResultIdCopy compact resultId={result.id} />
            {testCaseId ? (
              onOpenTestCase !== undefined ? (
                <button
                  className="launches-reference-result-case-link"
                  type="button"
                  title={resultText.openTestCase(testCaseId)}
                  onClick={() => onOpenTestCase(testCaseId)}
                >
                  {resultText.testCase} <strong>{testCaseId}</strong>
                  <ArrowUpRight aria-hidden="true" size={14} />
                </button>
              ) : (
                <span className="launches-reference-result-case-id" title={testCaseId}>
                  {resultText.testCase} {testCaseId}
                </span>
              )
            ) : null}
            {result.allureId && result.allureId !== result.id && result.allureId !== testCaseId ? (
              <span className="launches-reference-result-allure-id" title={result.allureId}>
                {result.allureIdSource === "historyId" ? uiTerms.historyId : uiTerms.allureId}:{" "}
                {result.allureId}
              </span>
            ) : null}
            <button
              className="launches-reference-result-fields-link"
              type="button"
              aria-current={activeResultTab === "fields" ? "page" : undefined}
              onClick={() => {
                setActiveResultTab("fields");
                onOpenTab?.("fields");
              }}
            >
              {resultText.detailsAndLinks} <ChevronRight aria-hidden="true" size={14} />
            </button>
          </div>
          <div
            className="launches-reference-result-context"
            aria-label={resultText.keyResultDetails}
          >
            <span>
              {resultText.layer} {result.layer}
            </span>
            <span>
              {resultText.severityLabel} {formatSeverity(result.severity)}
            </span>
            {result.tags.slice(0, 2).map((tag) => (
              <span key={tag} title={resultText.tag(tag)}>
                {tag}
              </span>
            ))}
            {result.tags.length > 2 ? (
              <span title={result.tags.slice(2).join(", ")}>
                +{result.tags.length - 2} {resultText.more}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <ResultTabs
        activeTab={activeResultTab}
        isQuarantined={isQuarantined}
        result={result}
        onSelectTab={(tab) => {
          setActiveResultTab(tab);
          onOpenTab?.(tab);
        }}
      />

      {activeResultTab === "overview" ? (
        <ResultOverviewTab
          integrationProviders={integrationProviders}
          result={result}
          onFilterByTag={onFilterByTag}
          onSelectResult={onSelectResult}
        />
      ) : null}
      {activeResultTab === "history" ? (
        <ResultHistoryTab result={result} onSelectResult={onSelectResult} />
      ) : null}
      {activeResultTab === "retries" ? <ResultRetriesTab result={result} /> : null}
      {activeResultTab === "attachments" ? (
        <ResultAttachmentsTab result={result} launch={launch} />
      ) : null}
      {activeResultTab === "quarantine" ? <ResultQuarantineTab result={result} /> : null}
      {activeResultTab === "defects" ? (
        <ResultDefectsTab
          integrationProviders={integrationProviders}
          result={result}
          onUnlinkResultDefect={onUnlinkResultDefect}
        />
      ) : null}
      {activeResultTab === "fields" ? (
        <ResultFieldsTab integrationProviders={integrationProviders} result={result} />
      ) : null}
    </section>
  );
}

function ResultOverviewTab({
  integrationProviders,
  onFilterByTag,
  onSelectResult,
  result
}: {
  integrationProviders: IntegrationLinkProvider[];
  onFilterByTag?: ((tag: string) => void) | undefined;
  onSelectResult: OpenHistoricalResult | undefined;
  result: TestResult;
}) {
  const quarantineSummary = getQuarantineSummary(result);
  const mainRef = useRef<HTMLDivElement>(null);
  const hasFailedStep = hasTerminalFailure(result.steps);

  const jumpToFailure = () => {
    const failurePanels = mainRef.current?.querySelectorAll<HTMLElement>(
      ".launches-reference-step-failure"
    );
    const target =
      failurePanels?.item(failurePanels.length - 1) ??
      mainRef.current?.querySelector<HTMLElement>(
        ".launches-reference-step-node.is-failed.is-leaf, .launches-reference-step-node.is-broken.is-leaf"
      );
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    target?.focus({ preventScroll: true });
  };

  return (
    <div className="launches-reference-result-overview">
      <div className="launches-reference-result-main" ref={mainRef}>
        {result.trace !== undefined || result.status === "failed" || result.status === "broken" ? (
          <ResultDiagnostics key={result.id} result={result} />
        ) : null}
        {hasFailedStep ? (
          <button className="launches-reference-jump-failure" onClick={jumpToFailure} type="button">
            <ArrowDown aria-hidden="true" size={15} />
            {resultText.goStepError}
          </button>
        ) : null}
        <ScenarioSection result={result} />
      </div>
      <aside className="launches-reference-result-rail">
        <RailSection
          title={resultText.resultDetails}
          values={[
            resultText.layerWithValue(result.layer),
            resultText.severityWithValue(formatSeverity(result.severity))
          ]}
        />
        <section>
          <HistoryRail result={result} onSelectResult={onSelectResult} />
        </section>
        <RailSection title={commonText.tags} values={result.tags} onSelectValue={onFilterByTag} />
        <RailSection
          title={commonText.parameters}
          values={(result.parameters ?? []).map(
            (parameter) => `${parameter.name}: ${parameter.masked ? "[redacted]" : parameter.value}`
          )}
        />
        <RailSection title={commonText.testKeys} values={result.testKeys} />
        <RailSection title={commonText.links} values={result.linkDetails ?? result.links} />
        <RailSection
          title={commonText.defects}
          values={getDefectValues(result).map((value) => {
            const url = result.issues.includes(value)
              ? resolveIssueTrackerLink(integrationProviders, value)
              : undefined;
            return url === undefined ? value : { label: value, url };
          })}
        />
        <RailSection
          title={statusText.quarantine.label}
          values={
            isResultQuarantined(result) && quarantineSummary.length > 0 ? [quarantineSummary] : []
          }
        />
      </aside>
    </div>
  );
}

function hasTerminalFailure(steps: ScenarioStep[]): boolean {
  return steps.some(
    (step) =>
      step.status === "failed" || step.status === "broken" || hasTerminalFailure(step.steps ?? [])
  );
}

function RailSection({
  onSelectValue,
  title,
  values
}: {
  onSelectValue?: ((value: string) => void) | undefined;
  title: string;
  values: Array<string | { label: string; url: string }>;
}) {
  if (values.length === 0) {
    return null;
  }

  return (
    <section>
      <h4>{title}</h4>
      <div className="launches-reference-value-list">
        {values.map((value) => {
          const label = typeof value === "string" ? value : value.label;
          const url = typeof value === "string" ? value : value.url;
          if (isExternalUrl(url)) {
            return (
              <a href={url} key={`${label}-${url}`} rel="noreferrer" target="_blank">
                {label}
              </a>
            );
          }
          if (onSelectValue !== undefined) {
            return (
              <button key={label} type="button" onClick={() => onSelectValue(label)}>
                {label}
              </button>
            );
          }
          return <span key={label}>{label}</span>;
        })}
      </div>
    </section>
  );
}

export function ResultDefectsTab({
  integrationProviders = [],
  onUnlinkResultDefect,
  result
}: {
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
  result: TestResult;
}) {
  const activeDefects = getResultDefectReferences(result, integrationProviders);
  const archivedDefects = result.defectHistory ?? [];

  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>{commonText.defectsIssuesFromIssueTracker}</h4>
        {activeDefects.length === 0 ? (
          <p className="launches-reference-muted">{resultText.noDefectsAreLinkedResult}</p>
        ) : (
          <div className="launches-reference-defects">
            {activeDefects.map((defect) => (
              <article
                className={
                  defect.kind === "internal" && onUnlinkResultDefect ? "has-action" : undefined
                }
                key={defect.id}
              >
                <AlertCircle size={16} />
                <div className="launches-reference-defect-copy">
                  {defect.href !== undefined ? (
                    <a
                      href={defect.href}
                      rel={defect.kind === "issue" ? "noreferrer" : undefined}
                      target={defect.kind === "issue" ? "_blank" : undefined}
                    >
                      {defect.id}
                    </a>
                  ) : (
                    <strong>{defect.id}</strong>
                  )}
                  <span>
                    {defect.kind === "internal"
                      ? commonText.internalDefect
                      : commonText.issueFromIssueTracker}
                  </span>
                </div>
                {defect.kind === "internal" && onUnlinkResultDefect !== undefined ? (
                  <button
                    className="launches-reference-defect-unlink"
                    type="button"
                    title={resultText.unlinkInternalDefectFromResult}
                    onClick={() => onUnlinkResultDefect(result.id, defect.id)}
                  >
                    {commonText.unlink}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        )}
        {archivedDefects.length > 0 ? (
          <div className="launches-reference-defect-history">
            <h5>{resultText.unlinkHistory}</h5>
            {archivedDefects.map((defect) => (
              <span key={`${defect.id}-${defect.removedAt}`}>
                {defect.id} {resultText.unlinked} {formatHistoryDate(defect.removedAt)}
              </span>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
