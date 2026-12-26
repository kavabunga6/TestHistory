import { findLaunchIdForResult } from "../workspaceRouting.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type {
  LaunchListItem,
  LaunchResultPage,
  ResultStatus,
  TestResult,
  WorkspaceListPage
} from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";

import {
  filterLaunchItems,
  filterResults,
  findMostUsefulLaunchResult,
  getLaunchResults,
  hasLoadingScope,
  parseLaunchTab,
  type LaunchesReferenceLoadingScope,
  type LaunchesReferencePartialState,
  type LaunchTab
} from "./LaunchesReferenceModel.js";

import { rememberResultListValue } from "./launchNavigationCache.js";
export type LaunchScreenProps = {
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
};

type LaunchView = "list" | "detail";
export function useLaunchNavigation({
  launchDetailLoading = false,
  launchItems,
  launchPage,
  launchListLoading = false,
  loadingScope,
  onOpenLaunch,
  onOpenLaunchStatus,
  onOpenLaunchList,
  onOpenResult,
  onOpenTab,
  onResultPageIndexChange,
  onResultPageSizeChange,
  onResultQueryChange,
  onResultStatusFilterChange,
  onSelectResult,
  routeLaunchId,
  routeLaunchTab,
  routeQuery,
  routeResultId,
  resultLoading = false,
  resultPage,
  resultPageIndex = 0,
  resultPageSize = 25,
  resultFilterPending = false,
  resultQuery,
  resultStatusFilter,
  results,
  selectedResultDetail,
  selectedResultId
}: LaunchScreenProps) {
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
  const [selectedLaunchId, setSelectedLaunchId] = useState(
    routeLaunchId ?? launchItems[0]?.id ?? ""
  );
  const [localSelectedResultId, setLocalSelectedResultId] = useState(selectedResultId ?? "");
  const [view, setView] = useState<LaunchView>(routeLaunchId !== undefined ? "detail" : "list");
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

  const selectLaunchStatus = (launchId: string, status: ResultStatus) => {
    setSelectedLaunchId(launchId);
    setQuery(`status = ${JSON.stringify(status)}`);
    setStatusFilter(undefined);
    setActiveTab("results");
    setView("detail");
    onOpenLaunchStatus?.(launchId, status);
  };
  return {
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
  };
}
