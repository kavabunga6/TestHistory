import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchText } from "../i18n/launchText.js";
import { useState } from "react";

import { type LaunchTab } from "./LaunchesReferenceModel.js";

import { ReferenceRouteState } from "./LaunchesReferenceRouteState.js";

import { LaunchComparisonScreen, type LaunchComparisonSession } from "./LaunchComparisonCard.js";
import { ResultsTab } from "./LaunchesReferenceTabs.js";
import { ErrorsTab } from "./LaunchesReferenceErrorsTab.js";
import { OverviewTab } from "./LaunchesReferenceOverview.js";
import { ChartsTab } from "./LaunchesReferenceVisualTabs.js";

import { LaunchHeader, LaunchSections } from "./LaunchDetailNavigation.js";
import { LaunchListView } from "./LaunchListView.js";
import { useLaunchNavigation, type LaunchScreenProps } from "./useLaunchNavigation.js";
import { rememberComparison } from "./launchNavigationCache.js";
import "./LaunchesReferenceScreen.css";
import "./LaunchesResultPagination.css";
import "./LaunchesResultHistory.css";
import "./LaunchesWorkspace.css";
import "./LaunchesReportLayout.css";
import "./LaunchesReferenceOverview.css";
import "./LaunchesReferenceSummary.css";
import "./LaunchesNavigation.css";

export type { LaunchTab, ResultReportTab } from "./LaunchesReferenceModel.js";
export function LaunchesReferenceScreen(props: LaunchScreenProps) {
  return <LaunchViewContent key={props.projectId ?? "ws"} {...props} />;
}

