import { commonText } from "../i18n/commonText.js";
import { dashboardText } from "../i18n/dashboardText.js";
import { widgetTitle } from "./dashboardDisplay.js";
import {
  ArrowUpRight,
  BarChart3,
  Bot,
  ChartNoAxesCombined,
  CircleAlert,
  LayoutGrid,
  Plus
} from "lucide-react";
import { useEffect, useState } from "react";

import type { LaunchListItem, TestResult } from "../m1Workspace.js";
import { ScreenTabs } from "../ScreenTabs.js";
import { type DashboardTab, getHashFromRoute } from "../workspaceRouting.js";

import "./DashboardReferenceScreen.css";
import "./DashboardReferenceWidgets.css";
import "./DashboardReferenceDialogs.css";
import "./DashboardReferenceResponsive.css";

import {
  DashboardDeleteWidgetDialog,
  DashboardWidgetComposerDialog
} from "./DashboardWidgetDialogs.js";
import { useDashboardWidgetActions } from "./useDashboardWidgetActions.js";
import { WidgetSettingsProvider } from "./WidgetSettings.js";
import { DashboardLaunchSummary } from "./DashboardLaunchSummary.js";
import { ProjectQuality } from "./ProjectQuality.js";
import { AutomationCoverage } from "./AutomationCoverage.js";
import { useFailureWidgets, useLaunchSummary } from "./launchWidgetQueries.js";
import { FailureDashboard } from "./FailureDashboard.js";
import type { SavedDashboardWidget } from "./DashboardReferenceModel.js";
import {
  loadSelectedDashboardLaunch,
  saveSelectedDashboardLaunch
} from "./DashboardReferenceStorage.js";
import { DashboardWidgetGrid } from "./DashboardReferenceWidgets.js";
import { useDashboardAggregate } from "./useDashboardAggregate.js";
import { useDashboardLaunchCatalog } from "./useDashboardLaunchCatalog.js";
import "./Dashboards.css";

type DashboardProps = {
  tab?: DashboardTab | undefined;
  launchItems?: LaunchListItem[];
  results?: TestResult[];
  onOpenResult?: ((id: string, launchId: string) => void) | undefined;
  projectId?: string | undefined;
  storageScope?: string | undefined;
  currentUserId?: string | undefined;
};
const tabs = (
  [
    { id: "quality", label: dashboardText.projectQuality, icon: ChartNoAxesCombined },
    { id: "automation", label: dashboardText.automatedTestCoverage, icon: Bot },
    { id: "failures", label: dashboardText.failureAnalysis, icon: CircleAlert },
    { id: "widgets", label: dashboardText.myWidgets, icon: LayoutGrid }
  ] as const
).map((item) => ({
  ...item,
  href: getHashFromRoute({ mode: "dashboard", dashboardTab: item.id })
}));

export function DashboardReferenceScreen(props: DashboardProps) {
  const tab = props.tab ?? (props.projectId ? "quality" : "widgets");
  return (
    <main className="dashboard-reference-screen" aria-label={commonText.dashboards}>
      <section className="dashboard-reference-frame" aria-labelledby="dashboard-reference-title">
        <header className="dashboard-reference-head">
          <div className="boards-title">
            <h1 id="dashboard-reference-title">{commonText.dashboards}</h1>
            <a
              className="dashboard-reference-project-link"
              href={getHashFromRoute({ mode: "analytics" })}
            >
              {commonText.analytics} <ArrowUpRight aria-hidden="true" size={16} />
            </a>
          </div>
          <ScreenTabs
            className="boards-nav"
            wrapperClassName="boards-tab-bar"
            label={commonText.dashboards}
            activeId={tab}
            items={tabs}
          />
        </header>
        {props.currentUserId && !props.projectId ? (
          <div className="dashboard-reference-data-state" role="status">
            {dashboardText.selectProjectOpenDashboards}
          </div>
        ) : (
          <WidgetSettingsProvider
            key={JSON.stringify([props.projectId, props.currentUserId, props.storageScope, tab])}
            currentUserId={props.currentUserId}
            projectId={props.projectId}
            scope={props.storageScope ?? props.projectId}
          >
            {tab === "automation" && props.projectId ? (
              <AutomationCoverage
                key={props.storageScope ?? props.projectId}
                projectId={props.projectId}
                scope={props.storageScope ?? props.projectId}
              />
            ) : tab === "quality" && props.projectId ? (
              <ProjectQuality projectId={props.projectId} />
            ) : (
              <LaunchDashboard key={tab} {...props} />
            )}
          </WidgetSettingsProvider>
        )}
      </section>
    </main>
  );
}

