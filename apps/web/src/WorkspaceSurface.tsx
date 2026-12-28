import { workspaceText } from "./i18n/workspaceText.js";
import { WorkspaceHeader, DeniedWorkspaceShell } from "./WorkspaceHeader.js";

import { Suspense, useLayoutEffect, useRef, type ReactNode } from "react";

import { type ApiState } from "./api.js";
import { WorkspaceNavigation } from "./WorkspaceNavigation.js";
import type { CurrentUser } from "./auth.js";
import type { ProjectSelection } from "./projectSelection.js";
import {
  M1_SURFACE_CONTRACT,
  assertM1SurfaceContract,
  emptyM1Workspace,
  type LaunchListItem,
  type M1Workspace,
  type ResultStatus,
  type TestResult
} from "./m1Workspace.js";
import { workspaceScreens } from "./workspaceScreens.js";

import { useIntegrationLinkProviders } from "./useIntegrationLinkProviders.js";
import {
  isReferenceWorkspaceMode,
  LIST_PAGE_SIZE,
  modeLabels,
  type CaseView,
  type DashboardTab,
  type WorkspaceMode
} from "./workspaceRouting.js";
assertM1SurfaceContract(M1_SURFACE_CONTRACT);

type WorkspaceSurfaceProps = {
  screens?: typeof workspaceScreens;
  apiState: ApiState;
  defectRouteId?: string | undefined;
  launchRouteId?: string | undefined;
  launchRouteQuery?: string | undefined;
  launchRouteTab?: string | undefined;
  launchRouteResultId?: string | undefined;
  launchRouteResultTab?: string | undefined;
  currentUser?:
    (Pick<CurrentUser, "id" | "name" | "email"> & Partial<Pick<CurrentUser, "role">>) | undefined;
  mode: WorkspaceMode;
  projectSelection?: ProjectSelection | undefined;
  settingsRouteTab?: string | undefined;
  operationsTab?: "server" | "storage" | undefined;
  analyticsTab?: "stability" | undefined;
  selectedId: string;
  listPageIndex?: number | undefined;
  listPageSize?: number | undefined;
  listQuery?: string | undefined;
  resultPageIndex?: number | undefined;
  resultPageSize?: number | undefined;
  resultFilterPending?: boolean | undefined;
  resultQuery?: string | undefined;
  resultStatusFilter?: ResultStatus | undefined;
  runsRoute?: string | undefined;
  dashboardTab?: DashboardTab | undefined;
  caseFromCoverage?: boolean | undefined;
  testCaseRouteId?: string | undefined;
  testCaseRouteTab?: string | undefined;
  workspace: M1Workspace;
  workspaceLoading?: boolean;
  onModeChange: (mode: WorkspaceMode) => void;
  onRefreshProjects?: (() => void) | undefined;
  onSelectProject?: ((projectId: string) => void) | undefined;
  onOpenLaunch?: ((id: string) => void) | undefined;
  onOpenLaunchStatus?: ((id: string, status: ResultStatus) => void) | undefined;
  onOpenLaunchList?: (() => void) | undefined;
  onOpenLaunchResult?: ((id: string, launchId?: string, testCaseId?: string) => void) | undefined;
  onOpenLaunchResultsByTag?: ((tag: string, resultId: string) => void) | undefined;
  onOpenLaunchResultTab?: ((tab: string) => void) | undefined;
  onOpenLaunchTab?: ((tab: string, queryOverride?: string) => void) | undefined;
  onOpenDefect?: ((id: string) => void) | undefined;
  onOpenSettingsTab?: ((tab: string) => void) | undefined;
  onOpenTypographySettings?: (() => void) | undefined;
  onOpenTestCase?: ((testCaseId: string, view?: "archived") => void) | undefined;
  onOpenTestCaseTab?: ((tab: string) => void) | undefined;
  onRefreshWorkspace?: (() => void) | undefined;
  onListPageIndexChange?: ((index: number) => void) | undefined;
  onListPageSizeChange?: ((size: number) => void) | undefined;
  onListQueryChange?: ((query: string) => void) | undefined;
  onResultPageIndexChange?: ((index: number) => void) | undefined;
  onResultPageSizeChange?: ((size: number) => void) | undefined;
  onResultQueryChange?: ((query: string) => void) | undefined;
  onResultStatusFilterChange?: ((status: ResultStatus | undefined) => void) | undefined;
  onSelect: (id: string) => void;
  onDeleteDefect?: ((id: string) => void) | undefined;
  onDeleteLaunch?: ((id: string) => void) | undefined;
  caseView?: CaseView | undefined;
  caseFolders?: import("./referenceScreens/CaseFolders.js").CaseFolderControl | undefined;
  onCaseViewChange?: ((view: CaseView) => void) | undefined;
  onCaseSaved?: import("./referenceScreens/CaseManagement.js").OnCaseSaved | undefined;
  onToggleMuteResult?: ((id: string) => void) | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
};

