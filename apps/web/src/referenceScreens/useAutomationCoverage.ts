import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import { useEffect, useState } from "react";
import { getJson } from "../apiHttp.js";
import { PermissionDeniedHttpError } from "../apiPermissions.js";
import { referenceListPageSize, type ReferenceListPageSize } from "./ReferenceListPagination.js";

import type { BoardWidgetConfig } from "./WidgetSettings.js";

export type CoverageOptions = {
  days: 7 | 30 | 90;
  filter: "all" | "linked" | "unlinked";
  q: string;
  limit: ReferenceListPageSize;
  offset: number;
};

const defaults: CoverageOptions = { days: 30, filter: "all", q: "", limit: 25, offset: 0 };

function restore(key: string): CoverageOptions {
  try {
    const saved: Partial<CoverageOptions> = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    const limit = referenceListPageSize(saved.limit ?? 25);
    return {
      days: saved.days === 7 || saved.days === 90 ? saved.days : 30,
      filter: saved.filter === "linked" || saved.filter === "unlinked" ? saved.filter : "all",
      q: typeof saved.q === "string" ? saved.q.slice(0, 2048) : "",
      limit,
      offset:
        saved.offset &&
        Number.isSafeInteger(saved.offset) &&
        saved.offset > 0 &&
        saved.offset % limit === 0
          ? saved.offset
          : 0
    };
  } catch {
    return defaults;
  }
}

type ResponseState = {
  key: string;
  reports?: {
    list: AutomationCoverageReadModel;
    summary: AutomationCoverageReadModel;
    trend: AutomationCoverageReadModel;
  };
  error?: "denied" | "failed";
};

export function useAutomationCoverage(
  projectId: string,
  scope: string,
  summary: BoardWidgetConfig,
  trend: BoardWidgetConfig,
  list: BoardWidgetConfig
) {
  const storageKey = "testhistory.coverage:" + scope;
  const [options, setOptions] = useState(() => restore(storageKey));
  const sort = list.value("sort"),
    order = list.value("order");
  const listKey = JSON.stringify([list.thql, sort, order]);
  const [previousList, setPreviousList] = useState(listKey);
  if (listKey !== previousList) {
    setPreviousList(listKey);
    setOptions((prev) => ({ ...prev, offset: 0 }));
  }
  const [revision, retry] = useState(0);
  const [response, setResponse] = useState<ResponseState>();
  const { days, filter, limit, offset, q } = options;
  const params = new URLSearchParams({
    days: String(days),
    filter,
    limit: String(limit),
    offset: String(offset)
  });
  if (q.trim()) params.set("q", q.trim());
  if (sort !== "name") params.set("sort", sort);
  if (order !== "asc") params.set("order", order);
  const base = "/api/v1/projects/" + encodeURIComponent(projectId) + "/automation-coverage?";
  const queries = [list.thql, summary.thql, trend.thql];
  const urls = queries.map((thql) => {
    const query =
      thql === list.thql
        ? new URLSearchParams(params)
        : new URLSearchParams({ days: String(days), limit: "1" });
    if (thql) query.set("thql", thql);
    return base + query;
  });
  const [listUrl, summaryUrl, trendUrl] = urls as [string, string, string];
  const key = JSON.stringify([urls, revision]);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(options));
    } catch {
      // Navigation still works if browser storage is disabled.
    }
  }, [storageKey, options]);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const requests = new Map<string, Promise<AutomationCoverageReadModel>>();
        async function fetchReport(url: string) {
          const data = await getJson<AutomationCoverageReadModel>(url, {
            signal: controller.signal
          });
          if (
            data.kind !== "automation-coverage" ||
            data.projectId !== projectId ||
            data.days !== days ||
            data.series?.length !== days ||
            data.linked + data.unlinked !== data.total ||
            !Array.isArray(data.items) ||
            data.page.returned !== data.items.length ||
            data.items.some((row) => !Array.isArray(row.automationIds))
          )
            throw new Error("Invalid coverage response");
          return data;
        }
        function report(url: string) {
          if (!requests.has(url)) requests.set(url, fetchReport(url));
          return requests.get(url)!;
        }
        const [list, summary, trend] = await Promise.all([
          report(listUrl),
          report(summaryUrl),
          report(trendUrl)
        ]);
        if (controller.signal.aborted) return;
        if (offset > 0 && offset >= list.page.total) {
          setOptions((previous) => ({ ...previous, offset: 0 }));
          return;
        }
        setResponse({ key, reports: { list, summary, trend } });
      } catch (error) {
        if (!controller.signal.aborted)
          setResponse({
            key,
            error: error instanceof PermissionDeniedHttpError ? "denied" : "failed"
          });
      }
    }
    const timer = q.trim() ? setTimeout(read, 220) : undefined;
    if (timer === undefined) void read();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, days, offset, q, key, listUrl, summaryUrl, trendUrl]);

  const loading = response?.key !== key;
  return {
    options,
    update: (change: Partial<CoverageOptions>) =>
      setOptions((prev) => ({ ...prev, offset: change.days ? prev.offset : 0, ...change })),
    data: response?.reports?.list.projectId === projectId ? response.reports : undefined,
    loading,
    error: loading ? undefined : response?.error,
    refresh: () => retry((value) => value + 1)
  };
}
