import { uiTerms } from "../i18n/interfaceTerms.js";
import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import {
  Bot,
  ChevronRight,
  Flag,
  Link2,
  ListChecks,
  RefreshCw,
  Search,
  Unlink2,
  UserRound
} from "lucide-react";
import { getHashFromRoute } from "../workspaceRouting.js";
import { formatCount } from "./AnalyticsReferenceModel.js";
import { priorityLabels } from "./casePropertyOptions.js";
import { CoverageDelta, CoverageTrend } from "./CoverageTrend.js";
import { formatted } from "./qualityMetrics.js";
import { ReferenceListPagination } from "./ReferenceListPagination.js";
import { useAutomationCoverage } from "./useAutomationCoverage.js";
import { useBoardWidget, type BoardWidgetConfig } from "./WidgetSettings.js";
import "./AutomationCoverage.css";

const filters = [
  { id: "all", label: commonText.all, field: "total" },
  { id: "linked", label: commonText.withAutomation, field: "linked" },
  { id: "unlinked", label: commonText.withoutAutomation, field: "unlinked" }
] as const;

export function AutomationCoverage({ projectId, scope }: { projectId: string; scope: string }) {
  const summary = useBoardWidget({
    id: "coverage-current",
    title: automationText.automatedTestCoverage,
    source: "cases",
    options: [
      {
        key: "metric",
        label: automationText.metricInTheCenter,
        initial: "rate",
        choices: [
          ["rate", automationText.percentageTestCasesAutomation],
          ["linked", automationText.countWithAutomation],
          ["unlinked", automationText.countWithoutAutomation]
        ]
      }
    ]
  });
  const trend = useBoardWidget({
    id: "coverage-trend",
    title: automationText.coverageOverTime,
    source: "cases",
    options: [
      {
        key: "curve",
        label: automationText.chartType,
        initial: "step",
        choices: [
          ["step", automationText.step],
          ["line", automationText.line]
        ]
      }
    ]
  });
  const list = useBoardWidget({
    id: "coverage-cases",
    title: commonText.manualTestCases,
    source: "cases",
    options: [
      {
        key: "sort",
        label: commonText.sortBy,
        initial: "name",
        choices: [
          ["name", commonText.byName],
          ["id", commonText.caseId],
          ["priority", automationText.priority],
          ["section", automationText.section],
          ["assignee", automationText.byAssignee],
          ["automationCount", automationText.numberOfAutomatedTests]
        ]
      },
      {
        key: "order",
        label: automationText.sortOrder,
        initial: "asc",
        choices: [
          ["asc", automationText.ascending],
          ["desc", automationText.descending]
        ]
      }
    ],
    columns: [
      { key: "id", label: commonText.caseId },
      { key: "section", label: commonText.section },
      { key: "priority", label: commonText.priority },
      { key: "assignee", label: automationText.assignee }
    ]
  });
  const {
    options,
    update,
    refresh,
    data: reports,
    loading,
    error
  } = useAutomationCoverage(projectId, scope, summary, trend, list);
  if (!reports)
    return (
      <div
        role={error ? "alert" : "status"}
        className={"dashboard-reference-data-state" + (error ? " is-error" : "")}
      >
        {error === "denied"
          ? automationText.youDoNotHaveAccess
          : error
            ? automationText.cannotLoadAutomationData
            : automationText.loadingAutomatedTestCoverage}
        {error === "failed" && (
          <div className="board-recover">
            {[summary, trend, list].map((c, index) => (
              <span key={index}>
                {c.title}
                {c.settings}
              </span>
            ))}
          </div>
        )}
        {error === "failed" && (
          <button className="dashboard-reference-secondary-button" type="button" onClick={refresh}>
            {commonText.retry}
          </button>
        )}
      </div>
    );
  const { summary: data } = reports;
  const { page, items } = reports.list;
  const metric = summary.value("metric");
  const rate = data.total ? (100 * data.linked) / data.total : null;
  const hasFilters = options.filter !== "all" || !!options.q.trim();
  return (
    <>
      <div className="coverage-top" aria-busy={loading}>
        <section className="board-panel quality-distribution coverage-current">
          <div className="board-section-head">
            <h2>
              <Bot aria-hidden size={19} />
              <span>{summary.title}</span>
              {summary.settings}
            </h2>
            <button
              type="button"
              className="board-refresh"
              aria-label={automationText.refreshCoverage}
              title={automationText.refreshCoverage}
              disabled={loading}
              onClick={refresh}
            >
              <RefreshCw aria-hidden size={16} />
            </button>
          </div>
          <div className="quality-share">
            <div
              className="quality-ring"
              style={{
                background: "conic-gradient(var(--board-passed) " + (rate ?? 0) + "%, #e3eaf5 0)"
              }}
            >
              <div>
                <strong className="quality-number">
                  {metric === "rate"
                    ? formatted(rate, "rate")
                    : formatCount(metric === "linked" ? data.linked : data.unlinked)}
                </strong>
                <span>
                  {metric === "unlinked"
                    ? automationText.withoutAutomation
                    : commonText.withAutomationLowercase}
                </span>
              </div>
            </div>
            <div className="coverage-counts">
              {filters.map(({ id, label, field }) => (
                <button
                  key={id}
                  type="button"
                  data-filter={id}
                  aria-pressed={options.filter === id && list.thql === summary.thql}
                  disabled={list.thql !== summary.thql}
                  title={
                    list.thql !== summary.thql
                      ? automationText.listSummaryUseDifferentQueries
                      : undefined
                  }
                  onClick={() => update({ filter: id })}
                >
                  <span>{id === "all" ? automationText.totalTestCases : label}</span>
                  <strong>{formatCount(data[field])}</strong>
                </button>
              ))}
            </div>
          </div>
          <footer className="quality-focus">
            <span title={summary.thql}>
              {summary.thql ? automationText.filteredByThql : automationText.activeDraftTestCases}
            </span>
            <CoverageDelta series={data.series} />
          </footer>
        </section>
        <CoverageTrend
          config={trend}
          data={reports.trend}
          key={reports.trend.days + trend.thql}
          onDays={(days) => update({ days })}
        />
      </div>
      {reports.trend.historyPartial && (
        <p className="coverage-info">{automationText.someTestCasesHaveIncomplete}</p>
      )}
      <section className="board-panel coverage-cases">
        <div className="board-section-head">
          <h2>
            <ListChecks aria-hidden size={18} />
            <span>{list.title}</span>
            {list.settings}
          </h2>
          <div
            role="group"
            aria-label={automationText.automatedTestLinks}
            className="boards-switch"
          >
            {filters.map(({ id, label }) => (
              <button
                type="button"
                key={id}
                aria-pressed={options.filter === id}
                onClick={() => update({ filter: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="coverage-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              maxLength={2048}
              value={options.q}
              onChange={(event) => update({ q: event.target.value })}
              aria-label={automationText.searchByTestCaseName}
              placeholder={automationText.nameTestCaseIdOr}
            />
          </label>
        </div>
        {list.thql && (
          <p className="coverage-query">
            <b>{uiTerms.queryLanguage}</b> <code>{list.thql}</code> {automationText.found}{" "}
            {loading ? "…" : formatCount(page.total)}
          </p>
        )}
        <div className="coverage-rows" aria-busy={loading}>
          {loading ? (
            <p role="status">{automationText.refreshingList}</p>
          ) : items.length ? (
            items.map((item) => <CoverageRow config={list} item={item} key={item.id} />)
          ) : (
            <p role="status">
              {list.thql
                ? automationText.noTestCasesMatchSelected
                : !reports.list.total
                  ? automationText.projectNoActiveOrDraft
                  : options.q.trim()
                    ? automationText.noResultsMatchSearch
                    : options.filter === "unlinked"
                      ? automationText.allManualTestCasesHave
                      : automationText.noAutomatedTestsAreLinked}
              {hasFilters && (
                <button
                  type="button"
                  className="quality-more"
                  onClick={() => update({ filter: "all", q: "" })}
                >
                  {commonText.resetFilters}
                </button>
              )}
            </p>
          )}
          {!loading && page.total > 25 && (
            <ReferenceListPagination
              label={commonText.manualTestCases}
              count={page.total}
              offset={page.offset}
              returned={page.returned}
              page={Math.floor(page.offset / options.limit)}
              pageSize={options.limit}
              onPageChange={(index) => update({ offset: index * options.limit })}
              onPageSizeChange={(limit) => update({ limit })}
            />
          )}
        </div>
      </section>
    </>
  );
}

function CoverageRow({
  item,
  config
}: {
  config: BoardWidgetConfig;
  item: AutomationCoverageReadModel["items"][number];
}) {
  const count = item.automationIds.length;
  const Icon = count ? Link2 : Unlink2;
  const priority = item.priority && priorityLabels[item.priority as keyof typeof priorityLabels];
  const href = getHashFromRoute({
    mode: "case",
    testCaseId: item.id,
    testCaseTab: "overview",
    caseFromCoverage: true
  });
  return (
    <a
      className={"coverage-row" + (config.shown("assignee") ? "" : " without-owner")}
      href={href}
      data-linked={!!count}
    >
      <span className="coverage-row-main">
        <strong>{item.name}</strong>
        <span className="coverage-meta">
          {config.shown("id") && (
            <span className="coverage-id" title={item.id}>
              {item.id}
            </span>
          )}
          {config.shown("section") && item.section && <span>{item.section}</span>}
          {config.shown("priority") && priority && (
            <span data-priority={item.priority}>
              <Flag size={12} aria-hidden />
              {priority}
            </span>
          )}
        </span>
      </span>
      {config.shown("assignee") && (
        <span className="coverage-owner">
          {item.assignee && (
            <>
              <UserRound size={14} aria-hidden />
              {item.assignee}
            </>
          )}
        </span>
      )}
      <span className="coverage-state" title={count ? item.automationIds.join(", ") : undefined}>
        <Icon aria-hidden size={15} />
        {count ? count + (" " + automationText.linked) : commonText.withoutAutomation}
      </span>
      <ChevronRight className="coverage-open" aria-hidden size={17} />
    </a>
  );
}
