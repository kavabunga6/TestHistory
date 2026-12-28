import { AnalyticsTabs, StabilityScreen } from "../operations/StabilityScreen.js";
import { analyticsText } from "../i18n/analyticsText.js";
import { commonText } from "../i18n/commonText.js";
import { AlertTriangle, ArrowUpRight, BarChart3, Clock3, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import type { TestResult } from "../m1Workspace.js";
import { getHashFromRoute } from "../workspaceRouting.js";

import { ManagementHeader, ManagementSearch } from "./ManagementHeader.js";
import "./AnalyticsReferenceScreen.css";
import "./AnalyticsReferenceResponsive.css";
import {
  buildAnalyticsModel,
  buildServerAnalyticsModel,
  formatCount
} from "./AnalyticsReferenceModel.js";
import { useProjectAnalyticsResults } from "./AnalyticsReferenceData.js";
import { AnalyticsReferenceContent } from "./AnalyticsReferenceContent.js";
import { useProjectLaunchTrend } from "./useProjectLaunchTrend.js";

type AnalyticsReferenceScreenProps = {
  projectId?: string | undefined;
  results: TestResult[];
  onOpenResult?: ((id: string, launchId?: string) => void) | undefined;
};

export function AnalyticsReferenceScreen({
  tab,
  ...props
}: AnalyticsReferenceScreenProps & { tab?: "stability" | undefined }) {
  return tab === "stability" ? (
    <StabilityScreen projectId={props.projectId} />
  ) : (
    <AnalyticsOverview {...props} />
  );
}

function AnalyticsOverview({ projectId, results, onOpenResult }: AnalyticsReferenceScreenProps) {
  const [query, setQuery] = useState("");
  const localModel = useMemo(() => buildAnalyticsModel(results, query), [query, results]);
  const projectResults = useProjectAnalyticsResults(projectId, query);
  const launchTrend = useProjectLaunchTrend(projectId);
  const serverReady = projectResults.status === "ready" && projectResults.read !== undefined;
  const model = useMemo(
    () =>
      serverReady && projectResults.read !== undefined
        ? buildServerAnalyticsModel(projectResults.read)
        : localModel,
    [localModel, projectResults.read, serverReady]
  );
  const hasQuery = query.trim().length > 0;
  const emptyState =
    model.filteredTotal === 0
      ? serverReady && model.total === 0
        ? {
            title: analyticsText.noResultsProjectYet,
            description: analyticsText.uploadTestResultsSeeProject
          }
        : projectResults.status === "error"
          ? {
              title: analyticsText.noResultsAvailable,
              description: analyticsText.couldntLoadProjectAnalyticsTry
            }
          : projectResults.status === "loading"
            ? {
                title: hasQuery
                  ? analyticsText.searchingProjectResults
                  : analyticsText.loadingProjectResults,
                description: analyticsText.summaryWillAppearWhenData
              }
            : hasQuery && model.total > 0
              ? {
                  title: analyticsText.noResultsFound,
                  description: analyticsText.changeQueryOrClearSearch
                }
              : {
                  title: analyticsText.noProjectSelected,
                  description: analyticsText.selectProjectSeeAnalytics
                }
      : undefined;

  return (
    <section
      className="analytics-reference-screen management-page management-layout"
      aria-label={commonText.analytics}
      aria-busy={projectResults.status === "loading"}
    >
      <ManagementHeader
        icon={BarChart3}
        title={commonText.analytics}
        badge={
          <span
            className={`management-badge analytics-reference-scope${serverReady ? "" : " is-partial"}`}
          >
            {serverReady ? analyticsText.entireProjectAllTime : analyticsText.partialData}
          </span>
        }
        description={
          <span role="status">
            {serverReady ? (
              <>
                {hasQuery ? commonText.found : analyticsText.analyzing}{" "}
                {formatCount(model.filteredTotal)}
                {hasQuery ? " " + analyticsText.of(formatCount(model.total)) : ""}{" "}
                {analyticsText.projectResults}
              </>
            ) : projectResults.status === "loading" ? (
              analyticsText.loadingResultsEntireProject
            ) : (
              <>
                {projectResults.status === "error"
                  ? analyticsText.projectAnalyticsUnavailable + " "
                  : null}
                {analyticsText.analyzing} {formatCount(model.filteredTotal)} {commonText.of}{" "}
                {formatCount(model.total)} {analyticsText.loadedResults}
              </>
            )}
          </span>
        }
      >
        <ManagementSearch
          label={analyticsText.searchAnalyticsSignals}
          placeholder={analyticsText.searchTests}
          value={query}
          onChange={setQuery}
        />
        <a
          className="analytics-reference-dashboard-link management-action"
          href={getHashFromRoute({ mode: "dashboard" })}
          aria-label={analyticsText.goToLaunchDashboard}
          title={analyticsText.goToLaunchDashboard}
        >
          <span>{analyticsText.goToLaunchDashboard}</span>
          <ArrowUpRight aria-hidden="true" size={16} />
        </a>
      </ManagementHeader>
      <AnalyticsTabs active="overview" />

      {!serverReady ? (
        <div
          className={`analytics-reference-availability${projectResults.status === "error" ? " is-error" : ""}`}
          role={projectResults.status === "error" ? "alert" : "status"}
        >
          {projectResults.status === "error" ? (
            <AlertTriangle aria-hidden="true" size={18} />
          ) : (
            <Clock3 aria-hidden="true" size={18} />
          )}
          <div>
            <strong>
              {model.total > 0
                ? analyticsText.showingOnlyDataLoadedSo
                : analyticsText.fullProjectDataIsntShown}
            </strong>
            <p>
              {projectResults.status === "error"
                ? analyticsText.analyticsQueryFailedMetricsBelow
                : projectResults.status === "loading"
                  ? analyticsText.preparingProjectSummaryNowMetrics
                  : analyticsText.selectProjectFullAnalyticsOnly}
            </p>
          </div>
          {projectResults.status === "error" ? (
            <button className="management-action" onClick={projectResults.retry} type="button">
              <RefreshCw aria-hidden="true" size={14} />
              {commonText.retry}
            </button>
          ) : null}
        </div>
      ) : null}

      {emptyState ? (
        <div className="analytics-reference-empty-state management-empty" role="status">
          <BarChart3 aria-hidden="true" size={24} />
          <strong>{emptyState.title}</strong>
          <p>{emptyState.description}</p>
          {hasQuery && model.total > 0 ? (
            <button className="management-action" onClick={() => setQuery("")} type="button">
              {commonText.clearSearch}
            </button>
          ) : null}
        </div>
      ) : (
        <AnalyticsReferenceContent
          hasQuery={hasQuery}
          model={model}
          onOpenResult={onOpenResult}
          projectResults={projectResults}
          serverReady={serverReady}
          launchTrend={launchTrend}
        />
      )}
    </section>
  );
}
