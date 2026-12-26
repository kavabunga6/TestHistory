import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { ApiState } from "./api.js";
import type { ConfirmDeleteRequest, QuarantineFormData, QuarantineRequest } from "./AppDialogs.js";
import { toApiErrorState } from "./apiErrorState.js";
import { getDefaultSelectedResultId } from "./appRoutingHelpers.js";
import type { M1Workspace } from "./m1Workspace.js";
import { isResultQuarantined, withResultQuarantine } from "./resultQuarantine.js";
import {
  findWorkspaceResult,
  updateLaunchResult,
  withoutArchivedDefect,
  withoutLaunch,
  withoutDefect
} from "./workspaceResultState.js";
import { getHashFromRoute, launchOfResult, type WorkspaceRoute } from "./workspaceRouting.js";
import {
  deleteLaunchFromApi,
  deleteDefectFromApi,
  quarantineResultFromApi,
  removeResultFromQuarantineApi,
  unlinkResultFromDefectApi
} from "./workspaceMutations.js";

type WorkspaceActionOptions = {
  userId: string | undefined;
  projectId: string | undefined;
  route: WorkspaceRoute;
  setRoute: (route: WorkspaceRoute, replace?: boolean) => void;
  refreshWorkspace: () => void;
  selectedId: string;
  setSelectedId: (id: string) => void;
  setApiState: Dispatch<SetStateAction<ApiState>>;
  workspace: M1Workspace;
  setWorkspace: Dispatch<SetStateAction<M1Workspace>>;
};

