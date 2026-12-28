import { workspaceText } from "./i18n/workspaceText.js";
import React, { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { toApiErrorState } from "./apiErrorState.js";
import { loadApiState, type ApiState } from "./api.js";
import { ConfirmDeleteDialog, QuarantineDialog } from "./AppDialogs.js";
import { useWorkspaceActions } from "./useWorkspaceActions.js";
import { useResultNavigation } from "./useResultNavigation.js";
import { emptyM1Workspace } from "./m1Workspace.js";
import { AccountProvider } from "./Account.js";
import { AuthPanel } from "./AuthPanel.js";
import { TypographySettingsDialog } from "./TypographySettingsDialog.js";
import { useCurrentUserAccess, useProjectDeleteAccess } from "./useCurrentUserAccess.js";
import { useProjectSelection } from "./useProjectSelection.js";
import { useWorkspaceData } from "./useWorkspaceData.js";
import { useWorkspaceRoute } from "./useWorkspaceRoute.js";
import {
  findLaunchIdForResult,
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
import { language } from "./i18n/language.js";

document.documentElement.lang = language;

const WorkspaceSurface = React.lazy(async () => {
  const module = await import("./WorkspaceSurface.js");
  return { default: module.WorkspaceSurface };
});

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
  const {
    confirmDeleteRequest,
    quarantineRequest,
    closeDialog,
    confirmDelete,
    toggleMuteResult,
    applyQuarantineResult,
    deleteDefect,
    deleteLaunch,
    unlinkResultDefect
  } = useWorkspaceActions({
    userId: currentUser?.id,
    projectId: projectSelection.selectedProjectId,
    route,
    setRoute,
    refreshWorkspace,
    selectedId,
    setSelectedId,
    setApiState,
    workspace,
    setWorkspace
  });
  const openLaunchResult = useResultNavigation(
    route,
    setRoute,
    workspace,
    setSelectedId,
    currentUser?.id
  );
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

  const needsDiagnostics = route.mode === "jobs";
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

    const controller = new AbortController();
    const { signal } = controller;
    setApiState({ loading: true });
    void loadApiState(projectSelection.selectedProjectId, {
      signal,
      diagnostics: needsDiagnostics
    }).then(
      (next) => {
        if (!signal.aborted) setApiState(next);
      },
      (error) => {
        if (!signal.aborted) setApiState(toApiErrorState(error));
      }
    );
    return () => controller.abort();
  }, [
    needsDiagnostics,
    projectSelection.selectedProjectId,
    projectSelection.status,
    currentUser?.id
  ]);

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
  if (currentUser === undefined) {
    return (
      <main className="app-shell app-shell--auth-only">
        <section className="auth-only-surface" aria-label={workspaceText.signIn}>
          <AuthPanel />
        </section>
      </main>
    );
  }

  return (
    <AccountProvider
      key={currentUser.id}
      user={currentUser}
      onUserChange={applyProfileUpdate}
      ownedProjectId={canDeleteEntities ? projectSelection.selectedProjectId : undefined}
    >
      <React.Suspense
        fallback={
          <main className="app-shell" aria-busy="true">
            <p>{workspaceText.loadingInterface}</p>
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
          operationsTab={route.operationsTab}
          analyticsTab={route.analyticsTab}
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
          onOpenLaunchResult={openLaunchResult}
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
        onCancel={closeDialog}
        onConfirm={confirmDelete}
      />
      <QuarantineDialog
        request={quarantineRequest}
        onCancel={closeDialog}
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
