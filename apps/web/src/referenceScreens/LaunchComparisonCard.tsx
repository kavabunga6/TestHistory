import { formatStatus } from "../resultStatus.js";
import { formatDurationSeconds } from "../unitFormatters.js";
import { commonText } from "../i18n/commonText.js";
import { comparisonText } from "../i18n/comparisonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { locale } from "../i18n/language.js";
import {
  useLaunchComparison,
  type LaunchComparisonSession,
  type LaunchComparisonReadModel,
  type ComparisonFilter
} from "./useLaunchComparison.js";
export type { LaunchComparisonReadModel, LaunchComparisonSession } from "./useLaunchComparison.js";
import { GitCompareArrows, Grid2X2, LoaderCircle } from "lucide-react";
import { ScreenTabs } from "../ScreenTabs.js";

import type { LaunchListItem } from "../m1Workspace.js";
import { LaunchComparisonMatrix } from "./LaunchComparisonMatrix.js";
import { getLaunchTotal } from "./LaunchesReferenceModel.js";
import { ReferenceListPagination } from "./ReferenceListPagination.js";
import { useLaunchComparisonCandidates } from "./useLaunchComparisonCandidates.js";

const comparisonDateFormatter = new Intl.DateTimeFormat(locale, {
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  month: "2-digit",
  year: "2-digit"
});

