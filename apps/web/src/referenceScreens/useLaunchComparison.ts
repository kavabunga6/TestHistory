import { useEffect, useRef, useState } from "react";

import { getJson } from "../apiHttp.js";
import type { LaunchListItem } from "../m1Workspace.js";
import { type LaunchComparisonMatrixSession } from "./useLaunchMatrix.js";

import { type ReferenceListPageSize } from "./ReferenceListPagination.js";

export type LaunchComparisonReadModel = {
  kind: "launch-comparison";
  base: {
    id: string;
    name: string;
    metrics: { passRate: number | null; averageDurationMs: number | null };
  };
  target: {
    id: string;
    name: string;
    metrics: { passRate: number | null; averageDurationMs: number | null };
  };
  summary: {
    new: number;
    removed: number;
    fixed: number;
    regressed: number;
    "status-changed": number;
    unchanged: number;
    durationRegressions: number;
  };
  metricDeltas: { passRate: number | null; averageDurationMs: number | null };
  page?: { limit: number; offset: number; returned: number; total: number; hasMore: boolean };
  rows: Array<{
    testCaseId: string;
    name: string;
    change: "new" | "removed" | "fixed" | "regressed" | "status-changed" | "unchanged";
    durationTrend: "slower" | "faster" | "unchanged" | "unavailable";
    durationDeltaMs?: number;
    base?: { resultUuid: string; status: string; durationMs?: number };
    target?: { resultUuid: string; status: string; durationMs?: number };
  }>;
};

type ComparisonChange = LaunchComparisonReadModel["rows"][number]["change"];
export type ComparisonFilter = "all" | ComparisonChange;

export type LaunchComparisonSession = {
  baselineId: string;
  comparison?: LaunchComparisonReadModel | undefined;
  filter?: ComparisonFilter;
  page?: number;
  pageSize?: ReferenceListPageSize;
  mode?: "pair" | "matrix";
  matrixSession?: LaunchComparisonMatrixSession;
};

export function useLaunchComparison(
  launch: LaunchListItem,
  initialSession: LaunchComparisonSession | undefined,
  onSessionChange: ((session: LaunchComparisonSession) => void) | undefined
) {
  const [baselineId, setBaselineId] = useState(initialSession?.baselineId ?? "");
  const [comparison, setComparison] = useState<LaunchComparisonReadModel | undefined>(
    initialSession?.comparison
  );
  const [comparisonState, setComparisonState] = useState<"idle" | "loading" | "ready" | "error">(
    initialSession?.comparison === undefined ? "idle" : "ready"
  );
  const [filter, setFilter] = useState<ComparisonFilter>(initialSession?.filter ?? "all");
  const [page, setPage] = useState(initialSession?.page ?? 0);
  const [pageSize, setPageSize] = useState<ReferenceListPageSize>(initialSession?.pageSize ?? 25);
  const [mode, setMode] = useState<"pair" | "matrix">(initialSession?.mode ?? "pair");
  const [matrixSession, setMatrixSession] = useState<LaunchComparisonMatrixSession>(
    initialSession?.matrixSession ?? {
      selectedIds: initialSession?.baselineId ? [initialSession.baselineId] : [],
      focus: "all",
      page: 0,
      pageSize: 25
    }
  );
  const requestController = useRef<AbortController | undefined>(undefined);
  const sessionRef = useRef<LaunchComparisonSession>(initialSession ?? { baselineId: "" });

  const persistSession = (update: Partial<LaunchComparisonSession>) => {
    const next = { ...sessionRef.current, ...update };
    sessionRef.current = next;
    onSessionChange?.(next);
  };

  useEffect(() => {
    requestController.current?.abort();
    setBaselineId(initialSession?.baselineId ?? "");
    setComparison(initialSession?.comparison);
    setComparisonState(initialSession?.comparison === undefined ? "idle" : "ready");
    setFilter(initialSession?.filter ?? "all");
    setPage(initialSession?.page ?? 0);
    setPageSize(initialSession?.pageSize ?? 25);
    setMode(initialSession?.mode ?? "pair");
    setMatrixSession(
      initialSession?.matrixSession ?? {
        selectedIds: initialSession?.baselineId ? [initialSession.baselineId] : [],
        focus: "all",
        page: 0,
        pageSize: 25
      }
    );
    sessionRef.current = initialSession ?? { baselineId: "" };
  }, [launch.id]);

  useEffect(() => () => requestController.current?.abort(), []);

  const requestComparison = async (
    nextPage = page,
    nextPageSize = pageSize,
    nextFilter = filter
  ) => {
    if (launch.projectId === undefined || baselineId === "") return;

    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setPage(nextPage);
    setPageSize(nextPageSize);
    setFilter(nextFilter);
    setComparison(undefined);
    setComparisonState("loading");
    persistSession({
      baselineId,
      comparison: undefined,
      filter: nextFilter,
      page: nextPage,
      pageSize: nextPageSize
    });

    try {
      const params = new URLSearchParams({
        baseLaunchId: baselineId,
        targetLaunchId: launch.id,
        limit: String(nextPageSize),
        offset: String(nextPage * nextPageSize)
      });
      if (nextFilter !== "all") params.set("change", nextFilter);
      const value = await getJson<LaunchComparisonReadModel>(
        `/api/v1/projects/${encodeURIComponent(launch.projectId)}/launches/compare?${params.toString()}`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setComparison(value);
      setComparisonState("ready");
      persistSession({
        baselineId,
        comparison: value,
        filter: nextFilter,
        page: nextPage,
        pageSize: nextPageSize
      });
    } catch (error: unknown) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      )
        return;
      setComparison(undefined);
      setComparisonState("error");
    }
  };

  const resetSelection = (nextBaselineId: string) => {
    requestController.current?.abort();
    setBaselineId(nextBaselineId);
    setComparison(undefined);
    setComparisonState("idle");
    setPage(0);
    setFilter("all");
    persistSession({
      baselineId: nextBaselineId,
      comparison: undefined,
      filter: "all",
      page: 0,
      pageSize
    });
  };

  function changeMode(mode: "pair" | "matrix") {
    requestController.current?.abort();
    if (comparisonState === "loading") setComparisonState("idle");
    setMode(mode);
    persistSession({ mode });
  }
  function saveMatrix(next: LaunchComparisonMatrixSession) {
    setMatrixSession(next);
    persistSession({ mode: "matrix", matrixSession: next });
  }
  return {
    baselineId,
    comparison,
    page,
    pageSize,
    filter,
    mode,
    comparisonState,
    matrixSession,
    requestComparison,
    resetSelection,
    changeMode,
    saveMatrix
  };
}
