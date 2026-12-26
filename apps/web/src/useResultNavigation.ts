import { useEffect, useRef } from "react";
import { resolveLaunchResultId, type M1Workspace } from "./m1Workspace.js";
import { findLaunchIdForResult, type WorkspaceRoute } from "./workspaceRouting.js";

/** Only the last selection on the current route can finish resolving a stale result link. */
export function useResultNavigation(
  route: WorkspaceRoute,
  setRoute: (route: WorkspaceRoute) => void,
  workspace: M1Workspace,
  setSelectedId: (id: string) => void,
  identity?: string
) {
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => request.current?.abort(), [identity, route, workspace.projectId]);

  return (id: string, targetLaunchId?: string, targetTestCaseId?: string) => {
    request.current?.abort();
    request.current = undefined;
    const launchId =
      targetLaunchId ??
      findLaunchIdForResult(workspace.results, id) ??
      route.launchId ??
      workspace.launchItems[0]?.id;
    if (!launchId) return;

    const openResult = (resultId: string) => {
      setSelectedId(resultId);
      setRoute({
        launchId,
        ...(route.mode === "launch" && route.launchId === launchId
          ? { launchQuery: route.launchQuery }
          : {}),
        mode: "launch",
        resultId,
        resultTab: "overview"
      });
    };
    if (route.mode === "case" || targetTestCaseId === undefined) {
      openResult(id);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    void resolveLaunchResultId(launchId, id, targetTestCaseId, controller.signal)
      .catch(() => id)
      .then((resultId) => {
        if (controller.signal.aborted) return;
        request.current = undefined;
        openResult(resultId);
      });
  };
}
