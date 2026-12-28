import { workspaceText } from "./i18n/workspaceText.js";
import { useWorkspacePagination } from "./useWorkspacePagination.js";
import { mergeLaunchResultDetail } from "./workspaceResultState.js";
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
  workspaceInitialHistoryLimit
} from "./m1Workspace.js";
import type { TestResult } from "./m1Workspace.js";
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
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const refreshRef = useRef<
    { controller: AbortController; resultId: string | undefined } | undefined
  >(undefined);
  const detailRef = useRef<AbortController | undefined>(undefined);
  const cancelReads = useCallback(() => {
    refreshRef.current?.controller.abort();
    refreshRef.current = undefined;
    detailRef.current?.abort();
    detailRef.current = undefined;
  }, []);
  const {
    caseView,
    caseFolder,
    debouncedListQuery,
    debouncedResultQuery,
    listPageIndex,
    listPageSize,
    listQuery,
    resultPageIndex,
    resultPageSize,
    resultQuery,
    resultStatusFilter,
    setResultPageIndex,
    setResultPageSize,
    setResultQuery,
    setResultStatusFilter,
    setListPageIndex,
    setListPageSize,
    setListQuery,
    selectFolder
  } = useWorkspacePagination(
    route,
    projectId,
    authenticationIdentity,
    setWorkspaceLoading,
    cancelReads
  );
  // The list and a case share filters, but a resolved card is only valid for its own URL.
  const caseRoute =
    caseView !== undefined && projectId !== null
      ? JSON.stringify([authenticationIdentity, projectId, caseView, route.testCaseId])
      : undefined;
  const [loadedCaseRoute, setLoadedCaseRoute] = useState<string>();
  const pendingCaseRoute = caseRoute !== undefined && loadedCaseRoute !== caseRoute;
  const refreshWorkspace = useCallback(
    async (options: RefreshWorkspaceOptions = {}) => {
      cancelReads();
      // These screens load their own project data and never consume launch results.
      if (
        projectId === null ||
        ["runs", "projects", "settings", "automation", "operations"].includes(route.mode) ||
        (route.mode === "analytics" && route.analyticsTab === "stability")
      ) {
        setLoadedCaseRoute(undefined);
        setWorkspace(emptyM1Workspace);
        setSelectedId("");
        setWorkspaceLoading(false);
        return;
      }
      const controller = new AbortController();
      const { signal } = controller;
      refreshRef.current = { controller, resultId: options.focusResultId ?? route.resultId };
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
          signal,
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
        if (signal.aborted) {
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
        if (signal.aborted) {
          return;
        }
        controller.abort();
        console.error("Workspace refresh failed", error);
        setLoadedCaseRoute(caseRoute);
        setWorkspace(emptyM1Workspace);
        setSelectedId("");
        setApiState({
          loading: false,
          error: toUserErrorMessage(error, workspaceText.cannotRefreshWorkspace)
        });
      } finally {
        if (refreshRef.current?.controller === controller) {
          refreshRef.current = undefined;
          setWorkspaceLoading(false);
        }
      }
    },
    [
      cancelReads,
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
      route.analyticsTab,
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
    return cancelReads;
  }, [
    cancelReads,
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
    route.analyticsTab,
    route.testCaseId
  ]);

  useEffect(() => cancelReads, [cancelReads]);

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
    // During an initial page load, a new result must supersede its whole read chain.
    if (refreshRef.current && route.mode === "launch" && launchId) {
      if (refreshRef.current.resultId !== resultId) void refreshWorkspaceRef.current();
      return;
    }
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
    const controller = new AbortController();
    const { signal } = controller;
    detailRef.current = controller;
    void loadLaunchResultDetail(launchId, resultId, historyProjectId, signal)
      .then((detail) => {
        if (signal.aborted) {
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
          const mergedDetail = mergeLaunchResultDetail(existing, detail);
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
        if (signal.aborted) {
          return;
        }
        setApiState({
          loading: false,
          error: toUserErrorMessage(error, workspaceText.cannotLoadResultDetails)
        });
      });
    return () => {
      controller.abort();
      if (detailRef.current === controller) detailRef.current = undefined;
    };
  }, [authenticationIdentity, projectId, route.launchId, route.mode, route.resultId, setApiState]);

  return {
    caseFolders: {
      path: caseFolder,
      items: workspace.caseFolders ?? [],
      pending: listQuery !== debouncedListQuery,
      select: selectFolder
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
