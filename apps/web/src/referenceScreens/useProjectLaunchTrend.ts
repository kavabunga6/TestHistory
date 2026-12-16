import { useCallback, useEffect, useRef, useState } from "react";

import { getJson } from "../apiHttp.js";
import { PermissionDeniedHttpError } from "../apiPermissions.js";

export type ProjectLaunchTrendRead = {
  result: {
    metrics: {
      count: number;
      p50DurationMs: number | null;
      p95DurationMs: number | null;
    };
    series: Array<{
      id: string;
      name: string;
      createdAt: string;
      branch?: string;
      metrics: {
        count: number;
        passRate: number | null;
        statusCounters?: Record<string, number>;
        p50DurationMs?: number | null;
        p95DurationMs?: number | null;
      };
    }>;
  };
};

type TrendState = {
  key: string;
  status: "idle" | "loading" | "ready" | "error" | "denied";
  read?: ProjectLaunchTrendRead["result"];
};

export function useProjectLaunchTrend(projectId: string | undefined) {
  const { get, retry } = useProjectLaunchTrends(projectId, []);
  return { ...get(), retry };
}

// The dashboard always needs the unfiltered launch timeline for its branch and window controls.
// Each additional THQL filter is shared by all widgets using it, including in-flight requests.
export function useProjectLaunchTrends(projectId: string | undefined, queries: string[]) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const [states, setStates] = useState(() => new Map<string, TrendState>());
  const controllers = useRef(new Map<string, AbortController>());
  const scope = JSON.stringify([projectId, attempt]);
  const filters = JSON.stringify(Array.from(new Set(["", ...queries.map((q) => q.trim())])).sort());

  useEffect(() => {
    const active = controllers.current;
    return () => {
      active.forEach((controller) => controller.abort());
      active.clear();
    };
  }, []);

  useEffect(() => {
    const active = controllers.current;
    const requested = new Map<string, string>();
    if (projectId !== undefined) {
      for (const thql of JSON.parse(filters) as string[]) requested.set(scope + thql, thql);
    }
    for (const [key, controller] of active) {
      if (requested.has(key)) continue;
      controller.abort();
      active.delete(key);
    }
    setStates((prev) =>
      [...prev.keys()].every((key) => requested.has(key))
        ? prev
        : new Map([...prev].filter(([key]) => requested.has(key)))
    );
    for (const [key, thql] of requested) {
      if (active.has(key)) continue;
      const controller = new AbortController();
      active.set(key, controller);
      function commit(state: TrendState) {
        if (!controller.signal.aborted) setStates((prev) => new Map(prev).set(key, state));
      }
      const query = {
        entity: "results",
        projectId,
        groupBy: ["status"],
        ...(thql ? { thql } : {})
      };
      // StrictMode can dispose a newly mounted view before it starts a request.
      queueMicrotask(() => {
        if (controller.signal.aborted) return;
        void getJson<ProjectLaunchTrendRead>("/api/v1/analytics/run", {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query })
        })
          .then((read) => {
            if (!Array.isArray(read?.result?.series)) throw new Error("Missing launch series");
            commit({ key, status: "ready", read: read.result });
          })
          .catch((error: unknown) => {
            commit({
              key,
              status: error instanceof PermissionDeniedHttpError ? "denied" : "error"
            });
          });
      });
    }
  }, [scope, projectId, filters]);
  function get(thql = ""): TrendState {
    const key = scope + thql.trim();
    return states.get(key) ?? { key, status: projectId === undefined ? "idle" : "loading" };
  }
  return { get, retry };
}
