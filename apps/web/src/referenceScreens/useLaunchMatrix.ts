import { useEffect, useRef, useState } from "react";

import { getJson } from "../apiHttp.js";
import type { LaunchListItem } from "../m1Workspace.js";
import { type ReferenceListPageSize } from "./ReferenceListPagination.js";
export type MatrixFocus = "all" | "problems" | "changed";
export type MatrixPoint = { resultUuid: string; status: string; durationMs?: number };

export type LaunchComparisonMatrixReadModel = {
  kind: "launch-comparison-matrix";
  launches: Array<{
    id: string;
    name: string;
    createdAt: string;
    metrics: { total: number; passRate: number | null };
  }>;
  summary: {
    testCases: number;
    currentProblems: number;
    changed: number;
    new: number;
    removed: number;
  };
  page: { limit: number; offset: number; returned: number; total: number; hasMore: boolean };
  rows: Array<{
    testCaseId: string;
    name: string;
    points: Array<MatrixPoint | null>;
    changed: boolean;
    currentProblem: boolean;
  }>;
};

export type LaunchComparisonMatrixSession = {
  selectedIds: string[];
  matrix?: LaunchComparisonMatrixReadModel;
  focus: MatrixFocus;
  page: number;
  pageSize: ReferenceListPageSize;
};

export function useLaunchMatrix(
  initialSession: LaunchComparisonMatrixSession,
  launch: LaunchListItem,
  candidates: LaunchListItem[],
  onSessionChange: (session: LaunchComparisonMatrixSession) => void
) {
  const [selectedIds, setSelectedIds] = useState(initialSession.selectedIds);
  const [search, setSearch] = useState("");
  const [matrix, setMatrix] = useState(initialSession.matrix);
  const [focus, setFocus] = useState<MatrixFocus>(initialSession.focus);
  const [page, setPage] = useState(initialSession.page);
  const [pageSize, setPageSize] = useState(initialSession.pageSize);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    initialSession.matrix === undefined ? "idle" : "ready"
  );
  const [pickerOpen, setPickerOpen] = useState(initialSession.matrix === undefined);
  const requestController = useRef<AbortController | undefined>(undefined);

  useEffect(() => () => requestController.current?.abort(), []);

  const updateSelection = (id: string) => {
    requestController.current?.abort();
    const nextIds = selectedIds.includes(id)
      ? selectedIds.filter((selected) => selected !== id)
      : [...selectedIds, id];
    setSelectedIds(nextIds);
    setMatrix(undefined);
    setState("idle");
    setFocus("all");
    setPage(0);
    onSessionChange({ selectedIds: nextIds, focus: "all", page: 0, pageSize });
  };

  const requestMatrix = async (nextPage = page, nextSize = pageSize, nextFocus = focus) => {
    if (launch.projectId === undefined || selectedIds.length === 0) return;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setPage(nextPage);
    setPageSize(nextSize);
    setFocus(nextFocus);
    setMatrix(undefined);
    setState("loading");
    onSessionChange({ selectedIds, focus: nextFocus, page: nextPage, pageSize: nextSize });
    const orderedIds = [...selectedIds].sort((left, right) => {
      const leftDate = Date.parse(candidates.find((item) => item.id === left)?.createdAt ?? "");
      const rightDate = Date.parse(candidates.find((item) => item.id === right)?.createdAt ?? "");
      return (
        (Number.isFinite(leftDate) ? leftDate : 0) - (Number.isFinite(rightDate) ? rightDate : 0) ||
        left.localeCompare(right)
      );
    });
    const params = new URLSearchParams({
      launchIds: [...orderedIds, launch.id].join(","),
      focus: nextFocus,
      limit: String(nextSize),
      offset: String(nextPage * nextSize)
    });
    try {
      const value = await getJson<LaunchComparisonMatrixReadModel>(
        `/api/v1/projects/${encodeURIComponent(launch.projectId)}/launches/compare/matrix?${params.toString()}`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setMatrix(value);
      setState("ready");
      setPickerOpen(false);
      onSessionChange({
        selectedIds,
        matrix: value,
        focus: nextFocus,
        page: nextPage,
        pageSize: nextSize
      });
    } catch (error: unknown) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        return;
      setState("error");
      setPickerOpen(true);
    }
  };

  return {
    selectedIds,
    search,
    setSearch,
    matrix,
    focus,
    page,
    pageSize,
    state,
    pickerOpen,
    setPickerOpen,
    updateSelection,
    requestMatrix
  };
}
