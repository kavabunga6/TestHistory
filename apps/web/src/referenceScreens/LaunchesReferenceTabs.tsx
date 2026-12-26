import { commonText } from "../i18n/commonText.js";
import { launchText } from "../i18n/launchText.js";
import { locale } from "../i18n/language.js";
import type { LaunchListItem } from "../m1Workspace.js";
import { formatStatus } from "../resultStatus.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import { MousePointer2, PauseCircle } from "lucide-react";

import type { LaunchResultPage, ResultStatus, TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { filterStatusOrder, matchesStatusFilter } from "./LaunchesReferenceModel.js";
import { ResultReport } from "./LaunchesResultReport.js";

import { LaunchesResultsPagination } from "./LaunchesResultsPagination.js";
import { ReferenceRouteState } from "./LaunchesReferenceRouteState.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";
import { ThqlSearchPanel } from "./ThqlSearchPanel.js";

import {
  LaunchSplitResizer,
  useLaunchSplitResize,
  useMobileLaunchViewport
} from "./LaunchSplitView.js";
export function ResultsTab({
  launch,
  integrationProviders = [],
  activeFilterId,
  activeStatusFilter,
  actorId,
  filteredResults,
  launchCounters,
  loading,
  onActiveFilterChange,
  onClearStatusFilter,
  onFilterByTag,
  onQueryChange,
  onResultPageIndexChange,
  onResultPageSizeChange,
  onCloseResult,
  onOpenResultTab,
  onOpenTestCase,
  onSelectResult,
  onStatusFilterChange,
  onToggleMuteResult,
  onUnlinkResultDefect,
  projectId = "ws",
  query,
  resultPage,
  resultPageIndex = 0,
  resultPageSize = 25,
  results,
  requestedResultId,
  routeResultTab,
  selectedResult
}: {
  launch?: LaunchListItem | undefined;
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  activeFilterId?: string | undefined;
  activeStatusFilter: ResultStatus | undefined;
  actorId: string;
  filteredResults: TestResult[];
  launchCounters?: Record<ResultStatus, number> | undefined;
  loading: boolean;
  onActiveFilterChange: (id: string | undefined) => void;
  onClearStatusFilter: () => void;
  onFilterByTag?: ((tag: string) => void) | undefined;
  onQueryChange: (query: string) => void;
  onResultPageIndexChange?: ((index: number) => void) | undefined;
  onResultPageSizeChange?: ((size: number) => void) | undefined;
  onCloseResult?: (() => void) | undefined;
  onOpenResultTab?: ((tab: string) => void) | undefined;
  onOpenTestCase?: ((testCaseId: string) => void) | undefined;
  onSelectResult: (id: string, launchId?: string) => void;
  onStatusFilterChange: (status: ResultStatus | undefined) => void;
  onToggleMuteResult?: ((id: string) => void) | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
  projectId?: string | undefined;
  query: string;
  resultPage?: LaunchResultPage | undefined;
  resultPageIndex?: number | undefined;
  resultPageSize?: number | undefined;
  results: TestResult[];
  requestedResultId?: string | undefined;
  routeResultTab?: string | undefined;
  selectedResult: TestResult | undefined;
}) {
  const splitResize = useLaunchSplitResize();
  const mobile = useMobileLaunchViewport();
  const countForStatus = (status: ResultStatus) => {
    const pageCount = results.filter((result) => matchesStatusFilter(result, status)).length;
    return status === "muted"
      ? Math.max(launchCounters?.muted ?? 0, pageCount)
      : (launchCounters?.[status] ?? pageCount);
  };
  const queryStatusFilter = filterStatusOrder.find(
    (status) => query.trim() === `status = "${status}"`
  );
  const selectedStatusFilter = activeStatusFilter ?? queryStatusFilter;
  const availableStatusFilters = filterStatusOrder.filter(
    (status) => status === "muted" || status === selectedStatusFilter || countForStatus(status) > 0
  );

  return (
    <div
      ref={splitResize.splitRef}
      className={`launches-reference-split launches-reference-results-split launches-reference-resizable-split ${
        requestedResultId === undefined ? "is-mobile-list" : "is-mobile-detail"
      } ${splitResize.resizing ? "is-resizing" : ""}`}
      style={splitResize.splitStyle}
    >
      <aside className="launches-reference-results-pane">
        <ThqlSearchPanel
          activeFilterId={activeFilterId}
          actorId={actorId}
          entity="launchResults"
          projectId={projectId}
          query={query}
          onActiveFilterChange={onActiveFilterChange}
          onQueryChange={onQueryChange}
          trailingFilters={
            <label
              className={`launches-reference-results-status-picker ${
                selectedStatusFilter ? "is-filtered" : ""
              }`}
            >
              <span>{commonText.status}</span>
              <select
                aria-label={launchText.filterByStatus}
                value={selectedStatusFilter ?? ""}
                onChange={(event) => {
                  const status = filterStatusOrder.find((item) => item === event.target.value);
                  if (status === undefined) {
                    onQueryChange("");
                    onClearStatusFilter();
                    return;
                  }
                  onQueryChange("");
                  onStatusFilterChange(status);
                }}
              >
                <option value="">{commonText.allStatuses}</option>
                {availableStatusFilters.map((status) => {
                  const count = countForStatus(status);
                  const label =
                    status === "muted" && !launchCounters?.muted
                      ? formatStatus(status)
                      : `${formatStatus(status)} · ${count.toLocaleString(locale)}`;
                  return (
                    <option key={status} value={status}>
                      {label}
                    </option>
                  );
                })}
              </select>
            </label>
          }
        />

        <div className="launches-reference-result-table" aria-label={commonText.results}>
          {loading ? (
            <ReferenceRouteState
              compact
              kind="loading"
              title={launchText.loadingResults}
              text={launchText.listMayBeIncompleteWhile}
            />
          ) : null}
          {filteredResults.length === 0 && !loading ? (
            <div className="launches-reference-list-empty" role="status">
              <strong>
                {query.trim() || activeStatusFilter
                  ? launchText.noResultsMatchSelectedFilter
                  : launchText.noResultsLaunchYet}
              </strong>
              {query.trim() || activeStatusFilter ? (
                <>
                  <span>{launchText.changeQueryOrShowAll}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onQueryChange("");
                      onClearStatusFilter();
                    }}
                  >
                    {launchText.resetFilter}
                  </button>
                </>
              ) : (
                <span>{launchText.resultsWillAppearHereOnce}</span>
              )}
            </div>
          ) : (
            (!loading ? filteredResults : []).map((result) => (
              <button
                className={
                  selectedResult?.id === result.id && (!mobile || requestedResultId !== undefined)
                    ? "selected"
                    : ""
                }
                aria-current={
                  selectedResult?.id === result.id && (!mobile || requestedResultId !== undefined)
                    ? "true"
                    : undefined
                }
                key={result.id}
                title={`${formatStatus(result.status)} · ${result.name}`}
                type="button"
                onClick={() => onSelectResult(result.id)}
              >
                <span
                  className={`launches-reference-result-table-status is-${result.status}`}
                  role="img"
                  aria-label={launchText.status(formatStatus(result.status))}
                  title={formatStatus(result.status)}
                >
                  <StatusIcon status={result.status} size={17} />
                </span>
                <span className="launches-reference-result-table-name" title={result.name}>
                  <strong>{result.name}</strong>
                  {isResultQuarantined(result) ? (
                    <PauseCircle aria-label={launchText.resultInQuarantine} size={14} />
                  ) : null}
                </span>
                <span className="launches-reference-result-table-id" title={result.id}>
                  {result.id}
                </span>
                <em>{formatResultDuration(result.duration)}</em>
              </button>
            ))
          )}
        </div>
        <LaunchesResultsPagination
          loading={loading}
          onPageIndexChange={onResultPageIndexChange}
          onPageSizeChange={onResultPageSizeChange}
          page={resultPage}
          pageIndex={resultPageIndex}
          pageSize={resultPageSize}
        />
      </aside>

      <LaunchSplitResizer label={launchText.resizeTheTestList} resize={splitResize} />

      <section className="launches-reference-detail-pane">
        {requestedResultId !== undefined ? (
          <button className="launches-reference-mobile-back" onClick={onCloseResult} type="button">
            {launchText.backToResults}
          </button>
        ) : null}
        {loading && selectedResult === undefined ? (
          <ReferenceRouteState
            kind="loading"
            title={launchText.loadingResultReport}
            text={launchText.rightPanelWillOpenWhenLabel}
          />
        ) : selectedResult === undefined && requestedResultId !== undefined ? (
          <div className="launches-reference-empty-selection" role="status">
            <MousePointer2 size={42} />
            <strong>{launchText.testResultNotFound}</strong>
            <span>{launchText.resultMayHaveBeenDeleted}</span>
          </div>
        ) : selectedResult === undefined ? (
          <div className="launches-reference-empty-selection">
            <MousePointer2 size={42} />
            <strong>
              {filteredResults.length === 0
                ? launchText.noResultsToDisplay
                : launchText.noResultSelected}
            </strong>
            <span>
              {filteredResults.length === 0
                ? launchText.checkFiltersOnLeftOpen
                : launchText.selectTestOnLeftOpen}
            </span>
          </div>
        ) : (
          <ResultReport
            launch={launch}
            integrationProviders={integrationProviders}
            routeTab={routeResultTab}
            result={selectedResult}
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
