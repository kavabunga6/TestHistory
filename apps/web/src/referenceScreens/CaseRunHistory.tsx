import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import type { ApiState } from "../api.js";
import { TestCaseHistoryCompare } from "../HistoryComparePanels.js";
import { historyCompareDenied } from "../historyCompareValues.js";
import { CaseIdentityHistory } from "./CaseIdentityHistory.js";
import { formatStatus } from "../resultStatus.js";
import { useState } from "react";
import { Activity, ChevronDown, ChevronRight } from "lucide-react";
import type { TestResult } from "../m1Workspace.js";
import { collapseHistoryToFinalRunResults, getCurrentRunAttempts } from "../resultHistory.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { formatHistoryDate, formatHistoryRailLabel } from "../resultFormatters.js";
import "./CaseAutomationLinks.css";

export type OpenTestResult = (resultId: string, launchId?: string, testCaseId?: string) => void;
function isHistoryPointNavigable(
  point: NonNullable<TestResult["historyPoints"]>[number],
  onOpenResult: OpenTestResult | undefined
): boolean {
  return (
    onOpenResult !== undefined && point.launchId.trim() !== "" && point.resultUuid.trim() !== ""
  );
}

export function openHistoryPoint(
  point: NonNullable<TestResult["historyPoints"]>[number],
  onOpenResult: OpenTestResult | undefined,
  currentTestCaseId: string
) {
  if (!isHistoryPointNavigable(point, onOpenResult)) {
    return;
  }

  onOpenResult?.(point.resultUuid, point.launchId, point.testCaseId ?? currentTestCaseId);
}

type RunProps = {
  onOpenResult: OpenTestResult | undefined;
  result: TestResult;
};

// Rate includes every final parameterized result, not intermediate attempts.
export function RunSummary({ points }: { points: NonNullable<TestResult["historyPoints"]> }) {
  if (points.length < 2) return null;
  const passed = points.filter((point) => point.status === "passed").length;
  const rate = Math.round((100 * passed) / points.length);
  const recent = points.slice(0, 16).reverse();
  return (
    <div className="case-run-summary">
      <div className="case-run-ratio">
        <strong>{rate}%</strong>
        <small>
          {commonText.success} {passed.toLocaleString(locale)} {commonText.of}{" "}
          {points.length.toLocaleString(locale)}
        </small>
      </div>
      <div
        className="case-run-sequence"
        role="img"
        aria-label={caseText.recentResultsFromOldestNewest(
          recent.map((p) => formatStatus(p.status)).join(", ")
        )}
      >
        {recent.map((point, index) => (
          <span
            key={index}
            className={point.status}
            title={`${point.launchName} · ${formatStatus(point.status)}`}
          />
        ))}
      </div>
    </div>
  );
}

export function HistoryRail({
  result,
  onOpenResult,
  onHistory
}: RunProps & { onHistory: () => void }) {
  const points = collapseHistoryToFinalRunResults(result.historyPoints ?? []);
  const multiple = (result.automations?.length ?? 0) > 1;
  return (
    <section
      className={`tc-detail-reference-rail-card tc-detail-reference-history-card ${points.length ? "" : "is-empty"}`}
    >
      <h3>
        <Activity aria-hidden="true" size={18} />
        {commonText.automatedLaunches}
      </h3>
      {points.length > 0 && (
        <>
          <RunSummary points={points} />
          <div className="tc-detail-reference-history">
            {points.slice(0, 7).map((point, index) => {
              const navigable = isHistoryPointNavigable(point, onOpenResult);
              const targetId = multiple ? point.testCaseId : undefined;
              const target = targetId
                ? result.automations?.find((item) => item.id === targetId)
                : undefined;
              const context = [targetId, point.variant].filter(Boolean).join(" · ");
              const label = [point.launchName, target?.name ?? targetId, point.variant]
                .filter(Boolean)
                .join(" · ");

              return (
                <button
                  className={`tc-detail-reference-history-item ${point.status}`}
                  disabled={!navigable}
                  key={`${point.resultUuid}-${index}`}
                  type="button"
                  aria-label={caseText.openResultFor(label, formatStatus(point.status))}
                  title={
                    navigable
                      ? commonText.openResultWithValue(label)
                      : caseText.entryNoLinkSpecificLaunch
                  }
                  onClick={() =>
                    openHistoryPoint(point, onOpenResult, result.automationId ?? result.id)
                  }
                >
                  <span className={`tc-detail-reference-status-mark ${point.status}`}>
                    <StatusIcon status={point.status} />
                  </span>
                  <span className="case-run-name">
                    <strong>{point.launchName}</strong>
                    {context && <span className="case-run-context">{context}</span>}
                    <small>
                      <time>{formatHistoryRailLabel(point)}</time>
                      {point.duration && " · " + formatResultDuration(point.duration)}
                    </small>
                  </span>
                  <ChevronRight className="case-run-chevron" aria-hidden="true" size={14} />
                </button>
              );
            })}
          </div>

          <button className="case-show-history" type="button" onClick={onHistory}>
            {commonText.allResults} <ChevronRight size={14} aria-hidden="true" />
          </button>
        </>
      )}
    </section>
  );
}

