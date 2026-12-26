import { formatStatus } from "../resultStatus.js";
import { formatDurationSeconds } from "../unitFormatters.js";
import { commonText } from "../i18n/commonText.js";
import { comparisonText } from "../i18n/comparisonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { locale } from "../i18n/language.js";
import {
  useLaunchMatrix,
  type LaunchComparisonMatrixSession,
  type MatrixFocus
} from "./useLaunchMatrix.js";
export type {
  LaunchComparisonMatrixReadModel,
  LaunchComparisonMatrixSession
} from "./useLaunchMatrix.js";
import { GitCompareArrows, LoaderCircle, Search } from "lucide-react";

import type { LaunchListItem } from "../m1Workspace.js";
import { ReferenceListPagination } from "./ReferenceListPagination.js";
import "./LaunchComparisonMatrix.css";

const matrixDateFormatter = new Intl.DateTimeFormat(locale, {
  day: "2-digit",
  month: "2-digit",
  year: "2-digit"
});

export function LaunchComparisonMatrix({
  candidateStatus,
  candidates,
  hasMoreCandidates,
  initialSession,
  launch,
  loadMore,
  onSelectResult,
  onSessionChange,
  reloadCandidates
}: {
  candidateStatus: "loading" | "loading-more" | "ready" | "error";
  candidates: LaunchListItem[];
  hasMoreCandidates: boolean;
  initialSession: LaunchComparisonMatrixSession;
  launch: LaunchListItem;
  loadMore: () => Promise<void>;
  onSelectResult: (id: string, launchId: string) => void;
  onSessionChange: (session: LaunchComparisonMatrixSession) => void;
  reloadCandidates: () => void;
}) {
  const {
    selectedIds,
    search,
    setSearch,
    matrix,
    focus,
    page,
    pageSize,
    state,
    pickerOpen,
    setPickerOpen,
    updateSelection,
    requestMatrix
  } = useLaunchMatrix(initialSession, launch, candidates, onSessionChange);
  const matchingCandidates = candidates.filter((item) => {
    const query = search.trim().toLocaleLowerCase("ru");
    return (
      selectedIds.includes(item.id) ||
      query === "" ||
      `${item.name} ${item.id} ${item.branch ?? ""}`.toLocaleLowerCase("ru").includes(query)
    );
  });
  const visibleCandidates = matchingCandidates
    .sort(
      (left, right) =>
        Number(selectedIds.includes(right.id)) - Number(selectedIds.includes(left.id))
    )
    .slice(0, 12);

  return (
    <div className="launches-reference-matrix">
      <div className="launches-reference-matrix-setup">
        <div className="launches-reference-matrix-setup-top">
          <div className="launches-reference-matrix-setup-copy">
            <strong>{comparisonText.testHistoryAcrossLaunches}</strong>
            <span>
              {matrix === undefined
                ? comparisonText.selectUpFourLaunchesCurrent
                : comparisonText.currentLaunchLastColumn(
                    matrix.launches.length,
                    matrix.launches.length === 5 ? commonText.launchMany : commonText.launchFew
                  )}
            </span>
          </div>
          {matrix !== undefined ? (
            <button
              aria-expanded={pickerOpen}
              className="launches-reference-matrix-toggle-picker"
              onClick={() => setPickerOpen((open) => !open)}
              type="button"
            >
              {pickerOpen ? comparisonText.hideSelection : comparisonText.changeLaunches}
            </button>
          ) : null}
        </div>
        {pickerOpen ? (
          <>
            <label className="launches-reference-matrix-search">
              <Search aria-hidden="true" />
              <input
                aria-label={comparisonText.findLaunchMatrix}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={comparisonText.nameIdOrBranch}
                type="search"
                value={search}
              />
            </label>
            <fieldset className="launches-reference-matrix-candidates">
              <legend>
                {comparisonText.launches}
                {selectedIds.length} {comparisonText.of4Selected}
              </legend>
              {visibleCandidates.map((item) => (
                <label className="launches-reference-matrix-candidate" key={item.id}>
                  <input
                    checked={selectedIds.includes(item.id)}
                    disabled={
                      state === "loading" ||
                      (selectedIds.length === 4 && !selectedIds.includes(item.id))
                    }
                    onChange={() => updateSelection(item.id)}
                    type="checkbox"
                  />
                  <span title={item.name}>{item.name}</span>
                  <small>
                    {formatDate(item.createdAt)} · {item.id.slice(0, 8)}
                  </small>
                </label>
              ))}
              {visibleCandidates.length === 0 ? (
                <span className="launches-reference-matrix-candidate-empty">
                  {launchCommonText.noLaunchesFound}
                </span>
              ) : null}
            </fieldset>
            {matchingCandidates.length > visibleCandidates.length ? (
              <small className="launches-reference-matrix-search-note">
                {comparisonText.showingFirst12LaunchesRefine}
              </small>
            ) : null}
            {hasMoreCandidates ? (
              <button
                className="launches-reference-matrix-load-more"
                disabled={candidateStatus === "loading-more"}
                onClick={() => void loadMore()}
                type="button"
              >
                {candidateStatus === "loading-more"
                  ? commonText.loadingProgress
                  : comparisonText.loadEarlierLaunches}
              </button>
            ) : null}
            {candidateStatus === "error" ? (
              <button
                className="launches-reference-matrix-load-more"
                onClick={reloadCandidates}
                type="button"
              >
                {comparisonText.couldntLoadLaunchesRetry}
              </button>
            ) : null}
            <button
              className="launches-reference-comparison-submit"
              disabled={selectedIds.length === 0 || state === "loading"}
              onClick={() => void requestMatrix(0)}
              type="button"
            >
              {state === "loading" ? (
                <LoaderCircle className="is-spinning" aria-hidden="true" />
              ) : (
                <GitCompareArrows aria-hidden="true" />
              )}
              {state === "loading" ? comparisonText.buildingMatrix : comparisonText.buildMatrix}
            </button>
          </>
        ) : null}
      </div>

      {state === "idle" ? (
        <p className="launches-reference-matrix-message">
          {comparisonText.selectLaunchesSeeEachTests}
        </p>
      ) : null}
      {state === "loading" ? (
        <p className="launches-reference-matrix-message">{comparisonText.matchingTests}</p>
      ) : null}
      {state === "error" ? (
        <p className="launches-reference-matrix-message is-error">
          {comparisonText.couldntBuildMatrixCheckSelected}
        </p>
      ) : null}
      {matrix !== undefined ? (
        <div className="launches-reference-matrix-result">
          <div
            className="launches-reference-matrix-summary"
            aria-label={comparisonText.matrixSummary}
          >
            <span>
              <strong>{matrix.summary.testCases}</strong> {comparisonText.uniqueTestCases}
            </span>
            <span className="is-problem">
              <strong>{matrix.summary.currentProblems}</strong> {comparisonText.withCurrentIssues}
            </span>
            <span>
              <strong>{matrix.summary.changed}</strong> {comparisonText.changedStatus}
            </span>
          </div>
          <p className="launches-reference-matrix-scope">
            {comparisonText.eachTestCaseSelectedLaunch}
          </p>
          <div className="launches-reference-matrix-toolbar">
            <strong>{comparisonText.statusesByLaunch}</strong>
            <label>
              <span>{commonText.show}</span>
              <select
                aria-label={comparisonText.filterTestsMatrix}
                onChange={(event) =>
                  void requestMatrix(0, pageSize, event.target.value as MatrixFocus)
                }
                value={focus}
              >
                <option value="all">{comparisonText.allTests}</option>
                <option value="problems">{comparisonText.currentIssues}</option>
                <option value="changed">{comparisonText.changedResults}</option>
              </select>
            </label>
          </div>
          <p className="launches-reference-matrix-scroll-hint">
            {comparisonText.scrollHorizontallySeeOtherLaunches}
          </p>
          <div className="launches-reference-matrix-scroller">
            <table
              aria-label={comparisonText.testStatusMatrixByLaunch}
              className="launches-reference-matrix-table"
              style={{
                minWidth: `calc(var(--matrix-name-column-width) + ${matrix.launches.length * 220}px)`
              }}
            >
              <colgroup>
                <col style={{ width: "var(--matrix-name-column-width)" }} />
                {matrix.launches.map((item) => (
                  <col key={item.id} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">{commonText.test}</th>
                  {matrix.launches.map((item, index) => (
                    <th
                      className={index === matrix.launches.length - 1 ? "is-current" : undefined}
                      key={item.id}
                      scope="col"
                      title={item.name}
                    >
                      <strong>{item.name}</strong>
                      <small>
                        {index === matrix.launches.length - 1 ? comparisonText.current + " " : ""}
                        {formatDate(item.createdAt)} · {formatPassRate(item.metrics.passRate)}
                      </small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((row) => (
                  <tr
                    className={row.currentProblem ? "is-problem" : undefined}
                    key={row.testCaseId}
                  >
                    <td className="launches-reference-matrix-test" title={row.name}>
                      <strong>{row.name}</strong>
                      <small>
                        {row.testCaseId}
                        {row.changed ? " " + comparisonText.statusChangedSuffix : ""}
                      </small>
                    </td>
                    {matrix.launches.map((item, index) => {
                      const point = row.points[index];
                      return (
                        <td
                          className={
                            index === matrix.launches.length - 1 ? "is-current" : undefined
                          }
                          key={item.id}
                        >
                          {point === null || point === undefined ? (
                            <span className="launches-reference-matrix-absent">—</span>
                          ) : (
                            <button
                              aria-label={`${row.name}, ${item.name}: ${formatStatus(point.status)}`}
                              className="launches-reference-matrix-point"
                              onClick={() => onSelectResult(point.resultUuid, item.id)}
                              title={commonText.openResult}
                              type="button"
                            >
                              <span
                                className={`launches-reference-comparison-status is-${point.status}`}
                              >
                                {formatStatus(point.status)}
                              </span>
                              {point.durationMs !== undefined ? (
                                <small>{formatDurationSeconds(point.durationMs / 1000)}</small>
                              ) : null}
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {matrix.rows.length === 0 ? (
                  <tr>
                    <td
                      className="launches-reference-matrix-empty"
                      colSpan={matrix.launches.length + 1}
                    >
                      {comparisonText.noTestsMatchFilter}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <ReferenceListPagination
            count={matrix.page.total}
            label={comparisonText.launchMatrixLowercase}
            offset={matrix.page.offset}
            onPageChange={(nextPage) => void requestMatrix(nextPage)}
            onPageSizeChange={(nextSize) => void requestMatrix(0, nextSize)}
            page={page}
            pageSize={pageSize}
            returned={matrix.page.returned}
          />
        </div>
      ) : null}
    </div>
  );
}

function formatDate(value: string | undefined) {
  const date = Date.parse(value ?? "");
  return Number.isFinite(date) ? matrixDateFormatter.format(date) : comparisonText.dateUnavailable;
}

function formatPassRate(value: number | null) {
  return value === null
    ? comparisonText.passRate
    : comparisonText.passRateWithValue(Math.round(value * 100));
}