export function WorkspaceSurface({
  screens = workspaceScreens,
  apiState,
  defectRouteId,
  launchRouteId,
  launchRouteQuery,
  launchRouteTab,
  launchRouteResultId,
  launchRouteResultTab,
  currentUser,
  mode,
  projectSelection,
  settingsRouteTab,
  operationsTab,
  analyticsTab,
  selectedId,
  listPageIndex,
  listPageSize,
  listQuery,
  resultPageIndex,
  resultPageSize,
  resultFilterPending = false,
  resultQuery,
  resultStatusFilter,
  runsRoute,
  dashboardTab,
  caseFromCoverage,
  testCaseRouteId,
  testCaseRouteTab,
  workspace: loadedWorkspace,
  workspaceLoading = false,
  onModeChange,
  onRefreshProjects,
  onSelectProject,
  onOpenLaunch,
  onOpenLaunchStatus,
  onOpenLaunchList,
  onOpenLaunchResult,
  onOpenLaunchResultsByTag,
  onOpenLaunchResultTab,
  onOpenLaunchTab,
  onOpenDefect,
  onOpenSettingsTab,
  onOpenTypographySettings,
  onOpenTestCase,
  onOpenTestCaseTab,
  onRefreshWorkspace,
  onListPageIndexChange,
  onListPageSizeChange,
  onListQueryChange,
  onResultPageIndexChange,
  onResultPageSizeChange,
  onResultQueryChange,
  onResultStatusFilterChange,
  onSelect,
  onDeleteDefect,
  onDeleteLaunch,
  caseView,
  caseFolders,
  onCaseSaved,
  onCaseViewChange,
  onToggleMuteResult,
  onUnlinkResultDefect
}: WorkspaceSurfaceProps) {
  const {
    JobsWorkspace,
    OperationsScreen,
    AnalyticsReferenceScreen,
    DashboardReferenceScreen,
    DefectsReferenceScreen,
    LaunchesReferenceScreen,
    ProjectSettingsReferenceScreen,
    ProjectsReferenceScreen,
    TestCaseDetailReferenceScreen,
    RunsScreen,
    AutomationReferenceScreen
  } = screens;
  const currentUserId = currentUser?.id;
  const workspace =
    projectSelection !== undefined &&
    (projectSelection.selectedProjectId === undefined ||
      loadedWorkspace.projectId !== projectSelection.selectedProjectId)
      ? emptyM1Workspace
      : loadedWorkspace;
  const integrationProviders = useIntegrationLinkProviders(
    projectSelection?.selectedProjectId ?? workspace.projectId
  );
  const selectedProject = projectSelection?.projects.find(
    (project) => project.id === projectSelection.selectedProjectId
  );
  const denied = apiState.denied;
  const referenceMode =
    isReferenceWorkspaceMode(mode) && (denied === undefined || mode === "projects");
  const splitReferenceMode =
    referenceMode && (mode === "launch" || mode === "case" || mode === "defects");
  const fullCasePage =
    referenceMode &&
    mode === "case" &&
    Boolean(testCaseRouteId) &&
    (!projectSelection ||
      (projectSelection.status === "ready" && projectSelection.selectedProjectId !== undefined));
  const screenOwnsMain =
    (denied === undefined || mode === "projects") &&
    (mode === "projects" || mode === "dashboard" || mode === "settings");

  return (
    <div
      className={`app-shell ${referenceMode ? "app-shell--reference" : ""}${fullCasePage ? " app-shell--case-detail" : ""}`}
    >
      {!fullCasePage && (
        <WorkspaceNavigation
          activeMode={mode}
          onModeChange={onModeChange}
          onOpenTypographySettings={onOpenTypographySettings}
          selectedProjectName={selectedProject?.name ?? selectedProject?.key}
        />
      )}

      <section className={`workspace ${referenceMode ? "reference-workspace-shell" : ""}`}>
        {referenceMode ? null : (
          <WorkspaceHeader
            apiState={apiState}
            launch={workspace.launch}
            mode={mode}
            projectName={selectedProject?.name ?? selectedProject?.key}
          />
        )}
        {workspaceLoading ? <WorkspaceLoadingIndicator /> : null}
        {apiState.error !== undefined ? (
          <div className="workspace-error-toast" role="alert">
            <strong>{workspaceText.cannotCompleteAction}</strong>
            <span>{apiState.error}</span>
          </div>
        ) : null}

        <div
          className={`workspace-body ${referenceMode ? "reference-workspace-body" : ""} ${
            splitReferenceMode ? "reference-workspace-body--split" : ""
          }`}
        >
          <Suspense
            fallback={
              <div className="primary-column" role="status">
                {workspaceText.loadingInterface}
              </div>
            }
          >
            <WorkspaceMain
              mode={mode}
              projectSelection={projectSelection}
              workspaceLoading={workspaceLoading}
              screenOwnsMain={screenOwnsMain}
              referenceMode={referenceMode}
              splitReferenceMode={splitReferenceMode}
            >
              {mode === "projects" ? (
                <ProjectsReferenceScreen
                  error={projectSelection?.error}
                  onRetry={onRefreshProjects}
                  onSelectProject={onSelectProject}
                  projects={projectSelection?.projects}
                  selectedProjectId={projectSelection?.selectedProjectId}
                  status={projectSelection?.status}
                />
              ) : denied !== undefined ? (
                <DeniedWorkspaceShell denied={denied} requestedMode={mode} />
              ) : projectSelection !== undefined &&
                (projectSelection.status !== "ready" ||
                  projectSelection.selectedProjectId === undefined) ? (
                <ProjectsReferenceScreen
                  error={projectSelection.error}
                  onRetry={onRefreshProjects}
                  onSelectProject={onSelectProject}
                  projects={projectSelection.projects}
                  selectedProjectId={projectSelection.selectedProjectId}
                  status={projectSelection.status}
                />
              ) : mode === "dashboard" ? (
                <DashboardReferenceScreen
                  currentUserId={currentUserId}
                  tab={dashboardTab}
                  key={`${currentUserId ?? ""}:${projectSelection?.selectedProjectId ?? ""}`}
                  launchItems={workspace.launchItems}
                  projectId={projectSelection?.selectedProjectId ?? workspace.projectId}
                  results={workspace.results}
                  onOpenResult={onOpenLaunchResult}
                  storageScope={
                    currentUserId !== undefined && projectSelection?.selectedProjectId !== undefined
                      ? `${currentUserId}:${projectSelection.selectedProjectId}`
                      : undefined
                  }
                />
              ) : mode === "launch" ? (
                <LaunchesReferenceScreen
                  integrationProviders={integrationProviders}
                  projectId={projectSelection?.selectedProjectId ?? workspace.projectId}
                  launchDetailLoading={workspaceLoading && launchRouteId !== undefined}
                  launchDetailPartial={getLaunchPartialState(
                    workspace.launchItems,
                    workspace.results,
                    launchRouteId
                  )}
                  launchItems={workspace.launchItems}
                  launchPage={workspace.launchPage}
                  launchPageIndex={listPageIndex}
                  launchPageSize={listPageSize}
                  launchListLoading={workspaceLoading && launchRouteId === undefined}
                  launchListPartial={
                    workspace.launchItems.length >= LIST_PAGE_SIZE
                      ? {
                          loadedCount: workspace.launchItems.length,
                          message: workspaceText.loadedFirstPageLaunches
                        }
                      : undefined
                  }
                  loadingScope={getLaunchLoadingScope(
                    workspaceLoading,
                    launchRouteId,
                    launchRouteResultId
                  )}
                  routeLaunchId={launchRouteId}
                  routeQuery={launchRouteQuery}
                  routeLaunchTab={launchRouteTab}
                  routeResultId={launchRouteResultId}
                  routeResultTab={launchRouteResultTab}
                  resultLoading={workspaceLoading && launchRouteResultId !== undefined}
                  resultPage={workspace.resultPage}
                  resultPageIndex={resultPageIndex}
                  resultPageSize={resultPageSize}
                  resultFilterPending={resultFilterPending}
                  resultQuery={resultQuery}
                  resultStatusFilter={resultStatusFilter}
                  resultPartial={
                    launchRouteResultId !== undefined && workspace.results.length <= 1
                      ? {
                          loadedCount: workspace.results.length,
                          message: workspaceText.openedSelectedResultWithoutLoading
                        }
                      : undefined
                  }
                  results={workspace.results}
                  selectedResultDetail={workspace.selectedResultDetail}
                  selectedResultId={selectedId}
                  onOpenLaunch={onOpenLaunch}
                  onOpenLaunchStatus={onOpenLaunchStatus}
                  onLaunchPageIndexChange={onListPageIndexChange}
                  onLaunchPageSizeChange={onListPageSizeChange}
                  onLaunchQueryChange={onListQueryChange}
                  onOpenLaunchList={onOpenLaunchList}
                  onOpenResult={onOpenLaunchResult}
                  onOpenTestCase={onOpenTestCase}
                  onOpenResultTab={onOpenLaunchResultTab}
                  onOpenTab={onOpenLaunchTab}
                  onRefresh={onRefreshWorkspace}
                  onResultPageIndexChange={onResultPageIndexChange}
                  onResultPageSizeChange={onResultPageSizeChange}
                  onResultQueryChange={onResultQueryChange}
                  onResultStatusFilterChange={onResultStatusFilterChange}
                  onSelectResult={onSelect}
                  onDeleteLaunch={onDeleteLaunch}
                  onToggleMuteResult={onToggleMuteResult}
                  onUnlinkResultDefect={onUnlinkResultDefect}
                />
              ) : mode === "runs" ? (
                <RunsScreen
                  key={projectSelection?.selectedProjectId}
                  projectId={projectSelection?.selectedProjectId ?? workspace.projectId ?? ""}
                  route={runsRoute}
                />
              ) : mode === "case" ? (
                <TestCaseDetailReferenceScreen
                  apiState={apiState}
                  currentUserName={currentUser?.name || currentUser?.email || currentUserId}
                  key={projectSelection?.selectedProjectId ?? workspace.projectId}
                  caseView={caseView}
                  caseFolders={caseFolders}
                  loading={workspaceLoading}
                  onCaseViewChange={onCaseViewChange}
                  projectName={selectedProject?.name ?? selectedProject?.key}
                  onRetry={onRefreshWorkspace}
                  onCaseSaved={onCaseSaved}
                  onOpenCase={onOpenTestCase}
                  integrationProviders={integrationProviders}
                  projectId={projectSelection?.selectedProjectId ?? workspace.projectId}
                  page={workspace.testCasePage}
                  pageIndex={listPageIndex}
                  pageSize={listPageSize}
                  query={listQuery}
                  selectedDetail={workspace.selectedTestCaseDetail}
                  routeTab={testCaseRouteTab}
                  results={workspace.results}
                  selectedId={testCaseRouteId}
                  onSelect={onSelect}
                  runId={runsRoute}
                  fromCoverage={caseFromCoverage}
                  onOpenList={() => onModeChange("case")}
                  onPageIndexChange={onListPageIndexChange}
                  onPageSizeChange={onListPageSizeChange}
                  onQueryChange={onListQueryChange}
                  onOpenResult={onOpenLaunchResult}
                  onOpenLaunchResultsByTag={onOpenLaunchResultsByTag}
                  onOpenTab={onOpenTestCaseTab}
                />
              ) : mode === "defects" ? (
                <DefectsReferenceScreen
                  projectId={projectSelection?.selectedProjectId ?? workspace.projectId}
                  page={workspace.defectPage}
                  pageIndex={listPageIndex}
                  pageSize={listPageSize}
                  query={listQuery}
                  selectedDetail={workspace.selectedDefectDetail}
                  routeDefectId={defectRouteId}
                  results={workspace.results}
                  onDeleteDefect={onDeleteDefect}
                  onPageIndexChange={onListPageIndexChange}
                  onPageSizeChange={onListPageSizeChange}
                  onQueryChange={onListQueryChange}
                  onOpenDefect={onOpenDefect}
                  onOpenList={() => onModeChange("defects")}
                />
              ) : mode === "automation" ? (
                <AutomationReferenceScreen projectId={projectSelection?.selectedProjectId} />
              ) : mode === "operations" ? (
                <OperationsScreen
                  key={currentUserId}
                  projectId={projectSelection?.selectedProjectId ?? workspace.projectId}
                  projects={projectSelection?.projects}
                  admin={currentUser?.role === "admin"}
                  tab={operationsTab}
                />
              ) : mode === "analytics" ? (
                <AnalyticsReferenceScreen
                  tab={analyticsTab}
                  projectId={
                    projectSelection?.selectedProjectId ??
                    workspace.projectId ??
                    workspace.launchItems.find((item) => item.projectId !== undefined)?.projectId
                  }
                  results={workspace.results}
                  onOpenResult={onOpenLaunchResult}
                />
              ) : mode === "settings" ? (
                <ProjectSettingsReferenceScreen
                  key={projectSelection?.selectedProjectId}
                  projectId={projectSelection?.selectedProjectId}
                  routeTab={settingsRouteTab}
                  onOpenTab={onOpenSettingsTab}
                />
              ) : (
                <JobsWorkspace apiState={apiState} />
              )}
            </WorkspaceMain>
          </Suspense>
        </div>
      </section>
    </div>
  );
}

