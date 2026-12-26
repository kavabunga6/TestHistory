import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchText } from "../i18n/launchText.js";
import type { LaunchListItem } from "../m1Workspace.js";
import { CheckCircle2, ChevronRight } from "lucide-react";
import type { LaunchErrorSummaryReadModel } from "@testhistory/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { collectErrorGroups } from "./LaunchesReferenceModel.js";
import { ResultReport } from "./LaunchesResultReport.js";
import { formatLaunchErrorGroupHeading, loadLaunchErrorSummary } from "./LaunchErrorSummaryData.js";

import { ReferenceRouteState } from "./LaunchesReferenceRouteState.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";

import {
  LaunchSplitResizer,
  useLaunchSplitResize,
  useMobileLaunchViewport
} from "./LaunchSplitView.js";
export function ErrorsTab({
  launch,
  integrationProviders = [],
  launchId,
  loading,
  onFilterByTag,
  onCloseResult,
  onOpenResultTab,
  onOpenTestCase,
  onSelectResult,
  onShowProblemResults,
  onToggleMuteResult,
  onUnlinkResultDefect,
  results,
  requestedResultId,
  routeResultTab,
  selectedResult
}: {
  launch?: LaunchListItem | undefined;
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  launchId: string;
  loading: boolean;
  onFilterByTag?: ((tag: string) => void) | undefined;
  onCloseResult?: (() => void) | undefined;
  onOpenResultTab?: ((tab: string) => void) | undefined;
  onOpenTestCase?: ((testCaseId: string) => void) | undefined;
  onSelectResult: (id: string, launchId?: string) => void;
  onShowProblemResults?: (() => void) | undefined;
  onToggleMuteResult?: ((id: string) => void) | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
  results: TestResult[];
  requestedResultId?: string | undefined;
  routeResultTab?: string | undefined;
  selectedResult: TestResult | undefined;
}) {
  const splitResize = useLaunchSplitResize();
  const mobile = useMobileLaunchViewport();
  const [summaryState, setSummaryState] = useState<
    | { status: "loading" }
    | { status: "ready"; summary: LaunchErrorSummaryReadModel }
    | { status: "error" }
  >({ status: "loading" });
  const [summaryRetry, setSummaryRetry] = useState(0);
  const [explicitErrorResultId, setExplicitErrorResultId] = useState(requestedResultId);
  useEffect(() => {
    const controller = new AbortController();
    setSummaryState({ status: "loading" });
    void loadLaunchErrorSummary(launchId, controller.signal)
      .then((summary) => {
        if (!controller.signal.aborted) setSummaryState({ status: "ready", summary });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSummaryState({ status: "error" });
      });
    return () => controller.abort();
  }, [launchId, summaryRetry]);

  const localErrorGroups = collectErrorGroups(results);
  const summary = summaryState.status === "ready" ? summaryState.summary : undefined;
  const errorGroups = summary
    ? summary.groups.map((group) => ({
        ...group,
        examples: group.examples.map((example) => ({
          id: example.resultUuid,
          name: example.name,
          status: example.status,
          duration: formatResultDuration(
            example.durationMs === undefined
              ? "n/a"
              : example.durationMs < 1_000
                ? `${Math.round(example.durationMs)}ms`
                : `${(example.durationMs / 1_000).toFixed(2)}s`
          )
        }))
      }))
    : localErrorGroups.map((group) => ({
        name: group.name,
        failed: group.failed,
        broken: group.broken,
        resultsTruncated: false,
        examples: group.results.map((result) => ({
          id: result.id,
          name: result.name,
          status: result.status,
          duration: formatResultDuration(result.duration)
        }))
      }));
  const firstErrorId = errorGroups[0]?.examples[0]?.id;
  const preferredErrorResultId = requestedResultId ?? explicitErrorResultId ?? firstErrorId;
  const selectedErrorResult =
    selectedResult !== undefined &&
    selectedResult.id === preferredErrorResultId &&
    (selectedResult.status === "failed" || selectedResult.status === "broken")
      ? selectedResult
      : results.find(
          (result) =>
            result.id === preferredErrorResultId &&
            (result.status === "failed" || result.status === "broken")
        );
  const selectedErrorGroupIndex = errorGroups.findIndex((group) =>
    group.examples.some((example) => example.id === selectedErrorResult?.id)
  );
  const expandedErrorGroupIndex = selectedErrorGroupIndex < 0 ? 0 : selectedErrorGroupIndex;
  const initialSelectionResolved = useRef(false);
  const errorListRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (summaryState.status !== "ready") return;
    const list = errorListRef.current;
    const row = list?.querySelector<HTMLButtonElement>(
      ".launches-reference-error-results button.selected"
    );
    if (list === null || list === undefined || row === null || row === undefined) return;
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (rowRect.top < listRect.top + 48 || rowRect.bottom > listRect.bottom - 16) {
      list.scrollTop += rowRect.top - listRect.top - Math.min(110, list.clientHeight / 3);
    }
    const headingBottom = list
      .querySelector(".launches-reference-errors-heading")
      ?.getBoundingClientRect().bottom;
    if (headingBottom !== undefined) {
      const firstVisibleGroup = Array.from(
        list.querySelectorAll<HTMLDetailsElement>(".launches-reference-error-group")
      ).find((group) => group.getBoundingClientRect().bottom > headingBottom);
      if (firstVisibleGroup !== undefined && !firstVisibleGroup.contains(row)) {
        const groupTop = firstVisibleGroup.getBoundingClientRect().top;
        if (groupTop < headingBottom) {
          list.scrollTop += firstVisibleGroup.getBoundingClientRect().bottom - headingBottom;
        }
      }
    }
  }, [selectedErrorResult?.id, selectedErrorGroupIndex, summaryState.status]);

  useEffect(() => {
    if (
      loading ||
      summaryState.status === "loading" ||
      initialSelectionResolved.current ||
      requestedResultId !== undefined ||
      explicitErrorResultId !== undefined ||
      firstErrorId === undefined
    ) {
      return;
    }
    if (mobile) return;
    initialSelectionResolved.current = true;
    if (selectedErrorResult?.trace === undefined) {
      onSelectResult(firstErrorId);
    }
  }, [
    explicitErrorResultId,
    firstErrorId,
    loading,
    mobile,
    onSelectResult,
    requestedResultId,
    selectedErrorResult,
    summaryState.status
  ]);

  if (!loading && summary?.failedResults === 0 && summary.brokenResults === 0) {
    return (
      <section className="launches-reference-errors-empty" aria-live="polite">
        <div>
          <span className="launches-reference-errors-empty-icon">
            <CheckCircle2 aria-hidden="true" />
          </span>
          <h2>{launchText.noErrorsLaunch}</h2>
          <p>{launchText.noResultsHaveStatusFailed}</p>
        </div>
      </section>
    );
  }

  return (
    <div
      ref={splitResize.splitRef}
      className={`launches-reference-split launches-reference-errors launches-reference-resizable-split ${
        requestedResultId === undefined ? "is-mobile-list" : "is-mobile-detail"
      } ${splitResize.resizing ? "is-resizing" : ""}`}
      style={splitResize.splitStyle}
    >
      <aside className="launches-reference-errors-list">
        <div className="launches-reference-errors-content" ref={errorListRef}>
          <div className="launches-reference-errors-heading">
            <div>
              <h2>{commonText.errors}</h2>
              <p>
                {summary === undefined
                  ? summaryState.status === "error"
                    ? launchText.fullLaunchSummaryUnavailableShowing
                    : launchText.loadingFullLaunchSummary
                  : launchText.entireLaunchResultsErrors(
                      summary.failedResults + summary.brokenResults
                    )}
              </p>
            </div>
            {onShowProblemResults !== undefined ? (
              <button onClick={onShowProblemResults} type="button">
                {launchCommonText.allResultsWithIssues}
              </button>
            ) : null}
          </div>
          {summaryState.status === "error" ? (
            <div className="launches-reference-errors-notice" role="alert">
              {launchText.couldntLoadAllErrorGroups}
              <button onClick={() => setSummaryRetry((value) => value + 1)} type="button">
                {commonText.retry}
              </button>
            </div>
          ) : null}
          {summary !== undefined &&
          selectedErrorResult !== undefined &&
          selectedErrorGroupIndex < 0 ? (
            <p className="launches-reference-errors-notice" role="status">
              {launchText.openResultIsntAmongExamples}
            </p>
          ) : null}
          <div className="launches-reference-error-header">
            <span>{commonText.reason}</span>
            <span>{commonText.resultsCount}</span>
          </div>
          {loading ? (
            <ReferenceRouteState
              compact
              kind="loading"
              title={launchText.loadingErrors}
              text={launchText.errorGroupsWillUpdateMore}
            />
          ) : null}
          {errorGroups.length === 0 && !loading ? (
            <div className="launches-reference-centered">
              {summaryState.status === "error"
                ? launchText.noErrorsLoadedResults
                : launchText.waitingErrorSummary}
            </div>
          ) : (
            errorGroups.map((group, index) => (
              <details
                className="launches-reference-error-group"
                key={group.name}
                open={index === expandedErrorGroupIndex}
              >
                <summary>
                  <ChevronRight size={18} />
                  <span title={group.name}>{formatLaunchErrorGroupHeading(group.name)}</span>
                  {group.failed > 0 ? (
                    <em aria-label={launchText.failed(group.failed)} className="failed">
                      {group.failed}
                    </em>
                  ) : null}
                  {group.broken > 0 ? (
                    <em aria-label={launchText.broken(group.broken)} className="broken">
                      {group.broken}
                    </em>
                  ) : null}
                </summary>
                <div className="launches-reference-error-results">
                  {group.examples.map((result) => (
                    <button
                      className={
                        (selectedErrorResult?.id ?? firstErrorId) === result.id &&
                        (!mobile || requestedResultId !== undefined)
                          ? "selected"
                          : ""
                      }
                      key={result.id}
                      type="button"
                      onClick={() => {
                        setExplicitErrorResultId(result.id);
                        onSelectResult(result.id);
                      }}
                    >
                      <StatusIcon status={result.status} />
                      <span>{result.name}</span>
                      <small>{result.duration}</small>
                    </button>
                  ))}
                  {group.resultsTruncated ? (
                    <span className="launches-reference-errors-more">
                      {launchText.showing} {group.examples.length} {commonText.of}{" "}
                      {group.failed + group.broken}
                      {launchText.allResultsAreAvailableOn}
                    </span>
                  ) : null}
                </div>
              </details>
            ))
          )}
          {summary?.groupsTruncated ? (
            <p className="launches-reference-errors-more">
              {commonText.showingTheFirst} {summary.groups.length} {commonText.of}{" "}
              {summary.totalGroups} {launchText.groupsFullListResultsAvailable}
            </p>
          ) : null}
        </div>
      </aside>

      <LaunchSplitResizer label={launchText.resizeTheErrorList} resize={splitResize} />

      <section className="launches-reference-detail-pane">
        {requestedResultId !== undefined ? (
          <button className="launches-reference-mobile-back" onClick={onCloseResult} type="button">
            {launchText.backToErrors}
          </button>
        ) : null}
        {(loading || summaryState.status === "loading") &&
        selectedErrorResult?.trace === undefined ? (
          <ReferenceRouteState
            kind="loading"
            title={launchText.loadingErrorReport}
            text={launchText.rightPanelWillOpenWhen}
          />
        ) : selectedErrorResult === undefined ? (
          <div className="launches-reference-top-message">{launchText.selectResultErrorOnLeft}</div>
        ) : (
          <ResultReport
            launch={launch}
            integrationProviders={integrationProviders}
            routeTab={routeResultTab}
            result={selectedErrorResult}
            onOpenTab={onOpenResultTab}
            onOpenTestCase={onOpenTestCase}
            onFilterByTag={onFilterByTag}
            onSelectResult={onSelectResult}
            onToggleMuteResult={onToggleMuteResult}
            onUnlinkResultDefect={onUnlinkResultDefect}
          />
        )}
      </section>
    </div>
  );
}