export function useWorkspaceActions({
  userId,
  projectId,
  route,
  setRoute,
  refreshWorkspace,
  selectedId,
  setSelectedId,
  setApiState,
  workspace,
  setWorkspace
}: WorkspaceActionOptions) {
  type Dialog = ConfirmDeleteRequest | QuarantineRequest;
  const [dialog, setDialog] = useState<Dialog>();
  const activeDialog = useRef<Dialog | undefined>(undefined);
  const submitting = useRef<QuarantineRequest | undefined>(undefined);
  const confirmDeleteRequest = dialog && "onConfirm" in dialog ? dialog : undefined;
  const quarantineRequest = dialog && "result" in dialog ? dialog : undefined;
  const showDialog = (next?: Dialog) => {
    activeDialog.current = next;
    setDialog(next);
  };

  // The same result UUID can occur in two launches. Returning to a previous URL
  // also starts a new visit and must not revive its outstanding confirmations.
  const path = getHashFromRoute(route);
  const card =
    route.launchTab === "results" || route.launchTab === "errors" ? selectedId : undefined;
  const scope = useMemo(() => ({ projectId, userId, path, card }), [projectId, userId, path, card]);
  const currentScope = useRef<typeof scope | undefined>(scope);
  const refresh = useRef(refreshWorkspace);
  useLayoutEffect(() => {
    refresh.current = refreshWorkspace;
  }, [refreshWorkspace]);
  useLayoutEffect(() => {
    currentScope.current = scope;
    showDialog();
    submitting.current = undefined;
    return () => {
      currentScope.current = undefined;
    };
  }, [scope]);
  const isCurrent = () => currentScope.current === scope;

  const requireCurrentUser = (action: () => void) => {
    if (!isCurrent()) return;
    if (userId !== undefined) {
      if (projectId !== undefined && workspace.projectId === projectId) action();
      return;
    }

    showDialog({
      body: workspaceText.signOrCreateAccountMake,
      confirmLabel: workspaceText.gotIt,
      title: workspaceText.authorizationRequired,
      onConfirm: () => undefined
    });
  };
  const performDeleteLaunch = async (launchId: string) => {
    if (!isCurrent() || route.mode !== "launch" || route.launchId !== launchId) return;
    try {
      await deleteLaunchFromApi(launchId);
      if (!isCurrent()) return;
      const remaining = withoutLaunch(workspace, launchId);
      setWorkspace((current) => withoutLaunch(current, launchId));
      if (!remaining.results.some((item) => item.id === selectedId))
        setSelectedId(getDefaultSelectedResultId(remaining.results));
      setRoute({ mode: "launch" }, true);
    } catch (error) {
      if (isCurrent()) setApiState(toApiErrorState(error));
    }
  };
  const deleteLaunch = (launchId: string) => {
    requireCurrentUser(() => {
      if (route.mode !== "launch" || route.launchId !== launchId) return;
      const launch = workspace.launchItems.find((item) => item.id === launchId);
      showDialog({
        body: workspaceText.launchResultsAttachmentsUploadsHistory(
          launch?.name ? ` «${launch.name}»` : ""
        ),
        confirmLabel: commonText.delete,
        title: workspaceText.deleteLaunch,
        onConfirm: () => void performDeleteLaunch(launchId)
      });
    });
  };
  const currentResult = (resultId: string) => {
    if (route.mode !== "launch" || !route.launchId) return;
    if (route.resultId !== undefined && route.resultId !== resultId) return;
    return findWorkspaceResult(workspace, resultId, route.launchId);
  };
  const performUnquarantineResult = async (resultId: string, launchId: string, muteId: string) => {
    if (!projectId) return;
    try {
      await removeResultFromQuarantineApi(projectId, muteId);
      if (!isCurrent()) return;
      setWorkspace((current) =>
        updateLaunchResult(current, launchId, resultId, (result) =>
          result.defectMute?.id === muteId ? withResultQuarantine(result) : result
        )
      );
    } catch (error) {
      if (isCurrent()) setApiState(toApiErrorState(error));
    }
  };
  const toggleMuteResult = (resultId: string) => {
    requireCurrentUser(() => {
      const targetResult = currentResult(resultId);
      if (!targetResult || !route.launchId) return;

      if (!isResultQuarantined(targetResult)) {
        showDialog({ result: targetResult });
        return;
      }
      if (targetResult.defectMute)
        void performUnquarantineResult(resultId, route.launchId, targetResult.defectMute.id);
    });
  };
  const applyQuarantineResult = async ({
    creator: _creator,
    defectId,
    reason,
    taskId
  }: QuarantineFormData) => {
    const request = quarantineRequest;
    if (!request || !isCurrent() || request !== activeDialog.current || submitting.current) return;

    const trimmedDefectId = defectId.trim();
    const trimmedReason = reason.trim();
    const trimmedTaskId = taskId.trim();
    const launchId = launchOfResult(request.result);
    if (!launchId || launchId !== route.launchId || !currentResult(request.result.id)) {
      setApiState({ loading: false, error: workspaceText.cannotFindLaunchSelectedResult });
      return;
    }
    submitting.current = request;
    try {
      const receipt = await quarantineResultFromApi(launchId, request.result.id, {
        reason: trimmedReason || commonText.resultQuarantine,
        ...(trimmedDefectId !== "" ? { defectId: trimmedDefectId } : {}),
        ...(trimmedTaskId !== "" ? { taskId: trimmedTaskId } : {})
      });
      if (!isCurrent()) return;
      setWorkspace((current) =>
        updateLaunchResult(current, launchId, request.result.id, (result) =>
          withResultQuarantine(result, receipt)
        )
      );
      if (activeDialog.current === request) showDialog();
    } catch (error) {
      if (isCurrent()) setApiState(toApiErrorState(error));
    } finally {
      if (submitting.current === request) submitting.current = undefined;
    }
  };
  const performDeleteDefect = async (defectId: string) => {
    if (!isCurrent() || !projectId || route.mode !== "defects") return;
    try {
      await deleteDefectFromApi(projectId, defectId);
      if (!isCurrent()) return;
      setWorkspace((current) => withoutArchivedDefect(current, defectId));
      // Leaving the detail reloads the list. A desktop list can also show its
      // first defect without an explicit route, so refresh that page in place.
      if (route.defectId === defectId) setRoute({ mode: "defects" }, true);
      else refresh.current();
    } catch (error) {
      if (isCurrent()) setApiState(toApiErrorState(error));
    }
  };
  const deleteDefect = (defectId: string) => {
    requireCurrentUser(() => {
      if (route.mode !== "defects" || (route.defectId && route.defectId !== defectId)) return;
      showDialog({
        body: workspaceText.defectWillBeRemovedFrom(defectId),
        confirmLabel: workspaceText.deleteDefect,
        title: workspaceText.confirmDeleteDefect,
        onConfirm: () => performDeleteDefect(defectId)
      });
    });
  };
  const performUnlinkResultDefect = async (resultId: string, defectId: string) => {
    if (!isCurrent() || !projectId) return;
    const result = currentResult(resultId);
    const launchId = result && launchOfResult(result);
    if (launchId === undefined) {
      setApiState({ loading: false, error: workspaceText.cannotIdentifyLaunchResult });
      return;
    }
    try {
      const receipt = await unlinkResultFromDefectApi(projectId, defectId, resultId, launchId);
      const removedAt = receipt.event.occurredAt;
      if (!isCurrent()) return;
      setWorkspace((current) =>
        updateLaunchResult(current, launchId, resultId, (result) =>
          withoutDefect(result, defectId, removedAt, receipt.event.action)
        )
      );
    } catch (error) {
      if (isCurrent()) setApiState(toApiErrorState(error));
    }
  };
  const unlinkResultDefect = (resultId: string, defectId: string) => {
    requireCurrentUser(() => {
      const result = currentResult(resultId);
      if (!result) return;
      showDialog({
        body: workspaceText.linkBetweenDefectTestCase(
          defectId,
          result?.name ? ` "${result.name}"` : ""
        ),
        confirmLabel: workspaceText.unlinkDefect,
        title: workspaceText.unlinkDefectFromTestCase,
        onConfirm: () => performUnlinkResultDefect(resultId, defectId)
      });
    });
  };

  const closeDialog = () => {
    if (isCurrent() && activeDialog.current === dialog) showDialog();
  };
  const confirmDelete = () => {
    const request = confirmDeleteRequest;
    if (!request || !isCurrent() || activeDialog.current !== request) return;
    closeDialog();
    request.onConfirm();
  };

  return {
    confirmDeleteRequest,
    quarantineRequest,
    closeDialog,
    confirmDelete,
    toggleMuteResult,
    applyQuarantineResult,
    deleteDefect,
    deleteLaunch,
    unlinkResultDefect
  };
}