function LaunchViewContent(props: LaunchScreenProps) {
  const {
    integrationProviders = [],
    launchItems,
    launchPage,
    launchPageIndex = 0,
    launchPageSize = 25,
    launchListPartial,
    onLaunchPageIndexChange,
    onLaunchPageSizeChange,
    onLaunchQueryChange,
    onOpenResult,
    onOpenResultTab,
    onOpenTestCase,
    onOpenTab,
    onRefresh,
    projectId = "ws",
    routeLaunchId,
    routeResultId,
    routeResultTab,
    resultPage,
    resultPageIndex = 0,
    resultPageSize = 25,
    onDeleteLaunch,
    onToggleMuteResult,
    onUnlinkResultDefect
  } = props;
  const {
    activeTab,
    setActiveTab,
    query,
    launchQuery,
    setLaunchQuery,
    activeLaunchFilterId,
    setActiveLaunchFilterId,
    activeResultFilterId,
    setActiveResultFilterId,
    statusFilter,
    view,
    tabBodyRef,
    selectedLaunch,
    launchResults,
    filteredResults,
    launchQueryIsThql,
    filteredLaunchItems,
    selectedResult,
    resultsUpdating,
    isLaunchListLoading,
    isLaunchDetailLoading,
    isResultLoading,
    rememberCurrentResultListPosition,
    openResultReport,
    openResultsByStatus,
    openAllProblemResults,
    openResultsByTag,
    openAllResults,
    changeResultPageIndex,
    changeResultQuery,
    changeResultStatusFilter,
    changeResultPageSize,
    openLaunchDetail,
    openLaunchList,
    actorId,
    selectLaunchStatus
  } = useLaunchNavigation(props);
  const [comparisonSessions, setComparisonSessions] = useState<
    Map<string, LaunchComparisonSession>
  >(() => new Map());
  if (selectedLaunch === undefined && !isLaunchListLoading && !isLaunchDetailLoading) {
    return (
      <section className="launches-reference-page" aria-label={commonText.launches}>
        <div className="launches-reference-state-empty">
          <strong>
            {routeLaunchId === undefined
              ? launchCommonText.noLaunchesFound
              : launchText.launchNotFound}
          </strong>
          <span>
            {routeLaunchId === undefined
              ? launchText.reportWillAppearOnceLaunches
              : launchText.checkLinkOrSelectAnother}
          </span>
        </div>
      </section>
    );
  }

  if (selectedLaunch === undefined) {
    return (
      <section className="launches-reference-page" aria-label={commonText.launches}>
        <article className="launches-reference-frame">
          <ReferenceRouteState
            kind="loading"
            title={launchText.loadingLaunch}
            text={launchText.dataSelectedLaunchStillLoading}
          />
        </article>
      </section>
    );
  }

  if (view === "list") {
    return (
      <LaunchListView
        activeFilterId={activeLaunchFilterId}
        actorId={actorId}
        launchItems={filteredLaunchItems}
        launchPage={launchQueryIsThql ? undefined : launchPage}
        launchPageIndex={launchPageIndex}
        launchPageSize={launchPageSize}
        localFilterNotice={launchQueryIsThql && launchPage !== undefined}
        projectId={projectId}
        query={launchQuery}
        onActiveFilterChange={setActiveLaunchFilterId}
        onQueryChange={(nextQuery) => {
          setLaunchQuery(nextQuery);
          onLaunchQueryChange?.(nextQuery);
        }}
        onLaunchPageIndexChange={onLaunchPageIndexChange}
        onLaunchPageSizeChange={onLaunchPageSizeChange}
        onRefresh={onRefresh}
        onSelectLaunch={openLaunchDetail}
        onSelectLaunchStatus={selectLaunchStatus}
        partial={launchListPartial}
        loading={isLaunchListLoading}
        totalCount={
          launchQueryIsThql ? filteredLaunchItems.length : (launchPage?.total ?? launchItems.length)
        }
      />
    );
  }

  const openLaunchSection = (tab: LaunchTab, baselineId?: string) => {
    if (activeTab === "results") rememberCurrentResultListPosition();
    if (
      tab === "comparison" &&
      baselineId &&
      comparisonSessions.get(selectedLaunch.id)?.baselineId !== baselineId
    ) {
      setComparisonSessions((current) =>
        rememberComparison(current, selectedLaunch.id, { baselineId })
      );
    }
    setActiveTab(tab);
    onOpenTab?.(tab);
  };

  return (
    <section className="launches-reference-page" aria-label={commonText.launches}>
      <LaunchHeader
        activeTab={activeTab}
        openLaunchSection={openLaunchSection}
        selectedLaunch={selectedLaunch}
        openLaunchList={openLaunchList}
        onRefresh={onRefresh}
        onDeleteLaunch={onDeleteLaunch}
      />
      <article className="launches-reference-frame">
        <LaunchSections activeTab={activeTab} openLaunchSection={openLaunchSection} />
        <div className="launches-reference-tab-body" ref={tabBodyRef}>
          {isLaunchDetailLoading && launchResults.length === 0 ? (
            <ReferenceRouteState
              compact
              kind="loading"
              title={launchText.loadingLaunchDetails}
              text={launchText.panelsShowDataAvailableSo}
            />
          ) : null}
          {activeTab === "overview" ? (
            <OverviewTab
              key={selectedLaunch.id}
              launch={selectedLaunch}
              launches={launchItems}
              onOpenSection={openLaunchSection}
              pagedResults={resultPage !== undefined}
              results={launchResults}
              onSelectAll={openAllResults}
              onSelectProblemResults={openAllProblemResults}
              onSelectResult={(id) => openResultReport(id)}
              onSelectStatus={openResultsByStatus}
            />
          ) : null}
          {activeTab === "results" ? (
            <ResultsTab
              launch={selectedLaunch}
              integrationProviders={integrationProviders}
              activeFilterId={activeResultFilterId}
              activeStatusFilter={statusFilter}
              actorId={actorId}
              projectId={projectId}
              filteredResults={filteredResults}
              launchCounters={selectedLaunch.counters}
              loading={isResultLoading || isLaunchDetailLoading || resultsUpdating}
              onActiveFilterChange={setActiveResultFilterId}
              onClearStatusFilter={() => changeResultStatusFilter(undefined)}
              onQueryChange={changeResultQuery}
              onResultPageIndexChange={changeResultPageIndex}
              onResultPageSizeChange={changeResultPageSize}
              onCloseResult={() => onOpenTab?.("results")}
              onFilterByTag={openResultsByTag}
              onSelectResult={openResultReport}
              onStatusFilterChange={changeResultStatusFilter}
              query={query}
              resultPage={resultPage}
              resultPageIndex={resultPageIndex}
              resultPageSize={resultPageSize}
              requestedResultId={routeResultId}
              results={launchResults}
              routeResultTab={routeResultTab}
              selectedResult={selectedResult}
              onOpenResultTab={onOpenResultTab}
              onOpenTestCase={onOpenTestCase}
              onToggleMuteResult={onToggleMuteResult}
              onUnlinkResultDefect={onUnlinkResultDefect}
            />
          ) : null}
          {activeTab === "errors" ? (
            <ErrorsTab
              launch={selectedLaunch}
              key={selectedLaunch.id}
              integrationProviders={integrationProviders}
              launchId={selectedLaunch.id}
              loading={isResultLoading || isLaunchDetailLoading}
              results={launchResults}
              onCloseResult={() => onOpenTab?.("errors")}
              requestedResultId={routeResultId}
              routeResultTab={routeResultTab}
              selectedResult={selectedResult}
              onOpenResultTab={onOpenResultTab}
              onOpenTestCase={onOpenTestCase}
              onFilterByTag={openResultsByTag}
              onSelectResult={(id, launchId) => openResultReport(id, launchId, "errors")}
              onShowProblemResults={openAllProblemResults}
              onToggleMuteResult={onToggleMuteResult}
              onUnlinkResultDefect={onUnlinkResultDefect}
            />
          ) : null}
          {activeTab === "charts" ? <ChartsTab launch={selectedLaunch} /> : null}
          {activeTab === "comparison" ? (
            <LaunchComparisonScreen
              key={selectedLaunch.id}
              initialSession={comparisonSessions.get(selectedLaunch.id)}
              launch={selectedLaunch}
              launchItems={launchItems}
              onSelectResult={(id, launchId) => {
                if (launchId !== undefined) {
                  onOpenResult?.(id, launchId);
                } else {
                  openResultReport(id);
                }
              }}
              onSessionChange={(session) =>
                setComparisonSessions((current) =>
                  rememberComparison(current, selectedLaunch.id, session)
                )
              }
            />
          ) : null}
        </div>
      </article>
    </section>
  );
}
