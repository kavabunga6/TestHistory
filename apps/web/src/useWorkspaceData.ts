import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";

import type { ApiState } from "./api.js";
import { getDefaultSelectedResultId, getWorkspaceRouteScope } from "./appRoutingHelpers.js";
import {
  emptyM1Workspace,
  loadLaunchResultDetail,
  loadM1Workspace,
  workspaceDefaultResultPageSize,
  workspaceInitialHistoryLimit,
  workspaceInitialLaunchLimit
} from "./m1Workspace.js";
import type { ResultStatus, TestResult } from "./m1Workspace.js";
import { isLikelyThqlQuery } from "./thqlQueryDetection.js";
import { toUserErrorMessage } from "./userFacingErrors.js";
import type { WorkspaceRoute } from "./workspaceRouting.js";

export type RefreshWorkspaceOptions = {
  focusLaunchId?: string | undefined;
  focusResultId?: string | undefined;
};

export function useWorkspaceData(
  route: WorkspaceRoute,
  setApiState: Dispatch<SetStateAction<ApiState>>,
  authenticationIdentity?: string,
  projectId?: string | null
) {
  const [workspace, setWorkspace] = useState(emptyM1Workspace);
  const [selectedId, setSelectedId] = useState(
    route.resultId ?? getDefaultSelectedResultId(emptyM1Workspace.results)
  );
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const refreshSequenceRef = useRef(0);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const paginationScope = `${projectId ?? ""}:${route.launchId ?? ""}`;
  const [resultPagination, setResultPagination] = useState({
    index: 0,
    scope: paginationScope,
    size: workspaceDefaultResultPageSize
  });
  const resultPageSize = resultPagination.size;
  const resultPageIndex = resultPagination.scope === paginationScope ? resultPagination.index : 0;
  const [resultFilter, setResultFilter] = useState<{
    scope: string;
    query: string;
    status?: ResultStatus;
  }>({ scope: paginationScope, query: route.launchQuery ?? "" });
  const resultQuery =
    resultFilter.scope === paginationScope ? resultFilter.query : (route.launchQuery ?? "");
  const resultStatusFilter =
    resultFilter.scope === paginationScope ? resultFilter.status : undefined;
  const caseView = route.mode === "case" ? (route.caseView ?? "current") : undefined;
  const folderScope = JSON.stringify([authenticationIdentity, projectId]);
  const [folder, setFolder] = useState<{ scope: string; path: string }>();
  const caseFolder = caseView && folder?.scope === folderScope ? folder.path : undefined;
  // The list and a case share filters, but a resolved card is only valid for its own URL.
  const caseRoute =
    caseView !== undefined && projectId !== null
      ? JSON.stringify([authenticationIdentity, projectId, caseView, route.testCaseId])
      : undefined;
  const [loadedCaseRoute, setLoadedCaseRoute] = useState<string>();
  const pendingCaseRoute = caseRoute !== undefined && loadedCaseRoute !== caseRoute;
  const listScope = `${projectId ?? ""}:${route.mode}:${caseView ?? ""}`;
  const [listPagination, setListPagination] = useState({
    index: 0,
    scope: listScope,
    size: workspaceInitialLaunchLimit
  });
  const listPageIndex = listPagination.scope === listScope ? listPagination.index : 0;
  const listPageSize =
    listPagination.scope === listScope ? listPagination.size : workspaceInitialLaunchLimit;
  const [listFilter, setListFilter] = useState({ scope: listScope, query: "" });
  const listQuery = listFilter.scope === listScope ? listFilter.query : "";
  const [debouncedListFilter, setDebouncedListFilter] = useState({ scope: listScope, query: "" });
  const debouncedListQuery =
    debouncedListFilter.scope === listScope ? debouncedListFilter.query : "";
  const [debouncedQueryState, setDebouncedQueryState] = useState({
    scope: paginationScope,
    query: route.launchQuery ?? ""
  });
  const debouncedResultQuery =
    debouncedQueryState.scope === paginationScope
      ? debouncedQueryState.query
      : (route.launchQuery ?? "");

  useEffect(() => {
    if (debouncedResultQuery === resultQuery) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQueryState({ scope: paginationScope, query: resultQuery });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [debouncedResultQuery, paginationScope, resultQuery]);

  useEffect(() => {
    if (debouncedListQuery === listQuery) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedListFilter({ scope: listScope, query: listQuery });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [debouncedListQuery, listQuery, listScope]);

  const setListPageSize = useCallback(
    (size: number) => {
      if (size !== 25 && size !== 50 && size !== 100) {
        return;
      }
      if (size !== listPageSize) {
        setListPagination({ index: 0, scope: listScope, size });
      }
    },
    [listPageSize, listScope]
  );

  const setListPageIndex = useCallback(
    (index: number) => {
      if (!Number.isInteger(index) || index < 0 || index === listPageIndex) {
        return;
      }
      setListPagination({ index, scope: listScope, size: listPageSize });
    },
    [listPageIndex, listPageSize, listScope]
  );

  const setListQuery = useCallback(
    (query: string) => {
      if (query === listQuery) {
        return;
      }
      setListFilter({ scope: listScope, query });
      setListPagination({ index: 0, scope: listScope, size: listPageSize });
      refreshSequenceRef.current += 1;
    },
    [listPageSize, listQuery, listScope]
  );

  const setResultPageSize = useCallback(
    (size: number) => {
      if (size !== 25 && size !== 50 && size !== 100) {
        return;
      }
      if (size === resultPageSize) {
        return;
      }
      setWorkspaceLoading(true);
      setResultPagination({ index: 0, scope: paginationScope, size });
    },
    [paginationScope, resultPageSize]
  );

  const setResultPageIndex = useCallback(
    (index: number) => {
      if (!Number.isInteger(index) || index < 0) {
        return;
      }
      if (index === resultPageIndex) {
        return;
      }
      setWorkspaceLoading(true);
      setResultPagination((current) => ({ ...current, index, scope: paginationScope }));
    },
    [paginationScope, resultPageIndex]
  );

  const setResultQuery = useCallback(
    (query: string) => {
      if (query === resultQuery) {
        return;
      }
      setWorkspaceLoading(true);
      setResultFilter((current) => ({
        scope: paginationScope,
        query,
        ...(current.scope === paginationScope && current.status !== undefined
          ? { status: current.status }
          : {})
      }));
      setResultPagination((current) => ({ ...current, index: 0, scope: paginationScope }));
      refreshSequenceRef.current += 1;
    },
    [paginationScope, resultQuery]
  );

  const setResultStatusFilter = useCallback(
    (status: ResultStatus | undefined) => {
      if (status === resultStatusFilter) {
        return;
      }
      setWorkspaceLoading(true);
      setResultFilter((current) => ({
        scope: paginationScope,
        query: current.scope === paginationScope ? current.query : "",
        ...(status !== undefined ? { status } : {})
      }));
      setResultPagination((current) => ({ ...current, index: 0, scope: paginationScope }));
      refreshSequenceRef.current += 1;
    },
    [paginationScope, resultStatusFilter]
  );

  const refreshWorkspace = useCallback(
    async (options: RefreshWorkspaceOptions = {}) => {
      const refreshSequence = refreshSequenceRef.current + 1;
      refreshSequenceRef.current = refreshSequence;
      if (projectId === null || route.mode === "runs") {
        setLoadedCaseRoute(undefined);
        setWorkspace(emptyM1Workspace);
        setSelectedId("");
        setWorkspaceLoading(false);
        return;
      }
      setWorkspaceLoading(true);
      try {
        const focusLaunchId = options.focusLaunchId ?? route.launchId;
        const focusResultId = options.focusResultId ?? route.resultId;
        const loadResultPage = route.mode === "launch" && focusLaunchId !== undefined;
        const loadListPage =
          route.mode === "case" ||
          route.mode === "defects" ||
          (route.mode === "launch" && focusLaunchId === undefined);
        const serverListQuery =
          route.mode !== "case" && isLikelyThqlQuery(debouncedListQuery)
            ? undefined
            : debouncedListQuery.trim() || undefined;
        const nextWorkspace = await loadM1Workspace({
          ...(projectId !== undefined ? { projectId } : {}),
          preferredLaunchId: focusLaunchId,
          preferredResultId: focusResultId,
          preferredTestCaseId: route.testCaseId,
          ...(caseView ? { caseView, includeFolders: !route.testCaseId, caseFolder } : {}),
          preferredDefectId: route.defectId,
          ...(loadListPage
            ? {
                ...(route.mode === "launch"
                  ? {
                      launchPageSize: listPageSize,
                      ...(listPageIndex > 0
                        ? { launchPageCursor: String(listPageIndex * listPageSize) }
                        : {})
                    }
                  : {
                      listPageSize,
                      ...(listPageIndex > 0
                        ? { listPageCursor: String(listPageIndex * listPageSize) }
                        : {})
                    }),
                ...(serverListQuery !== undefined ? { listQuery: serverListQuery } : {})
              }
            : {}),
          ...(loadResultPage
            ? {
                resultPageSize,
                ...(debouncedResultQuery.trim() !== ""
                  ? { resultQuery: debouncedResultQuery }
                  : {}),
                ...(resultStatusFilter !== undefined ? { resultStatusFilter } : {}),
                ...(resultPageIndex > 0
                  ? { resultPageCursor: String(resultPageIndex * resultPageSize) }
                  : {})
              }
            : {}),
          routeScope: getWorkspaceRouteScope({
            ...route,
            launchId: focusLaunchId,
            resultId: focusResultId
          })
        });
        if (refreshSequence !== refreshSequenceRef.current) {
          return;
        }
        const currentListPage =
          route.mode === "case"
            ? nextWorkspace.testCasePage
            : route.mode === "defects"
              ? nextWorkspace.defectPage
              : route.mode === "launch" && focusLaunchId === undefined
                ? nextWorkspace.launchPage
                : undefined;
        if (
          (route.mode !== "case" || route.testCaseId === undefined) &&
          currentListPage !== undefined &&
          currentListPage.total > 0 &&
          currentListPage.offset >= currentListPage.total &&
          listPageIndex > 0
        ) {
          setListPageIndex(Math.ceil(currentListPage.total / listPageSize) - 1);
          return;
        }
        setLoadedCaseRoute(caseRoute);
        setWorkspace(nextWorkspace);
        setApiState((currentState) => {
          const readyState = { ...currentState };
          delete readyState.error;
          return { ...readyState, loading: false };
        });
        if (route.mode === "case") return;
        const routeResultId = route.resultId;
        const selectedFocusResultId = options.focusResultId ?? routeResultId;
        setSelectedId((currentId) =>
          selectedFocusResultId !== undefined &&
          nextWorkspace.results.some((result) => result.id === selectedFocusResultId)
            ? selectedFocusResultId
            : nextWorkspace.results.some((result) => result.id === currentId)
              ? currentId
              : getDefaultSelectedResultId(nextWorkspace.results) || currentId
        );
      } catch (error) {
        if (refreshSequence !== refreshSequenceRef.current) {
          return;
        }
        console.error("Workspace refresh failed", error);
        setLoadedCaseRoute(caseRoute);
        setWorkspace(emptyM1Workspace);
        setSelectedId("");
        setApiState({
          loading: false,
          error: toUserErrorMessage(error, "Не удалось обновить рабочую область.")
        });
      } finally {
        if (refreshSequence === refreshSequenceRef.current) {
          setWorkspaceLoading(false);
        }
      }
    },
    [
      projectId,
      caseRoute,
      caseFolder,
      caseView,
      debouncedResultQuery,
      debouncedListQuery,
      listPageIndex,
      listPageSize,
      resultPageIndex,
      resultPageSize,
      resultStatusFilter,
      route.defectId,
      route.launchId,
      route.mode,
      route.resultId,
      route.testCaseId,
      setListPageIndex,
      setApiState
    ]
  );

  const refreshWorkspaceRef = useRef(refreshWorkspace);
  refreshWorkspaceRef.current = refreshWorkspace;

  useEffect(() => {
    if (route.mode === "launch" && resultQuery !== debouncedResultQuery) {
      return;
    }
    if (
      (route.mode === "case" ||
        route.mode === "defects" ||
        (route.mode === "launch" && route.launchId === undefined)) &&
      listQuery !== debouncedListQuery
    ) {
      return;
    }
    void refreshWorkspaceRef.current();
  }, [
    authenticationIdentity,
    caseFolder,
    caseView,
    debouncedResultQuery,
    debouncedListQuery,
    listPageIndex,
    listPageSize,
    listQuery,
    projectId,
    resultPageIndex,
    resultPageSize,
    resultQuery,
    resultStatusFilter,
    route.defectId,
    route.launchId,
    route.mode,
    route.testCaseId
  ]);

  useEffect(
    () => () => {
      refreshSequenceRef.current += 1;
    },
    []
  );

  useEffect(() => {
    if (route.resultId !== undefined) {
      setSelectedId(route.resultId);
    }
  }, [route.resultId]);

  const previousLaunchId = useRef(route.launchId);
  useEffect(() => {
    const launchId = route.launchId;
    const resultId = route.resultId;
    const sameLaunch = previousLaunchId.current === launchId;
    previousLaunchId.current = launchId;
    if (
      route.mode !== "launch" ||
      !sameLaunch ||
      launchId === undefined ||
      resultId === undefined ||
      workspaceRef.current.testCasePage !== undefined ||
      !workspaceRef.current.launchItems.some((launch) => launch.id === launchId)
    ) {
      return;
    }

    const isSelected = (result: TestResult) =>
      result.id === resultId && (result.launchId === undefined || result.launchId === launchId);
    const row = workspaceRef.current.results.find(isSelected);
    // Missing rows and a full first history page can both lack the latest attempts.
    const hasHistory =
      row?.historyPoints &&
      row.historyPoints.length < workspaceInitialHistoryLimit &&
      row.historyPoints.some(
        (point) => point.launchId === launchId && point.resultUuid === resultId
      );
    const historyProjectId = hasHistory ? undefined : (projectId ?? workspaceRef.current.projectId);
    let active = true;
    void loadLaunchResultDetail(launchId, resultId, historyProjectId)
      .then((detail) => {
        if (!active) {
          return;
        }
        setWorkspace((currentWorkspace) => {
          if (
            (projectId !== undefined && currentWorkspace.projectId !== projectId) ||
            !currentWorkspace.launchItems.some((launch) => launch.id === launchId)
          ) {
            return currentWorkspace;
          }
          const existing = currentWorkspace.results.find(isSelected);
          if (existing === undefined) {
            return { ...currentWorkspace, selectedResultDetail: detail };
          }
          const evidence = detail.historyPoints?.some((point) => point.launchId)
            ? detail
            : existing;
          const mergedDetail = {
            ...existing,
            ...detail,
            history: evidence.history,
            ...(evidence.historyPoints !== undefined
              ? { historyPoints: evidence.historyPoints }
              : {}),
            ...(evidence.retryAttempts !== undefined
              ? { retryAttempts: evidence.retryAttempts }
              : {}),
            ...(existing.historyCompare !== undefined
              ? { historyCompare: existing.historyCompare }
              : {})
          };
          return {
            ...currentWorkspace,
            selectedResultDetail: mergedDetail,
            results: currentWorkspace.results.map((result) =>
              isSelected(result) ? mergedDetail : result
            )
          };
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setApiState({
          loading: false,
          error: toUserErrorMessage(error, "Не удалось загрузить подробности результата.")
        });
      });
    return () => {
      active = false;
    };
  }, [projectId, route.launchId, route.mode, route.resultId, setApiState]);

  return {
    caseFolders: {
      path: caseFolder,
      items: workspace.caseFolders ?? [],
      pending: listQuery !== debouncedListQuery,
      select: (path: string | undefined) => {
        if (caseFolder === path) return;
        refreshSequenceRef.current += 1;
        setWorkspaceLoading(true);
        setFolder(path === undefined ? undefined : { scope: folderScope, path });
        setListPageIndex(0);
      }
    },
    listPageIndex,
    listPageSize,
    listQuery,
    refreshWorkspace,
    resultPageIndex,
    resultPageSize,
    resultFilterPending: route.mode === "launch" && resultQuery !== debouncedResultQuery,
    resultQuery,
    resultStatusFilter,
    selectedId: route.mode === "case" ? (route.testCaseId ?? "") : selectedId,
    setResultPageIndex,
    setResultPageSize,
    setResultQuery,
    setResultStatusFilter,
    setListPageIndex,
    setListPageSize,
    setListQuery,
    setSelectedId,
    setWorkspace,
    workspace:
      pendingCaseRoute || (caseView !== undefined && projectId === null)
        ? emptyM1Workspace
        : workspace,
    workspaceLoading: workspaceLoading || pendingCaseRoute
  };
}
