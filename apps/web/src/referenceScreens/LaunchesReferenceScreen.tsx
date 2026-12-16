import {
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  Clock3,
  GitBranch,
  GitCompareArrows,
  LayoutDashboard,
  ListChecks,
  RefreshCw,
  Trash2,
  TriangleAlert
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type {
  LaunchListItem,
  LaunchResultPage,
  ResultStatus,
  TestResult,
  WorkspaceListPage
} from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";
import { formatHistoryDate } from "./LaunchesReferenceFormatters.js";
import {
  filterLaunchItems,
  filterResults,
  findBranch,
  findLaunchIdForResult,
  findMostUsefulLaunchResult,
  getLaunchResults,
  getLaunchTotal,
  getPartialStateMessage,
  hasLoadingScope,
  launchStateLabels,
  launchTabs,
  parseLaunchMetadata,
  parseLaunchTab,
  type LaunchesReferenceLoadingScope,
  type LaunchesReferencePartialState,
  type LaunchTab
} from "./LaunchesReferenceModel.js";

import { ReferenceRouteState } from "./LaunchesReferenceRouteState.js";
import { ReferenceListPagination, useReferenceListPagination } from "./ReferenceListPagination.js";
import { ResultIdCopy } from "./ResultIdCopy.js";
import { LaunchComparisonScreen, type LaunchComparisonSession } from "./LaunchComparisonCard.js";
import {
  ChartsTab,
  ErrorsTab,
  LaunchProgressBar,
  OverviewTab,
  ResultsTab
} from "./LaunchesReferenceTabs.js";
import { ThqlSearchPanel } from "./ThqlSearchPanel.js";

import "./LaunchesReferenceScreen.css";
import "./LaunchesResultPagination.css";
import "./LaunchesResultHistory.css";
import "./LaunchesWorkspace.css";
import "./LaunchesReportLayout.css";
import "./LaunchesReferenceOverview.css";
import "./LaunchesReferenceSummary.css";
import "./LaunchesNavigation.css";

type LaunchView = "list" | "detail";
const rememberedResultListLimit = 32;
const tabIcons = {
  overview: LayoutDashboard,
  results: ListChecks,
  errors: TriangleAlert,
  charts: ChartColumn,
  comparison: GitCompareArrows
};

function rememberResultListValue<T>(values: Map<string, T>, key: string, value: T) {
  values.delete(key);
  values.set(key, value);
  if (values.size > rememberedResultListLimit) {
    const oldestKey = values.keys().next().value;
    if (oldestKey !== undefined) {
      values.delete(oldestKey);
    }
  }
}

export type { LaunchTab, ResultReportTab } from "./LaunchesReferenceModel.js";

export function LaunchesReferenceScreen({
  integrationProviders = [],
  launchDetailLoading = false,
  launchItems,
  launchPage,
  launchPageIndex = 0,
  launchPageSize = 25,
  launchListLoading = false,
  launchListPartial,
  loadingScope,
  onOpenLaunch,
  onOpenLaunchStatus,
  onOpenLaunchList,
  onLaunchPageIndexChange,
  onLaunchPageSizeChange,
  onLaunchQueryChange,
  onOpenResult,
  onOpenResultTab,
  onOpenTestCase,
  onOpenTab,
  onRefresh,
  onResultPageIndexChange,
  onResultPageSizeChange,
  onResultQueryChange,
  onResultStatusFilterChange,
  onSelectResult,
  projectId = "ws",
  routeLaunchId,
  routeLaunchTab,
  routeQuery,
  routeResultId,
  routeResultTab,
  resultLoading = false,
  resultPage,
  resultPageIndex = 0,
  resultPageSize = 25,
  resultFilterPending = false,
  resultQuery,
  resultStatusFilter,
  results,
  selectedResultDetail,
  selectedResultId,
  onDeleteLaunch,
  onToggleMuteResult,
  onUnlinkResultDefect
}: {
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  launchDetailLoading?: boolean | undefined;
  launchDetailPartial?: LaunchesReferencePartialState | undefined;
  launchItems: LaunchListItem[];
  launchPage?: WorkspaceListPage | undefined;
  launchPageIndex?: number | undefined;
  launchPageSize?: number | undefined;
  launchListLoading?: boolean | undefined;
  launchListPartial?: LaunchesReferencePartialState | undefined;
  loadingScope?: LaunchesReferenceLoadingScope | LaunchesReferenceLoadingScope[] | undefined;
  onDeleteLaunch?: ((id: string) => void) | undefined;
  onOpenLaunch?: ((id: string) => void) | undefined;
  onOpenLaunchStatus?: ((id: string, status: ResultStatus) => void) | undefined;
  onOpenLaunchList?: (() => void) | undefined;
  onLaunchPageIndexChange?: ((index: number) => void) | undefined;
  onLaunchPageSizeChange?: ((size: number) => void) | undefined;
  onLaunchQueryChange?: ((query: string) => void) | undefined;
  onOpenResult?: ((id: string, launchId?: string) => void) | undefined;
  onOpenResultTab?: ((tab: string) => void) | undefined;
  onOpenTestCase?: ((testCaseId: string) => void) | undefined;
  onOpenTab?: ((tab: string, queryOverride?: string) => void) | undefined;
  onRefresh?: (() => void) | undefined;
  onResultPageIndexChange?: ((index: number) => void) | undefined;
  onResultPageSizeChange?: ((size: number) => void) | undefined;
  onResultQueryChange?: ((query: string) => void) | undefined;
  onResultStatusFilterChange?: ((status: ResultStatus | undefined) => void) | undefined;
  onSelectResult?: ((id: string) => void) | undefined;
  onToggleMuteResult?: ((id: string) => void) | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
  projectId?: string | undefined;
  routeLaunchId?: string | undefined;
  routeLaunchTab?: string | undefined;
  routeQuery?: string | undefined;
  routeResultId?: string | undefined;
  routeResultTab?: string | undefined;
  resultLoading?: boolean | undefined;
  resultPage?: LaunchResultPage | undefined;
  resultPageIndex?: number | undefined;
  resultPageSize?: number | undefined;
  resultFilterPending?: boolean | undefined;
  resultQuery?: string | undefined;
  resultStatusFilter?: ResultStatus | undefined;
  resultPartial?: LaunchesReferencePartialState | undefined;
  results: TestResult[];
  selectedResultDetail?: TestResult | undefined;
  selectedResultId?: string | undefined;
}) {
  const [activeTab, setActiveTab] = useState<LaunchTab>(
    routeResultId !== undefined ? "results" : parseLaunchTab(routeLaunchTab)
  );
  const [query, setQuery] = useState(routeQuery ?? "");
  const queryRef = useRef(query);
  queryRef.current = query;
  const previousRouteLaunchIdRef = useRef(routeLaunchId);
  const [launchQuery, setLaunchQuery] = useState("");
  const [activeLaunchFilterId, setActiveLaunchFilterId] = useState<string | undefined>();
  const [activeResultFilterId, setActiveResultFilterId] = useState<string | undefined>();
  const [statusFilter, setStatusFilter] = useState<ResultStatus | undefined>();
  const [comparisonSessions, setComparisonSessions] = useState<
    Record<string, LaunchComparisonSession>
  >({});
  const [selectedLaunchId, setSelectedLaunchId] = useState(
    routeLaunchId ?? launchItems[0]?.id ?? ""
  );
  const [localSelectedResultId, setLocalSelectedResultId] = useState(selectedResultId ?? "");
  const [view, setView] = useState<LaunchView>(routeLaunchId !== undefined ? "detail" : "list");
  const launchTabsRef = useRef<HTMLElement | null>(null);
  const [launchTabEdges, setLaunchTabEdges] = useState({
    left: false,
    right: false
  });
  const tabBodyRef = useRef<HTMLDivElement | null>(null);
  const resultListPositionsRef = useRef(new Map<string, number>());
  const resultListSelectionsRef = useRef(new Map<string, string>());
  const effectiveSelectedResultId = selectedResultId ?? localSelectedResultId;
  const selectedResultLaunchId = useMemo(
    () =>
      findLaunchIdForResult(results, effectiveSelectedResultId) ??
      (selectedResultDetail?.id === effectiveSelectedResultId
        ? selectedResultDetail.launchId
        : undefined),
    [effectiveSelectedResultId, results, selectedResultDetail]
  );

  const effectiveSelectedLaunchId = routeLaunchId ?? selectedLaunchId;
  const selectedLaunch =
    routeLaunchId === undefined
      ? (launchItems.find((item) => item.id === effectiveSelectedLaunchId) ??
        launchItems.find((item) => item.id === selectedResultLaunchId) ??
        launchItems[0])
      : launchItems.find((item) => item.id === routeLaunchId);
  const launchResults = selectedLaunch ? getLaunchResults(results, selectedLaunch) : [];
  const filteredResults = useMemo(
    () =>
      resultPage === undefined ? filterResults(launchResults, query, statusFilter) : launchResults,
    [launchResults, query, resultPage, statusFilter]
  );
  const launchQueryIsThql = isLikelyThqlQuery(launchQuery);
  const filteredLaunchItems = useMemo(
    () =>
      launchPage !== undefined && !launchQueryIsThql
        ? launchItems
        : filterLaunchItems(launchItems, launchQuery),
    [launchItems, launchPage, launchQuery, launchQueryIsThql]
  );
  const resultListNavigationKey = JSON.stringify([
    selectedLaunch?.id,
    resultPageIndex,
    resultPageSize,
    query.trim(),
    statusFilter
  ]);
  const rememberedSelectionId = resultListSelectionsRef.current.get(resultListNavigationKey);
  const requestedSelectedResultId =
    routeResultId ??
    (rememberedSelectionId !== undefined &&
    launchResults.some((result) => result.id === rememberedSelectionId)
      ? rememberedSelectionId
      : effectiveSelectedResultId);
  const detailedSelectedResult =
    selectedResultDetail?.id === requestedSelectedResultId &&
    selectedResultDetail.launchId === selectedLaunch?.id
      ? selectedResultDetail
      : undefined;
  const selectedResult =
    detailedSelectedResult ??
    launchResults.find((result) => result.id === requestedSelectedResultId) ??
    (routeResultId === undefined
      ? (findMostUsefulLaunchResult(launchResults) ?? launchResults[0])
      : undefined);
  const resultsUpdating =
    resultFilterPending ||
    (routeQuery !== undefined && routeQuery !== query) ||
    (resultQuery ?? "") !== query ||
    resultStatusFilter !== statusFilter;
  const isLaunchListLoading = launchListLoading || hasLoadingScope(loadingScope, "launch-list");
  const isLaunchDetailLoading =
    launchDetailLoading || hasLoadingScope(loadingScope, "launch-detail");
  const isResultLoading = resultLoading || hasLoadingScope(loadingScope, "result");
  const rememberCurrentResultListPosition = () => {
    const list = tabBodyRef.current?.querySelector<HTMLElement>(".launches-reference-result-table");
    if (list !== undefined && list !== null) {
      rememberResultListValue(
        resultListPositionsRef.current,
        resultListNavigationKey,
        list.scrollTop
      );
    }
  };

  const updateLaunchTabEdges = useCallback(() => {
    const tabs = launchTabsRef.current;
    const buttons = tabs?.querySelectorAll<HTMLButtonElement>("button");
    if (!tabs || !buttons || buttons.length === 0) return;
    const viewport = tabs.getBoundingClientRect();
    const left = buttons[0]!.getBoundingClientRect().left < viewport.left - 2;
    const right = buttons[buttons.length - 1]!.getBoundingClientRect().right > viewport.right + 2;
    setLaunchTabEdges((current) =>
      current.left === left && current.right === right ? current : { left, right }
    );
  }, []);

  useLayoutEffect(() => {
    const tabs = launchTabsRef.current;
    const active = tabs?.querySelector<HTMLElement>('button[aria-current="page"]');
    if (!tabs || !active) return;

    const alignActiveTab = () => {
      const tabsRect = tabs.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const activeLeft = tabs.scrollLeft + activeRect.left - tabsRect.left;
      tabs.scrollLeft = activeLeft - (tabs.clientWidth - activeRect.width) / 2;
      updateLaunchTabEdges();
    };
    alignActiveTab();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", alignActiveTab);
      return () => window.removeEventListener("resize", alignActiveTab);
    }
    const observer = new ResizeObserver(alignActiveTab);
    observer.observe(tabs);
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeTab, view, updateLaunchTabEdges]);

  useLayoutEffect(() => {
    if (activeTab !== "results" || view !== "detail") {
      return;
    }

    const list = tabBodyRef.current?.querySelector<HTMLElement>(".launches-reference-result-table");
    if (list === undefined || list === null) {
      return;
    }

    const savedPosition = resultListPositionsRef.current.get(resultListNavigationKey);
    if (savedPosition !== undefined) {
      list.scrollTop = savedPosition;
    } else if (routeResultId !== undefined) {
      const selectedRow = list.querySelector<HTMLElement>("button.selected");
      if (selectedRow !== null) {
        const listRect = list.getBoundingClientRect();
        const rowRect = selectedRow.getBoundingClientRect();
        list.scrollTop +=
          rowRect.top - listRect.top - (list.clientHeight - selectedRow.clientHeight) / 2;
      } else {
        list.scrollTop = 0;
      }
    } else {
      list.scrollTop = 0;
    }

    const rememberPosition = () => {
      if (list.querySelector(":scope > button") !== null) {
        rememberResultListValue(
          resultListPositionsRef.current,
          resultListNavigationKey,
          list.scrollTop
        );
      }
    };
    list.addEventListener("scroll", rememberPosition, { passive: true });
    return () => {
      list.removeEventListener("scroll", rememberPosition);
    };
  }, [activeTab, filteredResults.length, resultListNavigationKey, routeResultId, view]);
  useEffect(() => {
    if (routeResultId === undefined) {
      setActiveTab(parseLaunchTab(routeLaunchTab));
    }
  }, [routeLaunchTab, routeResultId]);

  useEffect(() => {
    const launchChanged = previousRouteLaunchIdRef.current !== routeLaunchId;
    previousRouteLaunchIdRef.current = routeLaunchId;
    if (launchChanged || queryRef.current !== (routeQuery ?? "")) {
      setQuery(routeQuery ?? "");
      setStatusFilter(undefined);
      setActiveResultFilterId(undefined);
    }
    if (routeQuery !== undefined) {
      setActiveTab("results");
    }
  }, [routeLaunchId, routeQuery]);

  useEffect(() => {
    if (resultQuery !== query) {
      onResultQueryChange?.(query);
    }
  }, [onResultQueryChange, query, resultQuery]);

  useEffect(() => {
    if (resultStatusFilter !== statusFilter) {
      onResultStatusFilterChange?.(statusFilter);
    }
  }, [onResultStatusFilterChange, resultStatusFilter, statusFilter]);

  const openResultReport = (id: string, launchId?: string, tab: LaunchTab = "results") => {
    rememberCurrentResultListPosition();
    if (launchId === undefined || launchId === selectedLaunch?.id) {
      rememberResultListValue(resultListSelectionsRef.current, resultListNavigationKey, id);
    }
    setLocalSelectedResultId(id);
    setActiveTab(launchId === undefined ? tab : "results");
    onSelectResult?.(id);
    onOpenResult?.(id, launchId ?? selectedLaunch?.id);
  };

  const openResultsByStatus = (status: ResultStatus) => {
    const statusQuery = `status = ${JSON.stringify(status)}`;
    setStatusFilter(undefined);
    setQuery(statusQuery);
    setActiveResultFilterId(undefined);
    setActiveTab("results");
    onOpenTab?.("results", statusQuery);
  };

  const openAllProblemResults = () => {
    const problemQuery = 'status in ["failed", "broken"]';
    setQuery(problemQuery);
    setStatusFilter(undefined);
    setActiveResultFilterId(undefined);
    setActiveTab("results");
    onOpenTab?.("results", problemQuery);
  };

  const openResultsByTag = (tag: string) => {
    const tagQuery = `tag = ${JSON.stringify(tag)}`;
    const firstMatchingResult = launchResults.find((result) => result.tags.includes(tag));
    setQuery(tagQuery);
    setStatusFilter(undefined);
    setActiveResultFilterId(undefined);
    setActiveTab("results");
    onOpenTab?.("results", tagQuery);

    if (firstMatchingResult !== undefined) {
      setLocalSelectedResultId(firstMatchingResult.id);
      onSelectResult?.(firstMatchingResult.id);
    }
  };

  const openAllResults = () => {
    setStatusFilter(undefined);
    setQuery("");
    setActiveTab("results");
    onOpenTab?.("results", "");
  };

  const changeResultPageIndex = (index: number) => {
    rememberCurrentResultListPosition();
    onOpenTab?.("results");
    onResultPageIndexChange?.(index);
  };

  const changeResultQuery = (nextQuery: string) => {
    if (nextQuery === query) {
      return;
    }
    setQuery(nextQuery);
    if (routeResultId !== undefined || routeQuery !== undefined) {
      onOpenTab?.("results", nextQuery);
    }
  };

  const changeResultStatusFilter = (status: ResultStatus | undefined) => {
    if (status === statusFilter) {
      return;
    }
    setStatusFilter(status);
    if (routeResultId !== undefined || routeQuery !== undefined) {
      onOpenTab?.("results", "");
    }
  };

  const changeResultPageSize = (size: number) => {
    rememberCurrentResultListPosition();
    onOpenTab?.("results");
    onResultPageSizeChange?.(size);
  };

  const openLaunchDetail = (launchId: string) => {
    setSelectedLaunchId(launchId);
    setActiveTab("overview");
    setQuery("");
    setStatusFilter(undefined);
    setView("detail");
    onOpenLaunch?.(launchId);
  };

  const openLaunchList = () => {
    rememberCurrentResultListPosition();
    setView("list");
    onOpenLaunchList?.();
  };

  const actorId =
    typeof window === "undefined"
      ? "admin"
      : (window.localStorage.getItem("testhistory.actorId") ?? "admin");

  useEffect(() => {
    if (selectedResultId !== undefined) {
      setLocalSelectedResultId(selectedResultId);
    }
  }, [selectedResultId]);

  useEffect(() => {
    if (routeLaunchId !== undefined) {
      setSelectedLaunchId(routeLaunchId);
      setView("detail");
      return;
    }

    if (routeResultId === undefined) {
      setView("list");
    }
  }, [routeLaunchId, routeResultId]);

  useEffect(() => {
    if (routeResultId === undefined) {
      return;
    }

    if (selectedResultLaunchId !== undefined) {
      setSelectedLaunchId(selectedResultLaunchId);
    }
    setActiveTab((currentTab) => (currentTab === "errors" ? "errors" : "results"));
    setView("detail");
  }, [routeResultId, selectedResultLaunchId]);

  useEffect(() => {
    if (selectedResultLaunchId !== undefined) {
      setSelectedLaunchId(selectedResultLaunchId);
      return;
    }

    if (selectedLaunchId === "" || !launchItems.some((item) => item.id === selectedLaunchId)) {
      setSelectedLaunchId(launchItems[0]?.id ?? "");
    }
  }, [launchItems, selectedLaunchId, selectedResultLaunchId]);

  if (selectedLaunch === undefined && !isLaunchListLoading && !isLaunchDetailLoading) {
    return (
      <section className="launches-reference-page" aria-label="Запуски">
        <div className="launches-reference-state-empty">
          <strong>{routeLaunchId === undefined ? "Запуски не найдены" : "Запуск не найден"}</strong>
          <span>
            {routeLaunchId === undefined
              ? "Отчет появится после загрузки запусков."
              : "Проверьте ссылку или выберите другой запуск в списке."}
          </span>
        </div>
      </section>
    );
  }

  if (selectedLaunch === undefined) {
    return (
      <section className="launches-reference-page" aria-label="Запуски">
        <article className="launches-reference-frame">
          <ReferenceRouteState
            kind="loading"
            title="Загружаем запуск"
            text="Данные выбранного запуска еще подтягиваются. Уже загруженные разделы не считаются полным отчетом."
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
        onSelectLaunchStatus={(launchId, status) => {
          setSelectedLaunchId(launchId);
          setQuery(`status = ${JSON.stringify(status)}`);
          setStatusFilter(undefined);
          setActiveTab("results");
          setView("detail");
          onOpenLaunchStatus?.(launchId, status);
        }}
        partial={launchListPartial}
        loading={isLaunchListLoading}
        totalCount={
          launchQueryIsThql ? filteredLaunchItems.length : (launchPage?.total ?? launchItems.length)
        }
      />
    );
  }

  const primaryTabs = launchTabs;
  const scrollTabs = (direction: -1 | 1) => {
    const tabs = launchTabsRef.current;
    if (tabs) tabs.scrollBy({ left: direction * tabs.clientWidth * 0.6 });
  };
  const openLaunchSection = (tab: LaunchTab, baselineId?: string) => {
    if (activeTab === "results") rememberCurrentResultListPosition();
    if (
      tab === "comparison" &&
      baselineId &&
      comparisonSessions[selectedLaunch.id]?.baselineId !== baselineId
    ) {
      setComparisonSessions((current) => ({ ...current, [selectedLaunch.id]: { baselineId } }));
    }
    setActiveTab(tab);
    onOpenTab?.(tab);
  };

  return (
    <section className="launches-reference-page" aria-label="Запуски">
      <header className="launches-reference-crumbs">
        <nav className="launches-reference-crumbs-nav" aria-label="Путь к запуску">
          <a href="#launch" onClick={openLaunchList}>
            <span>Запуски</span>
          </a>
          <ChevronRight aria-hidden="true" size={16} />
          {activeTab === "overview" ? (
            <span
              className="launches-reference-crumbs-current launches-reference-crumbs-launch"
              aria-current="page"
            >
              Обзор
            </span>
          ) : (
            <>
              <button
                className="launches-reference-crumbs-launch-link"
                type="button"
                title={`Обзор запуска: ${selectedLaunch.name}`}
                onClick={() => {
                  rememberCurrentResultListPosition();
                  setActiveTab("overview");
                  onOpenTab?.("overview");
                }}
              >
                {selectedLaunch.name}
              </button>
              <ChevronRight aria-hidden="true" size={16} />
              <span className="launches-reference-crumbs-current" aria-current="page">
                {launchTabs.find((tab) => tab.id === activeTab)?.label}
              </span>
            </>
          )}
        </nav>

        <div className="launches-reference-heading-row">
          <div className="launches-reference-heading">
            <div className="launches-reference-heading-title">
              <h1 title={selectedLaunch.name}>{selectedLaunch.name}</h1>
              <span className={`launches-reference-state state-${selectedLaunch.state}`}>
                {launchStateLabels[selectedLaunch.state] ?? selectedLaunch.state}
              </span>
            </div>
            <div className="launches-reference-heading-meta">
              <ResultIdCopy compact label="ID" resultId={selectedLaunch.id} />
              {selectedLaunch.createdAt ? (
                <>
                  <span className="launches-reference-heading-separator" aria-hidden="true">
                    ·
                  </span>
                  <time dateTime={selectedLaunch.createdAt}>
                    Создан: {formatHistoryDate(selectedLaunch.createdAt)}
                  </time>
                </>
              ) : null}
            </div>
          </div>

          <div className="launches-reference-status-tools">
            {onRefresh !== undefined ? (
              <button
                className="launches-reference-secondary-action"
                type="button"
                title="Обновить данные запуска после внешней загрузки или закрытия"
                onClick={onRefresh}
              >
                <RefreshCw aria-hidden="true" focusable="false" size={15} strokeWidth={2.2} />
                <span>Обновить</span>
              </button>
            ) : null}
            {onDeleteLaunch !== undefined ? (
              <button
                className="launches-reference-danger-action"
                type="button"
                title="Удалить запуск вместе со всеми результатами и вложениями"
                onClick={() => onDeleteLaunch(selectedLaunch.id)}
              >
                <Trash2 aria-hidden="true" focusable="false" size={15} strokeWidth={2.2} />
                <span>Удалить</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <article className="launches-reference-frame">
        <div className="launches-reference-section-bar">
          {launchTabEdges.left ? (
            <button
              type="button"
              className="launches-reference-tab-edge is-left"
              aria-label="Прокрутить вкладки влево"
              onClick={() => scrollTabs(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          ) : null}
          <nav
            className="launches-reference-tabs launches-reference-tabs--top"
            aria-label="Разделы запуска"
            ref={launchTabsRef}
            onScroll={updateLaunchTabEdges}
          >
            {primaryTabs.map((tab) => {
              const active = activeTab === tab.id;
              const Icon = tabIcons[tab.id];

              return (
                <button
                  aria-current={active ? "page" : undefined}
                  data-tab-id={tab.id}
                  key={tab.id}
                  type="button"
                  onClick={() => openLaunchSection(tab.id)}
                >
                  <Icon aria-hidden="true" size={16} />
                  {tab.label}
                </button>
              );
            })}
          </nav>
          {launchTabEdges.right ? (
            <button
              type="button"
              className="launches-reference-tab-edge is-right"
              aria-label="Прокрутить вкладки вправо"
              onClick={() => scrollTabs(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="launches-reference-tab-body" ref={tabBodyRef}>
          {isLaunchDetailLoading && launchResults.length === 0 ? (
            <ReferenceRouteState
              compact
              kind="loading"
              title="Загружаем детали запуска"
              text="Панели показывают уже доступные данные и не считаются полным отчетом."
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
              initialSession={comparisonSessions[selectedLaunch.id]}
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
                setComparisonSessions((current) => ({
                  ...current,
                  [selectedLaunch.id]: session
                }))
              }
            />
          ) : null}
        </div>
      </article>
    </section>
  );
}

function LaunchListView({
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
    ? launchPageSize === 50 || launchPageSize === 100
      ? launchPageSize
      : 25
    : localPagination.pageSize;
  const setPage = serverPagination ? onLaunchPageIndexChange : localPagination.setPage;
  const setPageSize = serverPagination ? onLaunchPageSizeChange : localPagination.setPageSize;
  const visibleLaunchItems = serverPagination
    ? launchItems
    : launchItems.slice(page * pageSize, (page + 1) * pageSize);
  const partialMessage = getPartialStateMessage(
    partial,
    "Показана загруженная часть списка запусков. Полный объем еще не подтвержден."
  );

  return (
    <section className="launches-reference-page launches-reference-list-page" aria-label="Запуски">
      <article className="launches-reference-list-frame">
        <header className="launches-reference-list-head">
          <h1>
            <span>Запуски</span>
            <span
              className="launches-reference-list-count"
              title={partialMessage === undefined ? "Всего запусков" : "Загружено запусков"}
            >
              {totalCount.toLocaleString("ru-RU")}
            </span>
          </h1>
          <div className="launches-reference-list-actions">
            {onRefresh !== undefined ? (
              <button
                type="button"
                title="Обновить список запусков после внешней загрузки"
                onClick={onRefresh}
              >
                <RefreshCw aria-hidden="true" focusable="false" size={18} strokeWidth={2.2} />
                Обновить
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
              title="Загружаем список запусков"
              text="Показываем уже доступные строки, без предположения о полном количестве запусков."
            />
          ) : null}
          {partialMessage !== undefined ? (
            <ReferenceRouteState
              compact
              kind="partial"
              title="Список загружен частично"
              text={partialMessage}
            />
          ) : null}
          {localFilterNotice ? (
            <div className="launches-reference-list-window-note" role="status">
              THQL-фильтр применяется к текущей странице запусков.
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
                  aria-label={`Открыть запуск ${launch.name}, ID ${launch.id}`}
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
                        <small>Создан</small>
                        <time dateTime={launch.createdAt}>
                          {formatHistoryDate(launch.createdAt)}
                        </time>
                      </span>
                    ) : null}
                    {branch ? (
                      <span>
                        <GitBranch size={14} aria-hidden="true" />
                        <small>Ветка</small>
                        <em>{branch}</em>
                      </span>
                    ) : null}
                    {launch.build ? (
                      <span>
                        <small>Сборка</small>
                        <em>{launch.build}</em>
                      </span>
                    ) : null}
                    {metadataItems.length > 0 ? (
                      <span>
                        <small>Метки</small>
                        <span className="launches-reference-list-tags">
                          {metadataItems.map((tag) => (
                            <em key={tag}>{tag}</em>
                          ))}
                        </span>
                      </span>
                    ) : null}
                    <small className="launches-reference-list-id">ID {launch.id}</small>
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
              <strong>Запуски не найдены</strong>
              <span>Очистите поиск или дождитесь новых результатов.</span>
            </div>
          ) : null}
        </div>
        {totalCount > 0 && setPage !== undefined && setPageSize !== undefined ? (
          <ReferenceListPagination
            count={totalCount}
            label="Запуски"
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