function HistoryEvidence({
  apiState,
  result,
  selected
}: {
  apiState: ApiState;
  result: TestResult;
  selected: string;
}) {
  if (apiState.denied || (selected && selected !== result.latestAutomationId)) return null;
  const { identity, historyCompare } = result;
  const showIdentity =
    identity?.canonicalTestCaseId === result.id &&
    !apiState.loading &&
    apiState.error === undefined &&
    !historyCompareDenied(historyCompare) &&
    historyCompare?.availability?.state !== "loading" &&
    historyCompare?.availability?.state !== "error";
  return (
    <>
      {showIdentity && <CaseIdentityHistory identity={identity} />}
      {historyCompare &&
        result.historyPoints?.length !== 0 &&
        result.totalResults !== 0 &&
        !result.latestResultUnavailable && (
          <details className="case-history-evidence">
            <summary>{caseText.historyComparison}</summary>
            <TestCaseHistoryCompare apiState={apiState} compare={historyCompare} />
          </details>
        )}
    </>
  );
}

const pageSize = 40;

export function HistoryTab({
  onOpenResult,
  result,
  apiState = { loading: false }
}: RunProps & { apiState?: ApiState }) {
  const [shown, setShown] = useState(pageSize);
  const [problems, setProblems] = useState(false);
  const [withRetries, setWithRetries] = useState(false);
  const [target, setTarget] = useState("");
  const automations = result.automations ?? [];
  const multiple = automations.length > 1;
  const selected = multiple && automations.some((item) => item.id === target) ? target : "";
  const all = result.historyPoints ?? [];
  const points = selected ? all.filter((point) => point.testCaseId === selected) : all;
  const finals = collapseHistoryToFinalRunResults(points);
  const evidence = <HistoryEvidence apiState={apiState} result={result} selected={selected} />;
  if (!all.length)
    return (
      <div className="tc-detail-reference-tab-panel">
        <section>
          <h3>{commonText.resultHistory}</h3>
          {(result.historyPoints !== undefined ||
            !result.historyCompare ||
            result.totalResults === 0) && (
            <p className="muted">{caseText.testCaseNoAutomatedTest}</p>
          )}
        </section>
        {evidence}
      </div>
    );
  const source = withRetries ? points : finals;
  const historyPoints = problems
    ? source.filter((point) => point.status === "failed" || point.status === "broken")
    : source;
  return (
    <div className="tc-detail-reference-tab-panel">
      <section>
        <div className="case-history-controls">
          <h3>
            {caseText.resultHistory}
            {historyPoints.length})
          </h3>
          {multiple && (
            <label className="case-automation-filter">
              <select
                aria-label={commonText.automatedTest}
                value={selected}
                onChange={(event) => {
                  setTarget(event.target.value);
                  setShown(pageSize);
                }}
              >
                <option value="">{caseText.allAutomatedTests}</option>
                {automations.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.name !== item.id && " · " + item.id}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={problems}
              onChange={() => {
                setProblems(!problems);
                setShown(pageSize);
              }}
            />
            {caseText.failedBrokenTestsOnly}
          </label>
          {points.length > finals.length && (
            <label>
              <input
                type="checkbox"
                checked={withRetries}
                onChange={() => {
                  setWithRetries(!withRetries);
                  setShown(pageSize);
                }}
              />
              {caseText.allAttempts}
            </label>
          )}
        </div>
        <p className="tc-detail-reference-history-note">
          {withRetries
            ? caseText.showingAllAttemptsIncludingRetries
            : caseText.finalResultsByLaunchParameter}
        </p>
        {!points.length ? (
          <p className="muted">{caseText.automatedTestNoLaunchesYet}</p>
        ) : historyPoints.length === 0 ? (
          <p className="muted">{caseText.noFailedOrBrokenTests}</p>
        ) : (
          <div className="tc-detail-reference-history-table">
            {historyPoints.slice(0, shown).map((point, index) => {
              const navigable = isHistoryPointNavigable(point, onOpenResult);

              return (
                <button
                  key={`${point.resultUuid}-${index}`}
                  disabled={!navigable}
                  type="button"
                  title={
                    navigable
                      ? commonText.openResultWithValue(point.launchName)
                      : caseText.entryNoLinkSpecificLaunch
                  }
                  onClick={() =>
                    openHistoryPoint(point, onOpenResult, result.automationId ?? result.id)
                  }
                >
                  <span className={`tc-detail-reference-status-mark ${point.status}`}>
                    <StatusIcon status={point.status} />
                  </span>
                  <span className="tc-detail-reference-history-copy">
                    <strong>{point.launchName}</strong>
                    {multiple && !selected && (
                      <small>
                        {automations.find((item) => item.id === point.testCaseId)?.name ??
                          point.testCaseId}
                      </small>
                    )}
                    <small>
                      {formatStatus(point.status)}
                      {point.startedAt ? ` · ${formatHistoryDate(point.startedAt)}` : ""}
                      {withRetries || point.attempt > 1
                        ? " " + caseText.attempt + " " + point.attempt
                        : ""}
                      {point.flaky ? " " + commonText.flakySuffix : ""}
                    </small>
                    {point.variant && <small>{point.variant}</small>}
                  </span>
                  <em>{formatResultDuration(point.duration)}</em>
                </button>
              );
            })}
          </div>
        )}
        {shown < historyPoints.length && (
          <button
            className="case-show-history"
            type="button"
            onClick={() => setShown(shown + pageSize)}
          >
            {caseText.showMoreRemaining} {historyPoints.length - shown}
          </button>
        )}
      </section>
      {evidence}
    </div>
  );
}

export function RetriesTab({ result, onOpenResult }: RunProps) {
  return (
    <div className="tc-detail-reference-tab-panel">
      <section>
        <h3>{commonText.retries}</h3>
        <p className="tc-detail-reference-history-note">{caseText.theseAttemptsAreFromLatest}</p>
        <RetryAttemptsSection result={result} onOpenResult={onOpenResult} />
      </section>
    </div>
  );
}

function RetryAttemptsSection({ result, onOpenResult }: RunProps) {
  const attempts = getCurrentRunAttempts(result);

  if (attempts.length <= 1) {
    return <p className="muted">{caseText.thereWereNoRetriesLatest}</p>;
  }

  return (
    <div className="tc-detail-reference-attempts" aria-label={caseText.attemptsLatestLaunch}>
      <h4>{caseText.attemptsLatestLaunch}</h4>
      <div className="tc-detail-reference-attempt-list">
        {attempts.map((attempt) => (
          <article className={attempt.final ? "is-final" : ""} key={attempt.attempt}>
            <span className={`tc-detail-reference-status-mark ${attempt.status}`}>
              <StatusIcon status={attempt.status} />
            </span>
            <div>
              <strong>
                {commonText.attempt} {attempt.attempt}
                {attempt.final ? " " + commonText.finalResult : ""}
              </strong>
              <small>
                {formatStatus(attempt.status)}
                {attempt.startedAt ? ` · ${formatHistoryDate(attempt.startedAt)}` : ""}
                {attempt.message ? ` · ${attempt.message}` : ""}
              </small>
            </div>
            <div>
              <em>{formatResultDuration(attempt.duration)}</em>
              {attempt.resultUuid && attempt.launchId && onOpenResult && (
                <button
                  className="case-show-history"
                  type="button"
                  aria-label={caseText.openAttempt(attempt.attempt)}
                  onClick={() => {
                    if (attempt.resultUuid)
                      onOpenResult(
                        attempt.resultUuid,
                        attempt.launchId,
                        result.historyPoints?.find(
                          (point) =>
                            point.resultUuid === attempt.resultUuid &&
                            point.launchId === attempt.launchId
                        )?.testCaseId ??
                          result.automationId ??
                          result.id
                      );
                  }}
                >
                  {commonText.open}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