function WorkspaceLoadingIndicator() {
  return (
    <div
      className="workspace-loading-indicator"
      role="status"
      aria-atomic="true"
      aria-live="polite"
    >
      <span aria-hidden="true" />
      <strong>{workspaceText.refreshingData}</strong>
    </div>
  );
}

function getLaunchLoadingScope(
  workspaceLoading: boolean,
  launchRouteId: string | undefined,
  launchRouteResultId: string | undefined
): Array<"launch-list" | "launch-detail" | "result"> | undefined {
  if (!workspaceLoading) {
    return undefined;
  }

  if (launchRouteResultId !== undefined) {
    return ["result"];
  }

  if (launchRouteId !== undefined) {
    return ["launch-detail"];
  }

  return ["launch-list"];
}

function getLaunchPartialState(
  launchItems: LaunchListItem[],
  results: TestResult[],
  launchId: string | undefined
):
  | {
      loadedCount: number;
      message: string;
      totalCount: number;
    }
  | undefined {
  if (launchId === undefined) {
    return undefined;
  }

  const launch = launchItems.find((item) => item.id === launchId);
  if (launch === undefined) {
    return undefined;
  }

  const totalCount = getLaunchCounterTotal(launch);
  if (totalCount <= results.length) {
    return undefined;
  }

  return {
    loadedCount: results.length,
    message: workspaceText.loadedFirstPageLaunchResults,
    totalCount
  };
}

