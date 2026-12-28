import { uiTerms } from "../i18n/interfaceTerms.js";
import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchText } from "../i18n/launchText.js";
import { locale } from "../i18n/language.js";
import { Clock3, GitBranch, RefreshCw } from "lucide-react";

import type { LaunchListItem, ResultStatus, WorkspaceListPage } from "../m1Workspace.js";

import { formatHistoryDate } from "../resultFormatters.js";
import {
  findBranch,
  getLaunchTotal,
  getPartialStateMessage,
  launchStateLabels,
  parseLaunchMetadata,
  type LaunchesReferencePartialState
} from "./LaunchesReferenceModel.js";

import { ReferenceRouteState } from "./LaunchesReferenceRouteState.js";
import {
  ReferenceListPagination,
  referenceListPageSize,
  useReferenceListPagination
} from "./ReferenceListPagination.js";

import { LaunchProgressBar } from "./LaunchesReferenceVisualTabs.js";
import { ThqlSearchPanel } from "./ThqlSearchPanel.js";

export function LaunchListView({
  activeFilterId,
  actorId,
  launchItems,
  launchPage,
  launchPageIndex,
  launchPageSize,
  loading,
  localFilterNotice,
  onActiveFilterChange,
  onLaunchPageIndexChange,
  onLaunchPageSizeChange,
  onQueryChange,
  onRefresh,
  onSelectLaunch,
  onSelectLaunchStatus,
  partial,
  projectId,
  query,
  totalCount
}: {
  activeFilterId?: string | undefined;
  actorId: string;
  launchItems: LaunchListItem[];
  launchPage?: WorkspaceListPage | undefined;
  launchPageIndex: number;
  launchPageSize: number;
  loading: boolean;
  localFilterNotice: boolean;
  onActiveFilterChange: (id: string | undefined) => void;
  onLaunchPageIndexChange?: ((index: number) => void) | undefined;
  onLaunchPageSizeChange?: ((size: number) => void) | undefined;
  onQueryChange: (query: string) => void;
  onRefresh?: (() => void) | undefined;
  onSelectLaunch: (launchId: string) => void;
  onSelectLaunchStatus: (launchId: string, status: ResultStatus) => void;
  partial?: LaunchesReferencePartialState | undefined;
  projectId: string;
  query: string;
  totalCount: number;
}) {
  const localPagination = useReferenceListPagination({
    context: `${projectId}\u0000${activeFilterId ?? ""}\u0000${query}`,
    count: launchItems.length,
    selectedIndex: -1
  });
  const serverPagination = launchPage !== undefined;
  const page = serverPagination ? launchPageIndex : localPagination.page;
  const pageSize = serverPagination
    ? referenceListPageSize(launchPageSize)
    : localPagination.pageSize;
  const setPage = serverPagination ? onLaunchPageIndexChange : localPagination.setPage;
  const setPageSize = serverPagination ? onLaunchPageSizeChange : localPagination.setPageSize;
  const visibleLaunchItems = serverPagination
    ? launchItems
    : launchItems.slice(page * pageSize, (page + 1) * pageSize);
  const partialMessage = getPartialStateMessage(partial, launchText.showingLaunchesLoadedSoFar);

  return (
    <section
      className="launches-reference-page launches-reference-list-page"
      aria-label={commonText.launches}
    >
      <article className="launches-reference-list-frame">
        <header className="launches-reference-list-head">
          <h1>
            <span>{commonText.launches}</span>
            <span
              className="launches-reference-list-count"
              title={
                partialMessage === undefined ? launchText.totalLaunches : launchText.launchesLoaded
              }
            >
              {totalCount.toLocaleString(locale)}
            </span>
          </h1>
          <div className="launches-reference-list-actions">
            {onRefresh !== undefined ? (
              <button
                type="button"
                title={launchText.refreshLaunchListAfterExternal}
                onClick={onRefresh}
              >
                <RefreshCw aria-hidden="true" focusable="false" size={18} strokeWidth={2.2} />
                {commonText.refresh}
              </button>
            ) : null}
          </div>
        </header>

        <ThqlSearchPanel
          activeFilterId={activeFilterId}
          actorId={actorId}
          entity="launches"
          projectId={projectId}
          query={query}
          onActiveFilterChange={onActiveFilterChange}
          onQueryChange={onQueryChange}
        />

        <div className="launches-reference-list">
          {loading ? (
            <ReferenceRouteState
              compact
              kind="loading"
              title={commonText.loadingLaunchList}
              text={launchText.showingAvailableRowsWithoutEstimating}
            />
          ) : null}
          {partialMessage !== undefined ? (
            <ReferenceRouteState
              compact
              kind="partial"
              title={launchText.listPartiallyLoaded}
              text={partialMessage}
            />
          ) : null}
          {localFilterNotice ? (
            <div className="launches-reference-list-window-note" role="status">
              {launchText.thqlFilterAppliesCurrentPage}
            </div>
          ) : null}

          {visibleLaunchItems.map((launch) => {
            const metadata = parseLaunchMetadata(launch);
            const branch = launch.branch ?? findBranch(launch.metadata);
            const metadataItems =
              launch.build || launch.createdAt
                ? []
                : metadata.tags.filter(
                    (value) => value.toLocaleLowerCase() !== metadata.branch.toLocaleLowerCase()
                  );
            const total = getLaunchTotal(launch);

            return (
              <div className="launches-reference-list-row" key={launch.id}>
                <button
                  className="launches-reference-list-open"
                  type="button"
                  aria-label={launchText.openLaunchId(launch.name, launch.id)}
                  onClick={() => onSelectLaunch(launch.id)}
                >
                  <span className="launches-reference-list-main">
                    <strong>
                      <span>{launch.name}</span>
                      <em className={`state-${launch.state}`}>
                        {launchStateLabels[launch.state] ?? launch.state}
                      </em>
                    </strong>
                  </span>

                  <span className="launches-reference-list-meta">
                    {launch.createdAt ? (
                      <span>
                        <Clock3 size={14} aria-hidden="true" />
                        <small>{commonText.created}</small>
                        <time dateTime={launch.createdAt}>
                          {formatHistoryDate(launch.createdAt)}
                        </time>
                      </span>
                    ) : null}
                    {branch ? (
                      <span>
                        <GitBranch size={14} aria-hidden="true" />
                        <small>{commonText.branch}</small>
                        <em>{branch}</em>
                      </span>
                    ) : null}
                    {launch.build ? (
                      <span>
                        <small>{launchCommonText.build}</small>
                        <em>{launch.build}</em>
                      </span>
                    ) : null}
                    {metadataItems.length > 0 ? (
                      <span>
                        <small>{commonText.labels}</small>
                        <span className="launches-reference-list-tags">
                          {metadataItems.map((tag) => (
                            <em key={tag}>{tag}</em>
                          ))}
                        </span>
                      </span>
                    ) : null}
                    <small className="launches-reference-list-id">
                      {uiTerms.id} {launch.id}
                    </small>
                  </span>
                </button>

                <LaunchProgressBar
                  counters={launch.counters}
                  total={total}
                  onStatusClick={(status) => onSelectLaunchStatus(launch.id, status)}
                />
              </div>
            );
          })}

          {launchItems.length === 0 && !loading ? (
            <div className="launches-reference-state-empty">
              <strong>{launchCommonText.noLaunchesFound}</strong>
              <span>{launchText.clearSearchOrWaitNew}</span>
            </div>
          ) : null}
        </div>
        {totalCount > 0 && setPage !== undefined && setPageSize !== undefined ? (
          <ReferenceListPagination
            count={totalCount}
            label={commonText.launches}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            page={page}
            pageSize={pageSize}
          />
        ) : null}
      </article>
    </section>
  );
}
