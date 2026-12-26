import { useCallback, useEffect, useState } from "react";
import {
  workspaceDefaultResultPageSize,
  workspaceInitialLaunchLimit,
  type ResultStatus
} from "./m1Workspace.js";
import type { WorkspaceRoute } from "./workspaceRouting.js";

export function useWorkspacePagination(
  route: WorkspaceRoute,
  projectId: string | null | undefined,
  authenticationIdentity: string | undefined,
  setWorkspaceLoading: (loading: boolean) => void,
  cancelReads: () => void
) {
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
      cancelReads();
    },
    [cancelReads, setWorkspaceLoading, listPageSize, listQuery, listScope]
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
    [cancelReads, setWorkspaceLoading, paginationScope, resultPageSize]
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
    [cancelReads, setWorkspaceLoading, paginationScope, resultPageIndex]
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
      cancelReads();
    },
    [cancelReads, setWorkspaceLoading, paginationScope, resultQuery]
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
      cancelReads();
    },
    [cancelReads, setWorkspaceLoading, paginationScope, resultStatusFilter]
  );

  const selectFolder = (path: string | undefined) => {
    if (caseFolder === path) return;
    cancelReads();
    setWorkspaceLoading(true);
    setFolder(path === undefined ? undefined : { scope: folderScope, path });
    setListPageIndex(0);
  };
  return {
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
  };
}