function getLaunchCounterTotal(launch: LaunchListItem): number {
  return Object.values(launch.counters).reduce((total, count) => total + count, 0);
}

// The layout effect runs when the destination actually mounts, including
// the first visit while the screen module is still loading.
function WorkspaceMain({
  mode,
  projectSelection,
  workspaceLoading,
  screenOwnsMain,
  referenceMode,
  splitReferenceMode,
  children
}: {
  mode: WorkspaceMode;
  projectSelection: ProjectSelection | undefined;
  workspaceLoading: boolean;
  screenOwnsMain: boolean;
  referenceMode: boolean;
  splitReferenceMode: boolean;
  children: ReactNode;
}) {
  const primaryColumnRef = useRef<HTMLElement>(null);
  const previousModeRef = useRef(mode);
  const headingFocusPendingRef = useRef(false);

  useLayoutEffect(() => {
    if (previousModeRef.current !== mode) {
      previousModeRef.current = mode;
      headingFocusPendingRef.current = document.activeElement === document.body;
    }
    if (!headingFocusPendingRef.current) {
      return;
    }

    const screen = primaryColumnRef.current?.firstElementChild;
    if (screen === null || screen === undefined) {
      return;
    }
    if (mode !== "projects" && screen.classList.contains("projects-reference")) {
      return;
    }

    const heading = screen.querySelector<HTMLElement>("h1");
    if (heading === null) {
      return;
    }
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    headingFocusPendingRef.current = false;
  }, [mode, projectSelection?.selectedProjectId, projectSelection?.status, workspaceLoading]);
  return (
    <section
      ref={primaryColumnRef}
      className={`primary-column ${referenceMode ? "reference-primary-column" : ""} ${
        splitReferenceMode ? "reference-primary-column--split" : ""
      }`}
      role={screenOwnsMain ? undefined : "main"}
      aria-label={screenOwnsMain ? undefined : modeLabels[mode]}
    >
      {children}
    </section>
  );
}
