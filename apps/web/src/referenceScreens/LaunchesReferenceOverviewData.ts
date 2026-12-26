import { launchOverviewText } from "../i18n/launchOverviewText.js";
import { useCallback, useEffect, useState } from "react";
import { getJson } from "../apiHttp.js";
import type { LaunchListItem } from "../m1Workspace.js";
import type { ApiLaunchResultListReadModel } from "../m1WorkspaceApiTypes.js";
import { mapApiResult } from "../m1WorkspaceMappers.js";
import { defaultOverviewListPageSize, getLaunchTotal } from "./LaunchesReferenceModel.js";

type Read<T> = (launchId: string, signal: AbortSignal) => Promise<T>;

export function useOverviewRead<T>(launch: LaunchListItem, read: Read<T>, enabled: boolean) {
  const [version, setVersion] = useState(0);
  const [response, setResponse] = useState<{
    launch: LaunchListItem;
    read: Read<T>;
    version: number;
    data?: T;
  }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const request = { launch, read, version };
    void read(launch.id, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResponse({ ...request, data });
      },
      () => {
        if (!controller.signal.aborted) setResponse(request);
      }
    );
    return () => controller.abort();
  }, [enabled, launch, read, version]);
  const current =
    enabled && response?.launch === launch && response.read === read && response.version === version
      ? response
      : undefined;
  return {
    data: current?.data,
    loading: enabled && !current,
    error: !!current && current.data === undefined,
    retry: () => setVersion((value) => value + 1)
  };
}

export function useLaunchProblems(launch: LaunchListItem, enabled: boolean) {
  const [index, setIndex] = useState(0);
  const [limit, setLimit] = useState<number>(defaultOverviewListPageSize);
  const read = useCallback(
    async (id: string, signal: AbortSignal) => {
      const params = new URLSearchParams({
        status: "failed,broken",
        limit: String(limit),
        offset: String(index * limit)
      });
      const data = await getJson<ApiLaunchResultListReadModel & { launchId: string }>(
        "/api/v1/launches/" + encodeURIComponent(id) + "/results?" + params,
        { signal }
      );
      if (
        data.launchId !== id ||
        !data.page ||
        data.page.offset !== index * limit ||
        data.page.limit !== limit ||
        data.items.length !== data.page.returned ||
        !data.items.every((item) => item.status === "failed" || item.status === "broken")
      ) {
        throw new Error(launchOverviewText.serverReturnedIncompleteListResults);
      }
      return {
        page: data.page,
        items: data.items.map((item) =>
          mapApiResult(item, undefined, undefined, undefined, undefined)
        )
      };
    },
    [limit, index]
  );
  const state = useOverviewRead(launch, read, enabled);
  const total = state.data?.page.total;
  useEffect(() => {
    if (total !== undefined && index > 0 && index * limit >= total) setIndex(0);
  }, [index, limit, total]);
  return {
    ...state,
    onPageIndexChange: setIndex,
    onPageSizeChange: (next: number) => {
      setLimit(next);
      setIndex(0);
    }
  };
}

// A delta against an arbitrary launch or a different branch is misleading.
// Only use completed runs with results from the same project and branch.
export function branchHistory(launch: LaunchListItem, launches: LaunchListItem[]) {
  const until = Date.parse(launch.createdAt ?? "");
  if (!Number.isFinite(until) || !launch.branch || !getLaunchTotal(launch)) return [];
  return launches
    .filter(
      (item) =>
        item.id !== launch.id &&
        item.projectId === launch.projectId &&
        item.state === "closed" &&
        item.branch === launch.branch &&
        Date.parse(item.createdAt ?? "") < until &&
        getLaunchTotal(item) > 0
    )
    .sort((a, b) => Date.parse(a.createdAt!) - Date.parse(b.createdAt!))
    .slice(-7);
}
