import React, { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { loadApiState, type ApiState } from "./api.js";
import { toApiErrorState } from "./apiErrorState.js";
import {
  ConfirmDeleteDialog,
  QuarantineDialog,
  type ConfirmDeleteRequest,
  type QuarantineFormData,
  type QuarantineRequest
} from "./AppDialogs.js";
import { emptyM1Workspace, resolveLaunchResultId } from "./m1Workspace.js";
import { AccountProvider } from "./Account.js";
import { AuthPanel } from "./AuthPanel.js";
import { TypographySettingsDialog } from "./TypographySettingsDialog.js";
import { getDefaultSelectedResultId, isResultQuarantined } from "./appRoutingHelpers.js";
import { useCurrentUserAccess, useProjectDeleteAccess } from "./useCurrentUserAccess.js";
import { useProjectSelection } from "./useProjectSelection.js";
import { useWorkspaceData } from "./useWorkspaceData.js";
import { findWorkspaceResult, updateWorkspaceResults } from "./workspaceResultState.js";
import { useWorkspaceRoute } from "./useWorkspaceRoute.js";
import {
  deleteLaunchFromApi,
  deleteDefectFromApi,
  quarantineResultFromApi,
  removeResultFromQuarantineApi,
  unlinkResultFromDefectApi
} from "./workspaceMutations.js";
import {
  findLaunchIdForResult,
  getResultIdsForLaunch,
  routeAfterCaseSave,
  type WorkspaceMode
} from "./workspaceRouting.js";
import {
  applyTypographyPreferences,
  defaultTypographyPreferences,
  loadTypographyPreferences,
  saveTypographyPreferences,
  type TypographyPreferences
} from "./typographyPreferences.js";
import "@fontsource/inter/cyrillic-400.css";
import "@fontsource/inter/cyrillic-500.css";
import "@fontsource/inter/cyrillic-600.css";
import "@fontsource/inter/cyrillic-700.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./styles.css";
import "./typography.css";

const WorkspaceSurface = React.lazy(async () => {
  const module = await import("./WorkspaceSurface.js");
  return { default: module.WorkspaceSurface };
});

const legacyRuntimePanelRussianLabels = [
  "Статус replay",
  "Источник replay",
  "Статус запуска",
  "Превью не поддерживается",
  "Контент недоступен",
  "Исходные данные падений не отображаются",
  "Нет записей карантина в проекции",
  "Нет кандидатов хранения",
  "Нет проекции quality gate",
  "Нет effective reason effects",
  "Загрузка превью хранения",
  "Превью хранения недоступно",
  "Расписание dry-run готово",
  "Только метаданные изображения",
  "без исходных данных",
  "без подписанной ссылки",
  "затронуто тестов",
  "raw падений",
  "граница проекта соблюдена",
  "несовпадение scope"
] as const;
void legacyRuntimePanelRussianLabels;

function App() {
  const { route, setRoute } = useWorkspaceRoute();
  const [apiState, setApiState] = useState<ApiState>({ loading: true });
  const { currentUser, applyProfileUpdate } = useCurrentUserAccess();
  const projectSelection = useProjectSelection(currentUser?.id);
  const canDeleteEntities = useProjectDeleteAccess(currentUser, projectSelection.selectedProjectId);
  const {
    caseFolders,
    listPageIndex,
    listPageSize,
    listQuery,
    refreshWorkspace,
    resultPageIndex,
    resultPageSize,
    resultFilterPending,
    resultQuery,
    resultStatusFilter,
    selectedId,
    setResultPageIndex,
    setResultPageSize,
    setResultQuery,
    setResultStatusFilter,
    setListPageIndex,
    setListPageSize,
    setListQuery,
    setSelectedId,
    setWorkspace,
    workspace,
    workspaceLoading
  } = useWorkspaceData(
    route,
    setApiState,
    currentUser?.id,
    projectSelection.status === "ready" ? (projectSelection.selectedProjectId ?? null) : null
  );
  const [confirmDeleteRequest, setConfirmDeleteRequest] = useState<
    ConfirmDeleteRequest | undefined
  >();
  const [quarantineRequest, setQuarantineRequest] = useState<QuarantineRequest | undefined>();
  const [typographyDialogOpen, setTypographyDialogOpen] = useState(false);
  const [typographyPreferences, setTypographyPreferences] = useState<TypographyPreferences>({
    ...defaultTypographyPreferences
  });
  const [typographyBaseline, setTypographyBaseline] = useState<TypographyPreferences>({
    ...defaultTypographyPreferences
  });

  useEffect(() => {
    const next = loadTypographyPreferences(currentUser?.id ?? "anonymous");
    setTypographyPreferences(next);
    setTypographyBaseline(next);
    applyTypographyPreferences(next);
  }, [currentUser?.id]);

  useEffect(() => {
    if (projectSelection.status !== "ready") {
      if (projectSelection.status === "error") {
        setApiState({ loading: false });
      }
      return;
    }
    if (projectSelection.selectedProjectId === undefined) {
      setApiState({ loading: false });
      return;
    }

    let active = true;
    setApiState({ loading: true });
    void loadApiState(projectSelection.selectedProjectId).then((nextState: ApiState) => {
      if (active) {
        setApiState(nextState);
      }
    });

    return () => {
      active = false;
    };
  }, [projectSelection.selectedProjectId, projectSelection.status]);

  const setMode = useCallback(
    (nextMode: WorkspaceMode) => {
      if (nextMode !== route.mode) {
        setWorkspace(emptyM1Workspace);
        setSelectedId("");
      }
      setRoute(
        nextMode === "case" ? { mode: nextMode, caseView: route.caseView } : { mode: nextMode }
      );
    },
    [route.mode, route.caseView, setRoute, setSelectedId, setWorkspace]
  );
  const requireCurrentUser = (action: () => void) => {
    if (currentUser !== undefined) {
      action();
      return;
    }

    setConfirmDeleteRequest({
      body: "Войдите или зарегистрируйтесь, чтобы выполнять изменения в проекте.",
      confirmLabel: "Понятно",
      title: "Требуется авторизация",
      onConfirm: () => undefined
    });
  };
  const removeLaunchFromWorkspace = (launchId: string) => {
    let nextSelectedId = selectedId;
    setWorkspace((currentWorkspace) => {
      const deletedResultIds = new Set(getResultIdsForLaunch(currentWorkspace.results, launchId));
      const nextResults = currentWorkspace.results.filter(
        (result) => !deletedResultIds.has(result.id)
      );
      nextSelectedId = deletedResultIds.has(selectedId)
        ? getDefaultSelectedResultId(nextResults)
        : selectedId;

      const nextWorkspace = {
        ...currentWorkspace,
        launchItems: currentWorkspace.launchItems.filter((launch) => launch.id !== launchId),
        results: nextResults
      };
      if (nextWorkspace.selectedResultDetail?.launchId === launchId) {
        delete nextWorkspace.selectedResultDetail;
      }
      return nextWorkspace;
    });
    setSelectedId(nextSelectedId);
    setRoute({ mode: "launch" });
  };
  const performDeleteLaunch = async (launchId: string) => {
    try {
      await deleteLaunchFromApi(launchId);
      removeLaunchFromWorkspace(launchId);
    } catch (error) {
      setApiState(toApiErrorState(error));
    }
  };
  const deleteLaunch = (launchId: string) => {
    requireCurrentUser(() => {
      const launch = workspace.launchItems.find((item) => item.id === launchId);
      setConfirmDeleteRequest({
        body: `Запуск${launch?.name ? ` «${launch.name}»` : ""} и связанные с ним результаты, вложения, загрузки и записи истории будут удалены из проекта. Отменить это действие нельзя.`,
        confirmLabel: "Удалить",
        title: "Удалить запуск?",
        onConfirm: () => void performDeleteLaunch(launchId)
      });
    });
  };
  const performUnquarantineResult = async (resultId: string) => {
    const result = findWorkspaceResult(workspace, resultId);
    const muteId = result?.defectMute?.id;
    const projectId = workspace.launch.owner;
    if (result === undefined || muteId === undefined || projectId === "") {
      return;
    }
    try {
      await removeResultFromQuarantineApi(projectId, muteId);
      setWorkspace((currentWorkspace) =>
        updateWorkspaceResults(currentWorkspace, (candidate) => {
          if (candidate.id !== resultId) {
            return candidate;
          }
          const { defectMute: _defectMute, previousStatus: _previousStatus, ...rest } = candidate;
          void _defectMute;
          void _previousStatus;
          return {
            ...rest,
            muted: false,
            status:
              candidate.status === "muted"
                ? (candidate.previousStatus ?? "skipped")
                : candidate.status
          };
        })
      );
    } catch (error) {
      setApiState(toApiErrorState(error));
    }
  };
  const toggleMuteResult = (resultId: string) => {
    requireCurrentUser(() => {
      const targetResult = findWorkspaceResult(workspace, resultId);
      if (targetResult === undefined) {
        return;
      }

      if (!isResultQuarantined(targetResult)) {
        setQuarantineRequest({ result: targetResult });
        return;
      }
      void performUnquarantineResult(resultId);
    });
  };
  const applyQuarantineResult = async ({
    creator: _creator,
    defectId,
    reason,
    taskId
  }: QuarantineFormData) => {
    if (currentUser === undefined) {
      setQuarantineRequest(undefined);
      requireCurrentUser(() => undefined);
      return;
    }

    const request = quarantineRequest;
    if (request === undefined) {
      return;
    }

    const trimmedDefectId = defectId.trim();
    const trimmedReason = reason.trim();
    const trimmedTaskId = taskId.trim();
    const launchId =
      route.launchId ??
      findLaunchIdForResult(workspace.results, request.result.id) ??
      request.result.launchId;
    if (launchId === undefined) {
      setApiState({ loading: false, error: "Не найден запуск для выбранного результата" });
      return;
    }
    try {
      const receipt = await quarantineResultFromApi(launchId, request.result.id, {
        reason: trimmedReason || "Карантин результата",
        ...(trimmedDefectId !== "" ? { defectId: trimmedDefectId } : {}),
        ...(trimmedTaskId !== "" ? { taskId: trimmedTaskId } : {})
      });
      setWorkspace((currentWorkspace) =>
        updateWorkspaceResults(currentWorkspace, (result) =>
          result.id !== request.result.id
            ? result
            : {
                ...result,
                defectMute: {
                  actor:
                    receipt.mute.origin.type === "actor"
                      ? receipt.mute.origin.actorId
                      : receipt.mute.origin.systemId,
                  affectedTestCaseIds: receipt.mute.affectedTestIds,
                  id: receipt.mute.id,
                  mutedAt: receipt.mute.mutedAt,
                  reason: receipt.mute.reason,
                  scope: "defect",
                  ...(receipt.defectId !== undefined ? { defectId: receipt.defectId } : {}),
                  ...(receipt.taskId !== undefined ? { taskId: receipt.taskId } : {})
                },
                muted: true
              }
        )
      );
      setQuarantineRequest(undefined);
    } catch (error) {
      setApiState(toApiErrorState(error));
    }
  };
  const performDeleteDefect = async (defectId: string) => {
    try {
      const receipt = await deleteDefectFromApi(workspace.launch.owner, defectId);
      const removedAt = receipt.event.occurredAt;
      setWorkspace((currentWorkspace) =>
        updateWorkspaceResults(currentWorkspace, (result) => {
          if (result.defect !== defectId && !result.issues.includes(defectId)) {
            return result;
          }

          const nextResult = {
            ...result,
            issues: result.issues.filter((issue) => issue !== defectId)
          };

          if (result.defect !== defectId) {
            return nextResult;
          }

          const withoutActiveDefect = { ...nextResult };
          delete withoutActiveDefect.defect;
          return {
            ...withoutActiveDefect,
            defectHistory: [
              ...(result.defectHistory ?? []),
              { id: defectId, removedAt, title: result.name }
            ]
          };
        })
      );
    } catch (error) {
      setApiState(toApiErrorState(error));
    }
  };
  const deleteDefect = (defectId: string) => {
    requireCurrentUser(() => {
      setConfirmDeleteRequest({
        body: `Дефект "${defectId}" будет удален из активных связей, но останется в истории тестов.`,
        confirmLabel: "Удалить дефект",
        title: "Удалить дефект?",
        onConfirm: () => performDeleteDefect(defectId)
      });
    });
  };
  const performUnlinkResultDefect = async (resultId: string, defectId: string) => {
    const launchId =
      findLaunchIdForResult(workspace.results, resultId) ??
      (workspace.selectedResultDetail?.id === resultId
        ? workspace.selectedResultDetail.launchId
        : undefined);
    if (launchId === undefined) {
      setApiState({ loading: false, error: "Не удалось определить запуск результата" });
      return;
    }
    try {
      const receipt = await unlinkResultFromDefectApi(
        workspace.launch.owner,
        defectId,
        resultId,
        launchId
      );
      const removedAt = receipt.event.occurredAt;
      setWorkspace((currentWorkspace) =>
        updateWorkspaceResults(currentWorkspace, (result) => {
          if (result.id !== resultId) {
            return result;
          }
          if (result.defect !== defectId && !result.issues.includes(defectId)) {
            return result;
          }

          const nextResult = {
            ...result,
            issues: result.issues.filter((issue) => issue !== defectId),
            defectHistory: [
              ...(result.defectHistory ?? []),
              { id: defectId, removedAt, title: result.name }
            ]
          };

          if (result.defect !== defectId) {
            return nextResult;
          }

          const withoutActiveDefect = { ...nextResult };
          delete withoutActiveDefect.defect;
          return withoutActiveDefect;
        })
      );
    } catch (error) {
      setApiState(toApiErrorState(error));
    }
  };
  const unlinkResultDefect = (resultId: string, defectId: string) => {
    requireCurrentUser(() => {
      const result = findWorkspaceResult(workspace, resultId);
      setConfirmDeleteRequest({
        body: `Связь дефекта "${defectId}" с тест-кейсом${
          result?.name ? ` "${result.name}"` : ""
        } будет удалена из активных связей и сохранена в истории.`,
        confirmLabel: "Отвязать дефект",
        title: "Отвязать дефект от тест-кейса?",
        onConfirm: () => performUnlinkResultDefect(resultId, defectId)
      });
    });
  };

  const closeConfirmDeleteDialog = () => setConfirmDeleteRequest(undefined);
  const confirmDelete = () => {
    const request = confirmDeleteRequest;
    if (request === undefined) {
      return;
    }

    closeConfirmDeleteDialog();
    request.onConfirm();
  };

  if (currentUser === undefined) {
    return (
      <main className="app-shell app-shell--auth-only">
        <section className="auth-only-surface" aria-label="Авторизация">
          <AuthPanel />
        </section>
      </main>
    );
  }

  return (
    <AccountProvider key={currentUser.id} user={currentUser} onUserChange={applyProfileUpdate}>
      <React.Suspense
        fallback={
          <main className="app-shell" aria-busy="true">
            <p>Загрузка интерфейса…</p>
          </main>
        }
      >
        <WorkspaceSurface
          apiState={apiState}
          currentUser={currentUser}
          defectRouteId={route.defectId}
          launchRouteId={route.launchId}
          launchRouteQuery={route.launchQuery}
          launchRouteTab={route.launchTab}
          launchRouteResultId={route.resultId}
          launchRouteResultTab={route.resultTab}
          mode={route.mode}
          projectSelection={projectSelection}
          settingsRouteTab={route.settingsTab}
          dashboardTab={route.dashboardTab}
          caseFromCoverage={route.caseFromCoverage}
          caseView={route.caseView ?? "current"}
          caseFolders={caseFolders}
          onCaseViewChange={(caseView) => {
            if (route.caseView === caseView) return;
            setRoute({ mode: "case", caseView });
          }}
          onCaseSaved={
            workspace.canWriteTestCases
              ? (id, action) => {
                  const next = routeAfterCaseSave(route, id, action);
                  if (!next) return void refreshWorkspace();
                  if (action === "archive") setWorkspace(emptyM1Workspace);
                  else {
                    setListQuery("");
                    setListPageIndex(0);
                  }
                  setRoute(next, action === "archive");
                }
              : undefined
          }
          runsRoute={route.runsRoute}
          testCaseRouteId={route.testCaseId}
          testCaseRouteTab={route.testCaseTab}
          selectedId={route.mode === "case" ? (route.testCaseId ?? "") : selectedId}
          listPageIndex={listPageIndex}
          listPageSize={listPageSize}
          listQuery={listQuery}
          resultPageIndex={resultPageIndex}
          resultPageSize={resultPageSize}
          resultFilterPending={resultFilterPending}
          resultQuery={resultQuery}
          resultStatusFilter={resultStatusFilter}
          workspace={
            projectSelection.selectedProjectId !== undefined &&
            workspace.projectId === projectSelection.selectedProjectId
              ? workspace
              : emptyM1Workspace
          }
          workspaceLoading={workspaceLoading || apiState.loading}
          onModeChange={setMode}
          onRefreshProjects={projectSelection.refreshProjects}
          onSelectProject={(projectId) => {
            projectSelection.selectProject(projectId);
            setWorkspace(emptyM1Workspace);
            setSelectedId("");
            setRoute({ mode: "dashboard" });
          }}
          onSelect={(id) => {
            setSelectedId(id);
            if (route.mode === "case") {
              setRoute({
                mode: "case",
                caseView: route.caseView,
                testCaseId: id,
                testCaseTab: route.testCaseTab ?? "overview"
              });
            }
          }}
          onOpenLaunch={(id) => setRoute({ launchId: id, launchTab: "overview", mode: "launch" })}
          onOpenLaunchStatus={(launchId, status) => {
            setResultPageIndex(0);
            setResultStatusFilter(undefined);
            setRoute({
              launchId,
              launchQuery: `status = ${JSON.stringify(status)}`,
              launchTab: "results",
              mode: "launch"
            });
          }}
          onOpenLaunchList={() => setRoute({ mode: "launch" })}
          onRefreshWorkspace={() =>
            void refreshWorkspace({ focusLaunchId: route.launchId, focusResultId: route.resultId })
          }
          onListPageIndexChange={setListPageIndex}
          onListPageSizeChange={setListPageSize}
          onListQueryChange={setListQuery}
          onResultPageIndexChange={setResultPageIndex}
          onResultPageSizeChange={setResultPageSize}
          onResultQueryChange={setResultQuery}
          onResultStatusFilterChange={setResultStatusFilter}
          onOpenLaunchResult={(id, targetLaunchId, targetTestCaseId) => {
            const launchId =
              targetLaunchId ??
              findLaunchIdForResult(workspace.results, id) ??
              route.launchId ??
              workspace.launchItems[0]?.id;
            if (launchId === undefined || launchId === "") {
              return;
            }
            const openResult = (resolvedResultId: string) => {
              setSelectedId(resolvedResultId);
              setRoute({
                launchId,
                ...(route.mode === "launch" && route.launchId === launchId
                  ? { launchQuery: route.launchQuery }
                  : {}),
                mode: "launch",
                resultId: resolvedResultId,
                resultTab: "overview"
              });
            };
            if (route.mode === "case" || targetTestCaseId === undefined) {
              openResult(id);
              return;
            }
            void resolveLaunchResultId(launchId, id, targetTestCaseId)
              .catch(() => id)
              .then(openResult);
          }}
          onOpenLaunchResultsByTag={(tag, resultId) => {
            const launchId =
              workspace.selectedTestCaseDetail?.id === resultId
                ? workspace.selectedTestCaseDetail.historyPoints?.[0]?.launchId
                : findLaunchIdForResult(workspace.results, resultId);
            if (launchId === undefined || launchId === "") {
              return;
            }
            setRoute({
              launchId,
              launchQuery: `tag = ${JSON.stringify(tag)}`,
              launchTab: "results",
              mode: "launch"
            });
          }}
          onOpenLaunchTab={(tab, queryOverride) =>
            setRoute({
              launchId: route.launchId ?? workspace.launchItems[0]?.id,
              launchQuery:
                queryOverride === undefined ? route.launchQuery : queryOverride || undefined,
              launchTab: tab,
              mode: "launch"
            })
          }
          onOpenLaunchResultTab={(tab) => {
            if (route.resultId === undefined) {
              return;
            }
            setRoute({
              launchId: route.launchId ?? findLaunchIdForResult(workspace.results, route.resultId),
              launchQuery: route.launchQuery,
              mode: "launch",
              resultId: route.resultId,
              resultTab: tab
            });
          }}
          onOpenDefect={(id) => setRoute({ defectId: id, mode: "defects" })}
          onOpenSettingsTab={(tab) => setRoute({ mode: "settings", settingsTab: tab })}
          onOpenTypographySettings={() => {
            setTypographyBaseline(typographyPreferences);
            setTypographyDialogOpen(true);
          }}
          onOpenTestCaseTab={(tab) =>
            setRoute({
              ...route,
              mode: "case",
              testCaseId: route.testCaseId ?? selectedId,
              testCaseTab: tab
            })
          }
          onOpenTestCase={(id, caseView) =>
            setRoute({ mode: "case", caseView: caseView ?? route.caseView, testCaseId: id })
          }
          onDeleteDefect={canDeleteEntities ? deleteDefect : undefined}
          onDeleteLaunch={canDeleteEntities ? deleteLaunch : undefined}
          onToggleMuteResult={toggleMuteResult}
          onUnlinkResultDefect={canDeleteEntities ? unlinkResultDefect : undefined}
        />
      </React.Suspense>
      <ConfirmDeleteDialog
        request={confirmDeleteRequest}
        onCancel={closeConfirmDeleteDialog}
        onConfirm={confirmDelete}
      />
      <QuarantineDialog
        request={quarantineRequest}
        onCancel={() => setQuarantineRequest(undefined)}
        onConfirm={applyQuarantineResult}
      />
      <TypographySettingsDialog
        open={typographyDialogOpen}
        value={typographyPreferences}
        onCancel={() => {
          setTypographyPreferences(typographyBaseline);
          applyTypographyPreferences(typographyBaseline);
          setTypographyDialogOpen(false);
        }}
        onPreview={(next) => {
          setTypographyPreferences(next);
          applyTypographyPreferences(next);
        }}
        onSave={(next) => {
          const saved = saveTypographyPreferences(currentUser?.id ?? "anonymous", next);
          setTypographyPreferences(saved);
          setTypographyBaseline(saved);
          applyTypographyPreferences(saved);
          setTypographyDialogOpen(false);
        }}
      />
    </AccountProvider>
  );
}

if (typeof document !== "undefined") {
  applyTypographyPreferences(defaultTypographyPreferences);
  const root = document.getElementById("root");
  if (root !== null) {
    createRoot(root).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  }
}