export function LaunchComparisonScreen({
  initialSession,
  launch,
  launchItems,
  onSelectResult,
  onSessionChange
}: {
  initialSession?: LaunchComparisonSession | undefined;
  launch: LaunchListItem;
  launchItems: LaunchListItem[];
  onSelectResult: (id: string, launchId?: string) => void;
  onSessionChange?: ((session: LaunchComparisonSession) => void) | undefined;
}) {
  const { candidates, candidateStatus, hasMoreCandidates, loadMore, reload } =
    useLaunchComparisonCandidates(launch, launchItems);
  const {
    baselineId,
    comparison,
    page,
    pageSize,
    filter,
    mode,
    comparisonState,
    matrixSession,
    requestComparison,
    resetSelection,
    changeMode,
    saveMatrix
  } = useLaunchComparison(launch, initialSession, onSessionChange);
  return (
    <div className="launches-reference-comparison-page">
      <section
        className="launches-reference-comparison-screen"
        aria-label={launchCommonText.launchComparison}
      >
        <header className="launches-reference-comparison-heading">
          <span className="launches-reference-comparison-heading-icon" aria-hidden="true">
            <GitCompareArrows />
          </span>
          <span>
            <h1>{launchCommonText.launchComparison}</h1>
            <p>
              {mode === "pair"
                ? comparisonText.findChangesBetweenTwoLaunches
                : comparisonText.trackEachTestsStatusAcross}
            </p>
          </span>
        </header>

        <ScreenTabs<"pair" | "matrix">
          className="launches-reference-comparison-mode"
          mode="pressed"
          label={comparisonText.comparisonMode}
          activeId={mode}
          onSelect={changeMode}
          items={[
            { id: "pair", label: comparisonText.twoLaunches, icon: GitCompareArrows },
            { id: "matrix", label: comparisonText.launchMatrix, icon: Grid2X2 }
          ]}
        />

        {mode === "pair" ? (
          <>
            <div className="launches-reference-comparison-request">
              <label className="launches-reference-comparison-picker">
                <span>{comparisonText.compareCurrentLaunch}</span>
                <select
                  className="th-select"
                  value={baselineId}
                  disabled={candidates.length === 0 || comparisonState === "loading"}
                  onChange={(event) => resetSelection(event.target.value)}
                >
                  <option value="">
                    {candidates.length === 0 && candidateStatus === "loading"
                      ? commonText.loadingLaunches
                      : candidates.length === 0
                        ? hasMoreCandidates
                          ? comparisonText.loadEarlierLaunchesHint
                          : comparisonText.noLaunchesAvailable
                        : comparisonText.selectALaunch}
                  </option>
                  {candidates.map((item) => {
                    const label = formatLaunchOption(item);
                    return (
                      <option key={item.id} title={label} value={item.id}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </label>
              <button
                className="launches-reference-comparison-submit"
                disabled={baselineId === "" || comparisonState === "loading"}
                type="button"
                onClick={() => void requestComparison(0)}
              >
                {comparisonState === "loading" ? (
                  <LoaderCircle className="is-spinning" aria-hidden="true" />
                ) : (
                  <GitCompareArrows aria-hidden="true" />
                )}
                <span>
                  {comparisonState === "loading"
                    ? comparisonText.comparing
                    : launchCommonText.compare}
                </span>
              </button>
            </div>

            {candidateStatus === "error" || hasMoreCandidates ? (
              <div className="launches-reference-comparison-candidates-note" role="status">
                <span>
                  {candidateStatus === "error"
                    ? comparisonText.couldntLoadFullListLaunches
                    : comparisonText.someEarlierLaunchesArentShown}
                </span>
                {candidateStatus === "error" ? (
                  <button type="button" onClick={reload}>
                    {commonText.retryLoading}
                  </button>
                ) : (
                  <button
                    disabled={candidateStatus === "loading-more"}
                    type="button"
                    onClick={() => void loadMore()}
                  >
                    {candidateStatus === "loading-more"
                      ? commonText.loadingProgress
                      : commonText.showEarlier}
                  </button>
                )}
              </div>
            ) : null}

            {comparisonState === "idle" ? (
              <div className="launches-reference-comparison-empty">
                <GitCompareArrows aria-hidden="true" />
                <strong>
                  {candidates.length > 0
                    ? comparisonText.selectLaunchCompare
                    : candidateStatus === "loading"
                      ? comparisonText.loadingProjectLaunches
                      : candidateStatus === "error"
                        ? commonText.cannotLoadLaunches
                        : hasMoreCandidates
                          ? comparisonText.showEarlierLaunches
                          : comparisonText.noOtherLaunchCompare}
                </strong>
                <span>
                  {candidates.length > 0
                    ? comparisonText.selectBaselineLaunchClickCompare
                    : candidateStatus === "ready" && !hasMoreCandidates
                      ? comparisonText.compareLaunchesOnceProjectAnother
                      : comparisonText.ifLaunchYouNeedIsnt}
                </span>
              </div>
            ) : null}
            {comparisonState === "loading" ? (
              <p className="launches-reference-comparison-message">
                {comparisonText.comparingLaunches}
              </p>
            ) : null}
            {comparisonState === "error" ? (
              <p className="launches-reference-comparison-message is-error">
                {comparisonText.couldntLoadComparisonCheckSelected}
              </p>
            ) : null}
            {comparison !== undefined ? (
              <div className="launches-reference-comparison-result">
                <div className="launches-reference-comparison-pair">
                  <span>
                    <small>{comparisonText.baselineLaunch}</small>
                    <strong>{comparison.base.name}</strong>
                  </span>
                  <GitCompareArrows aria-hidden="true" />
                  <span>
                    <small>{commonText.currentLaunch}</small>
                    <strong>{comparison.target.name}</strong>
                  </span>
                </div>
                <div
                  className="launches-reference-comparison-metrics"
                  aria-label={comparisonText.launchChanges}
                >
                  <ComparisonMetric
                    label={comparisonText.regressions}
                    tone="regressed"
                    value={comparison.summary.regressed}
                  />
                  <ComparisonMetric
                    label={comparisonText.fixedResults}
                    tone="fixed"
                    value={comparison.summary.fixed}
                  />
                  <ComparisonMetric
                    label={comparisonText.newTests}
                    tone="new"
                    value={comparison.summary.new}
                  />
                  <ComparisonMetric
                    label={comparisonText.slower}
                    tone="slower"
                    value={comparison.summary.durationRegressions}
                  />
                  <ComparisonMetric
                    label={commonText.passRate}
                    tone={
                      comparison.metricDeltas.passRate !== null &&
                      comparison.metricDeltas.passRate < 0
                        ? "regressed"
                        : comparison.metricDeltas.passRate !== null &&
                            comparison.metricDeltas.passRate > 0
                          ? "fixed"
                          : "neutral"
                    }
                    value={formatPercentDelta(comparison.metricDeltas.passRate)}
                    description={comparisonText.changePassRateFromBaseline}
                  />
                </div>
                <div className="launches-reference-comparison-table-toolbar">
                  <strong>{comparisonText.testsInComparison}</strong>
                  <label>
                    <span>{commonText.change}</span>
                    <select
                      className="th-select"
                      aria-label={comparisonText.filterByChange}
                      disabled={comparisonState === "loading"}
                      value={filter}
                      onChange={(event) =>
                        void requestComparison(0, pageSize, event.target.value as ComparisonFilter)
                      }
                    >
                      <option value="all">{commonText.all}</option>
                      <option value="regressed">{comparisonText.regressions}</option>
                      <option value="fixed">{comparisonText.fixedResults}</option>
                      <option value="new">{comparisonText.newResults}</option>
                      <option value="removed">{comparisonText.removedResults}</option>
                      <option value="status-changed">{comparisonText.statusChanged}</option>
                      <option value="unchanged">{comparisonText.unchanged}</option>
                    </select>
                  </label>
                </div>
                <p className="launches-reference-comparison-scroll-hint">
                  {comparisonText.scrollHorizontallySeeMoreColumns}
                </p>
                <div
                  className="launches-reference-comparison-list"
                  role="table"
                  aria-label={comparisonText.testDifferencesBetweenLaunches}
                >
                  <div className="launches-reference-comparison-table-head" role="row">
                    <span role="columnheader">{commonText.test}</span>
                    <span role="columnheader">{comparisonText.baselineTestRun}</span>
                    <span role="columnheader">{comparisonText.currentTestRun}</span>
                    <span role="columnheader">{commonText.change}</span>
                    <span role="columnheader">{comparisonText.durationDifference}</span>
                  </div>
                  {comparison.rows.map((row) => (
                    <button
                      className={`launches-reference-comparison-row is-${row.change}`}
                      disabled={row.target === undefined && row.base === undefined}
                      key={row.testCaseId}
                      role="row"
                      type="button"
                      onClick={() => {
                        const point = row.target ?? row.base;
                        if (point !== undefined) {
                          onSelectResult(
                            point.resultUuid,
                            row.target === undefined ? comparison.base.id : undefined
                          );
                        }
                      }}
                    >
                      <span className="launches-reference-comparison-test" role="cell">
                        <strong title={row.name}>{row.name}</strong>
                        <small>{row.testCaseId}</small>
                      </span>
                      <ComparisonPoint point={row.base} role="cell" />
                      <ComparisonPoint point={row.target} role="cell" />
                      <span
                        className={`launches-reference-comparison-change typography-role-meta is-${row.change}`}
                        role="cell"
                      >
                        {formatComparisonChange(row.change)}
                      </span>
                      <em
                        className={`launches-reference-comparison-duration typography-role-meta is-${row.durationTrend}`}
                        role="cell"
                      >
                        {row.durationDeltaMs === undefined
                          ? "—"
                          : formatDurationDelta(row.durationDeltaMs)}
                      </em>
                    </button>
                  ))}
                  {comparison.rows.length === 0 ? (
                    <p className="launches-reference-comparison-message">
                      {filter === "all"
                        ? comparisonText.noTestsToCompare
                        : comparisonText.noTestsMatchChange}
                    </p>
                  ) : null}
                </div>
                <ReferenceListPagination
                  count={comparison.page?.total ?? comparison.rows.length}
                  label={comparisonText.launchComparison}
                  offset={comparison.page?.offset ?? page * pageSize}
                  onPageChange={(nextPage) => void requestComparison(nextPage)}
                  onPageSizeChange={(nextSize) => void requestComparison(0, nextSize)}
                  page={page}
                  pageSize={pageSize}
                  returned={comparison.page?.returned ?? comparison.rows.length}
                />
              </div>
            ) : null}
          </>
        ) : (
          <LaunchComparisonMatrix
            key={launch.id}
            candidateStatus={candidateStatus}
            candidates={candidates}
            hasMoreCandidates={hasMoreCandidates}
            initialSession={matrixSession}
            launch={launch}
            loadMore={loadMore}
            onSelectResult={(id, launchId) => onSelectResult(id, launchId)}
            onSessionChange={saveMatrix}
            reloadCandidates={reload}
          />
        )}
      </section>
    </div>
  );
}

function ComparisonMetric({
  description,
  label,
  tone,
  value
}: {
  description?: string;
  label: string;
  tone: string;
  value: number | string;
}) {
  return (
    <article
      aria-label={description ? `${label}: ${value}. ${description}` : undefined}
      className={`launches-reference-comparison-metric is-${tone}`}
      title={description}
    >
      <strong>{value}</strong>
      <span>{label}</span>
    </article>
  );
}

function ComparisonPoint({
  point,
  role
}: {
  point: LaunchComparisonReadModel["rows"][number]["base"];
  role: "cell";
}) {
  if (point === undefined) {
    return (
      <span
        className="launches-reference-comparison-point typography-role-meta is-absent"
        role={role}
      >
        {comparisonText.notInTestRun}
      </span>
    );
  }
  return (
    <span className="launches-reference-comparison-point" role={role}>
      <span
        className={`launches-reference-comparison-status typography-role-meta is-${point.status}`}
      >
        {formatStatus(point.status)}
      </span>
      <small>{formatComparisonDuration(point.durationMs)}</small>
    </span>
  );
}

function formatComparisonChange(change: LaunchComparisonReadModel["rows"][number]["change"]) {
  return {
    new: comparisonText.new,
    removed: comparisonText.removed,
    fixed: comparisonText.fixed,
    regressed: comparisonText.regression,
    "status-changed": comparisonText.statusChanged,
    unchanged: comparisonText.unchanged
  }[change];
}

function formatPercentDelta(value: number | null) {
  if (value === null) return "—";
  const percent = Math.round(value * 1_000) / 10;
  return `${percent > 0 ? "+" : ""}${percent}%`;
}

function formatDurationDelta(value: number) {
  const rounded = Math.round(value);
  return comparisonText.ms(rounded > 0 ? "+" : "", rounded);
}

function formatComparisonDuration(value: number | undefined) {
  if (value === undefined) return comparisonText.timeUnavailable;
  return formatDurationSeconds(value / 1000);
}

function formatLaunchOption(item: LaunchListItem) {
  const timestamp = getLaunchTimestamp(item);
  const createdAt =
    timestamp === Number.NEGATIVE_INFINITY
      ? comparisonText.noDateLowercase
      : comparisonDateFormatter.format(timestamp);
  const compactId = item.id.length > 12 ? item.id.slice(0, 8) : item.id;
  const details = [
    createdAt,
    `ID ${compactId}`,
    comparisonText.tests(getLaunchTotal(item).toLocaleString(locale)),
    item.name
  ];
  if (item.branch?.trim()) details.push(comparisonText.branch(item.branch.trim()));
  return details.join(" · ");
}

function getLaunchTimestamp(item: LaunchListItem) {
  const timestamp = Date.parse(item.createdAt ?? "");
  return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
}