function LaunchDashboard({
  launchItems = [],
  onOpenResult,
  projectId,
  storageScope,
  tab
}: DashboardProps) {
  const failures = tab === "failures";
  const { savedWidgets, openComposer, openEditor, deleteWidget, composer, deletion } =
    useDashboardWidgetActions();
  const launchCatalog = useDashboardLaunchCatalog(projectId, launchItems);
  const selectionScope = storageScope ?? projectId;
  const [selectedLaunchId, setSelectedLaunchId] = useState<string | undefined>(() =>
    loadSelectedDashboardLaunch(selectionScope)
  );
  const selectedLaunch =
    launchCatalog.items.find((launch) => launch.id === selectedLaunchId) ?? launchCatalog.items[0];
  const triage = useFailureWidgets(selectedLaunch?.id);
  const { request: summaryRequest } = useLaunchSummary(selectedLaunch?.id);
  const { state: dataState, retry: retryDataLoad } = useDashboardAggregate(
    selectedLaunch?.id,
    failures
      ? triage.requests
      : summaryRequest && savedWidgets.length
        ? [...savedWidgets, summaryRequest]
        : savedWidgets
  );

  useEffect(() => {
    setSelectedLaunchId(loadSelectedDashboardLaunch(selectionScope));
  }, [selectionScope]);

  const selectLaunch = (launchId: string) => {
    setSelectedLaunchId(launchId);
    saveSelectedDashboardLaunch(launchId, selectionScope);
  };

  return (
    <>
      <div className="dashboard-reference-head-actions">
        <h2>
          {failures ? dashboardText.launchFailures : dashboardText.myWidgets}{" "}
          <span className="dashboard-reference-scope">{dashboardText.singleLaunch}</span>
        </h2>
        <div className="dashboard-reference-launch-control">
          <label className="dashboard-reference-launch-picker">
            <span>{commonText.selectedLaunch}</span>
            <select
              disabled={launchCatalog.items.length === 0}
              onChange={(event) => selectLaunch(event.target.value)}
              title={selectedLaunch?.name}
              value={selectedLaunch?.id ?? ""}
            >
              {launchCatalog.items.length === 0 ? (
                <option value="">
                  {launchCatalog.status === "loading"
                    ? commonText.loadingLaunches
                    : launchCatalog.status === "error"
                      ? dashboardText.listUnavailable
                      : commonText.noLaunches}
                </option>
              ) : null}
              {launchCatalog.items.map((launch) => (
                <option key={launch.id} value={launch.id}>
                  {launch.name}
                </option>
              ))}
            </select>
          </label>
          {launchCatalog.status !== "ready" || launchCatalog.hasMore ? (
            <div
              className={`dashboard-reference-launch-catalog${launchCatalog.status === "error" ? " is-error" : ""}`}
              role={launchCatalog.status === "error" ? "alert" : "status"}
            >
              <span>
                {launchCatalog.status === "loading"
                  ? dashboardText.loadingLaunches
                  : launchCatalog.status === "loading-more"
                    ? dashboardText.loadingEarlierLaunches
                    : launchCatalog.status === "error"
                      ? launchCatalog.items.length > 0
                        ? dashboardText.couldntLoadRemainingLaunches
                        : commonText.cannotLoadLaunches
                      : dashboardText.ofLaunches(
                          Math.min(
                            launchCatalog.items.length,
                            launchCatalog.total ?? launchCatalog.items.length
                          ),
                          launchCatalog.total ?? launchCatalog.items.length
                        )}
              </span>
              {launchCatalog.status === "error" ? (
                <button onClick={launchCatalog.retry} type="button">
                  {commonText.retry}
                </button>
              ) : launchCatalog.hasMore ? (
                <button
                  disabled={launchCatalog.status === "loading-more"}
                  onClick={() => void launchCatalog.loadMore()}
                  type="button"
                >
                  {commonText.showEarlier}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {!failures && (
          <button
            className="dashboard-reference-primary-button"
            onClick={openComposer}
            type="button"
          >
            <Plus aria-hidden="true" size={17} />
            {dashboardText.addWidget}
          </button>
        )}
      </div>
      {failures || savedWidgets.length > 0 ? (
        <DashboardDataContent
          triage={failures ? triage : undefined}
          catalogStatus={launchCatalog.status}
          dataState={dataState}
          launch={selectedLaunch}
          onRetryCatalog={launchCatalog.retry}
          onRetry={retryDataLoad}
          onDelete={deleteWidget}
          onEdit={openEditor}
          onOpenResult={onOpenResult}
          widgets={failures ? triage.requests : savedWidgets}
        />
      ) : (
        <section
          className="dashboard-reference-empty-state"
          aria-label={dashboardText.emptyDashboard}
        >
          <div className="dashboard-reference-empty-icon">
            <BarChart3 aria-hidden="true" size={36} />
          </div>
          <h2>{dashboardText.noWidgetsYet}</h2>
          <p>{dashboardText.addMetricsBasedOnSelected}</p>
          <button
            className="dashboard-reference-secondary-button"
            onClick={openComposer}
            type="button"
          >
            <Plus aria-hidden="true" size={16} />
            {dashboardText.addYourFirstWidget}
          </button>
        </section>
      )}
      {composer ? (
        <DashboardWidgetComposerDialog launchId={selectedLaunch?.id} {...composer} />
      ) : null}
      {deletion ? <DashboardDeleteWidgetDialog {...deletion} /> : null}
    </>
  );
}

function DashboardDataContent({
  triage,
  catalogStatus,
  dataState,
  launch,
  onRetry,
  onRetryCatalog,
  onDelete,
  onEdit,
  onOpenResult,
  widgets
}: {
  triage: ReturnType<typeof useFailureWidgets> | undefined;
  catalogStatus: ReturnType<typeof useDashboardLaunchCatalog>["status"];
  dataState: ReturnType<typeof useDashboardAggregate>["state"];
  launch?: LaunchListItem | undefined;
  onRetry: () => void;
  onRetryCatalog: () => void;
  onDelete: (widgetId: string) => void;
  onEdit: (widget: SavedDashboardWidget) => void;
  onOpenResult?: ((id: string, launchId: string) => void) | undefined;
  widgets: SavedDashboardWidget[];
}) {
  if (dataState.status === "empty") {
    if (catalogStatus === "loading") {
      return (
        <div className="dashboard-reference-data-state" role="status">
          <strong>{commonText.loadingLaunchList}</strong>
          <span>{dashboardText.widgetsWillAppearOnceYou}</span>
        </div>
      );
    }
    if (catalogStatus === "error") {
      return (
        <div className="dashboard-reference-data-state is-error" role="alert">
          <strong>{dashboardText.couldntLoadLaunches}</strong>
          <span>{dashboardText.tryAgainSelectLaunchWidgets}</span>
          <button
            className="dashboard-reference-secondary-button"
            onClick={onRetryCatalog}
            type="button"
          >
            {commonText.retryLoading}
          </button>
        </div>
      );
    }
    return (
      <div className="dashboard-reference-data-state" role="status">
        <strong>{dashboardText.noLaunchesYet}</strong>
        <span>{dashboardText.onceYouCreateLaunchYou}</span>
      </div>
    );
  }

  if (dataState.status === "loading") {
    return (
      <>
        <div aria-live="polite" className="dashboard-reference-data-state" role="status">
          <strong>{dashboardText.calculatingLaunchMetrics}</strong>
          <span>{dashboardText.gatheringDataFromAllResults}</span>
        </div>
        <section
          className="dashboard-reference-widget-grid"
          aria-label={dashboardText.loadingWidgets}
        >
          {widgets.map((widget) => (
            <article className="dashboard-reference-widget-card is-loading" key={widget.id}>
              <header>
                <div>
                  <strong>{widgetTitle(widget)}</strong>
                  <small>{dashboardText.thqlWaitingForData}</small>
                </div>
              </header>
              <span className="dashboard-reference-widget-placeholder" aria-hidden="true" />
            </article>
          ))}
        </section>
      </>
    );
  }

  if (dataState.status === "error") {
    return (
      <div className="dashboard-reference-data-state is-error" role="alert">
        <strong>{dashboardText.couldntCalculateLaunchMetrics}</strong>
        {triage && (
          <div className="board-recover">
            {triage.settings.map((c, i) => (
              <span key={i}>
                {c.title}
                {c.settings}
              </span>
            ))}
          </div>
        )}
        <span>{dashboardText.checkServerAvailableTryAgain}</span>
        <button className="dashboard-reference-secondary-button" onClick={onRetry} type="button">
          {commonText.retryLoading}
        </button>
      </div>
    );
  }

  const { aggregate } = dataState;
  if (triage)
    return (
      <FailureDashboard
        configs={triage.settings}
        aggregate={aggregate}
        launch={launch}
        onRefresh={onRetry}
      />
    );
  return (
    <>
      <DashboardLaunchSummary aggregate={aggregate} launch={launch} onRefresh={onRetry} />
      {aggregate.totalResults === 0 ? (
        <div className="dashboard-reference-zero-results" role="status">
          <strong>{dashboardText.noResultsLaunchYet}</strong>
          <span>{dashboardText.widgetsWillShowMetricsOnce}</span>
        </div>
      ) : null}
      <div className="dashboard-reference-widgets-heading">
        <h2>{dashboardText.widgets}</h2>
        <span>{widgets.length}</span>
      </div>
      <DashboardWidgetGrid
        aggregate={aggregate}
        onDelete={onDelete}
        onEdit={onEdit}
        onOpenResult={onOpenResult}
        widgets={widgets}
      />
    </>
  );
}
