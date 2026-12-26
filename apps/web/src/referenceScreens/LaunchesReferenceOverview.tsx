import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchOverviewText } from "../i18n/launchOverviewText.js";
import { locale } from "../i18n/language.js";
import { formatStatus } from "../resultStatus.js";
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Link2Off } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import type {
  LaunchListItem,
  ResultParameter,
  ResultStatus,
  TestResult,
  WorkspaceListPage
} from "../m1Workspace.js";
import {
  defaultOverviewListPageSize,
  collectLaunchParameters,
  findBranch,
  getLaunchTotal,
  overviewListPageSizeOptions,
  type DefectOverviewItem
} from "./LaunchesReferenceModel.js";
import { useLaunchProblems } from "./LaunchesReferenceOverviewData.js";
import {
  OverviewDiagnostics,
  type OpenLaunchSection
} from "./LaunchesReferenceOverviewDiagnostics.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { resultStatusGroupLabels, resultStatusOrder } from "./resultStatusPresentation.js";
import { useLaunchLinkedIssues } from "./useLaunchLinkedIssues.js";

const overviewStatusOrder: ResultStatus[] = resultStatusOrder.filter(
  (status) => status !== "muted"
);
const overviewStatusColors: Record<ResultStatus, string> = {
  broken: "#f59e0b",
  failed: "#ef4444",
  muted: "#64748b",
  passed: "#10b981",
  skipped: "#94a3b8",
  unknown: "#6366f1"
};

export function OverviewTab({
  launch,
  launches = [],
  onOpenSection,
  pagedResults = false,
  onSelectAll,
  onSelectProblemResults,
  onSelectResult,
  onSelectStatus,
  results
}: {
  launch: LaunchListItem;
  launches?: LaunchListItem[];
  onOpenSection?: OpenLaunchSection;
  pagedResults?: boolean;
  onSelectAll: () => void;
  onSelectProblemResults?: (() => void) | undefined;
  onSelectResult: (id: string) => void;
  onSelectStatus: (status: ResultStatus) => void;
  results: TestResult[];
}) {
  const total = getLaunchTotal(launch);
  const unresolved = results.filter(
    (result) => result.status === "failed" || result.status === "broken"
  );
  const problemTotal = launch.counters.failed + launch.counters.broken;
  const problems = useLaunchProblems(launch, pagedResults && problemTotal > unresolved.length);
  const linkedIssues = useLaunchLinkedIssues(launch);
  const linkedIssuePage =
    linkedIssues.state.status === "ready" ? linkedIssues.state.data : undefined;
  const defectItems: DefectOverviewItem[] =
    linkedIssuePage?.items.map((issue) => ({
      id: issue.id,
      resultId: issue.resultUuid,
      subtitle: "",
      title: issue.resultName
    })) ?? [];
  const partial = !problems.data && problemTotal > unresolved.length;
  const branch = launch.branch ?? findBranch(launch.metadata);
  const context =
    launch.build || launch.createdAt
      ? [
          ...(branch ? [{ name: commonText.branch, value: branch }] : []),
          ...(launch.build ? [{ name: launchCommonText.build, value: launch.build }] : [])
        ]
      : collectLaunchParameters(launch, []);
  const sample = results.find((item) => item.parameters?.some((parameter) => !parameter.excluded));
  const parameters = [
    ...context,
    ...(sample?.parameters ?? []).map((item) => ({
      name: item.name,
      value: item.masked || item.excluded ? "[redacted]" : item.value
    }))
  ];
  const passRate = total > 0 ? Math.round((launch.counters.passed / total) * 100) : 0;
  const chartSegments = overviewStatusOrder.map((status) => {
    const count = launch.counters[status];
    const percent = total > 0 ? (count / total) * 100 : 0;
    return { count, percent, status };
  });

  return (
    <div className="launches-reference-overview">
      <section className="launches-reference-card launches-reference-overview-summary">
        <div className="launches-reference-overview-summary-heading">
          <h2>{commonText.launchResults}</h2>
          <button type="button" onClick={onSelectAll}>
            {commonText.allResults}
            <ArrowUpRight aria-hidden="true" size={16} />
          </button>
        </div>
        <div className="launches-reference-overview-summary-main">
          <button
            aria-label={
              total
                ? launchOverviewText.passedShowPassedResults(
                    launch.counters.passed.toLocaleString(locale),
                    total.toLocaleString(locale),
                    passRate
                  )
                : launchOverviewText.noResults
            }
            disabled={!total}
            className="launches-reference-overview-score"
            type="button"
            onClick={() => onSelectStatus("passed")}
          >
            <strong className="launches-reference-overview-score-value">
              {total ? (
                <>
                  {passRate}
                  <span>%</span>
                </>
              ) : (
                "—"
              )}
            </strong>
            <span className="launches-reference-overview-score-copy">
              <strong>{commonText.success}</strong>
              <span>
                {total
                  ? launchOverviewText.ofTests(
                      launch.counters.passed.toLocaleString(locale),
                      total.toLocaleString(locale)
                    )
                  : launchOverviewText.noResults}
              </span>
            </span>
          </button>

          <div className="launches-reference-overview-breakdown">
            <div
              aria-label={launchOverviewText.resultsByStatus}
              className="launches-reference-overview-distribution"
              role="group"
            >
              {chartSegments.map((segment) =>
                segment.count > 0 ? (
                  <button
                    aria-label={launchOverviewText.showResultsStatus(
                      resultStatusGroupLabels[segment.status],
                      segment.count.toLocaleString(locale),
                      Math.round(segment.percent)
                    )}
                    className={`is-${segment.status}${segment.percent < 8 ? " is-narrow" : ""}`}
                    key={segment.status}
                    style={
                      {
                        "--segment-color": overviewStatusColors[segment.status],
                        flexGrow: segment.count
                      } as CSSProperties
                    }
                    title={`${resultStatusGroupLabels[segment.status]}: ${segment.count.toLocaleString(locale)} (${Math.round(segment.percent)}%)`}
                    type="button"
                    onClick={() => onSelectStatus(segment.status)}
                  >
                    <span aria-hidden="true" />
                  </button>
                ) : null
              )}
            </div>
            <ul
              className="launches-reference-overview-legend"
              aria-label={launchOverviewText.statusFilters}
            >
              {chartSegments.map((segment) => (
                <li key={segment.status}>
                  <button
                    aria-label={
                      segment.count
                        ? launchOverviewText.showResultsStatusWithValue(
                            resultStatusGroupLabels[segment.status],
                            segment.count.toLocaleString(locale)
                          )
                        : resultStatusGroupLabels[segment.status] + ": 0"
                    }
                    disabled={segment.count === 0}
                    className={`launches-reference-overview-legend-item is-${segment.status}${segment.count === 0 ? " is-empty" : ""}`}
                    type="button"
                    onClick={() => onSelectStatus(segment.status)}
                  >
                    <i style={{ backgroundColor: overviewStatusColors[segment.status] }} />
                    <span>{resultStatusGroupLabels[segment.status]}</span>
                    <strong>{segment.count.toLocaleString(locale)}</strong>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
        {onOpenSection && (
          <OverviewDiagnostics launch={launch} launches={launches} onOpen={onOpenSection} />
        )}
      </section>

      <div className="launches-reference-overview-content">
        <section className="launches-reference-card launches-reference-overview-card-unresolved">
          <OverviewCardTitle
            action={
              onSelectProblemResults !== undefined && problemTotal > 0 ? (
                <button type="button" onClick={onSelectProblemResults}>
                  {launchCommonText.allResultsWithIssues}{" "}
                  <ArrowUpRight aria-hidden="true" size={15} />
                </button>
              ) : undefined
            }
            count={problems.data?.page.total ?? problemTotal}
            note={
              partial && !problems.loading
                ? launchOverviewText.loaded(unresolved.length)
                : undefined
            }
            tone={problemTotal ? "attention" : undefined}
          >
            {launchOverviewText.resultsWithIssues}
          </OverviewCardTitle>
          {problems.error && (
            <div className="launches-reference-overview-defects-error" role="alert">
              <span>{launchOverviewText.couldntLoadFullList}</span>
              <button type="button" onClick={problems.retry}>
                {commonText.retry}
              </button>
            </div>
          )}
          {problems.loading ? (
            <div role="status" className="launches-reference-centered">
              {launchOverviewText.loadingResultsWithIssues}
            </div>
          ) : (
            <PagedResultList
              emptyText={
                partial
                  ? launchOverviewText.noneLoadedResultsAreFailed
                  : launchOverviewText.thereAreNoFailedOr
              }
              page={problems.data?.page}
              onPageIndexChange={problems.onPageIndexChange}
              onPageSizeChange={problems.onPageSizeChange}
              results={problems.data?.items ?? unresolved}
              onSelectResult={onSelectResult}
            />
          )}
        </section>

        <div className="launches-reference-overview-side">
          <section className="launches-reference-card launches-reference-overview-card-defects">
            <OverviewCardTitle count={linkedIssuePage?.page.total}>
              {launchOverviewText.linkedDefects}
            </OverviewCardTitle>
            {linkedIssues.state.status === "loading" ? (
              <div className="launches-reference-centered" role="status">
                {launchOverviewText.loadingLinkedDefects}
              </div>
            ) : linkedIssues.state.status === "error" ? (
              <div className="launches-reference-overview-defects-error" role="alert">
                <span>{launchOverviewText.couldntLoadLinkedDefects}</span>
                <button type="button" onClick={linkedIssues.retry}>
                  {commonText.retry}
                </button>
              </div>
            ) : (
              <PagedDefectList
                emptyText={launchOverviewText.noDefectsAreLinkedLaunch}
                items={defectItems}
                page={linkedIssuePage?.page}
                onPageIndexChange={linkedIssues.setPageIndex}
                onPageSizeChange={linkedIssues.setPageSize}
                onSelectResult={onSelectResult}
              />
            )}
          </section>

          {parameters.length > 0 && (
            <section className="launches-reference-card launches-reference-overview-card-variables">
              <OverviewCardTitle count={parameters.length}>
                {launchOverviewText.environmentVariables}
              </OverviewCardTitle>
              {sample && (
                <p className="launches-reference-overview-scope-copy">
                  {launchOverviewText.testParameters}
                  <button type="button" onClick={() => onSelectResult(sample.id)}>
                    {sample.name}
                  </button>
                </p>
              )}
              <PagedVariablesList parameters={parameters} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function OverviewCardTitle({
  action,
  children,
  count,
  note,
  tone
}: {
  action?: ReactNode;
  children: ReactNode;
  count?: number | undefined;
  note?: string | undefined;
  tone?: "attention" | undefined;
}) {
  return (
    <div className={`launches-reference-overview-card-heading${tone ? ` is-${tone}` : ""}`}>
      <h2>{children}</h2>
      {count !== undefined ? <em>{count.toLocaleString(locale)}</em> : null}
      {note ? <small>{note}</small> : null}
      {action ? <div className="launches-reference-overview-card-action">{action}</div> : null}
    </div>
  );
}

type RemotePages = {
  onPageIndexChange?: (index: number) => void;
  onPageSizeChange?: (size: number) => void;
  page?: WorkspaceListPage | undefined;
};

export function PagedResultList({
  emptyText,
  onSelectResult,
  results,
  ...remote
}: RemotePages & {
  emptyText: string;
  onSelectResult: (id: string) => void;
  results: TestResult[];
}) {
  const pager = usePagedItems(results, remote);

  if (results.length === 0) {
    return <div className="launches-reference-centered">{emptyText}</div>;
  }

  return (
    <PagedCardContent pager={pager}>
      <div className="launches-reference-compact-results">
        <div className="launches-reference-compact-results-head" aria-hidden="true">
          <span>{commonText.testName}</span>
          <span>{commonText.time}</span>
          <span>{commonText.status}</span>
          <span />
        </div>
        {pager.visibleItems.map((result) => (
          <button key={result.id} type="button" onClick={() => onSelectResult(result.id)}>
            <span className="launches-reference-compact-result-copy">
              <strong>{result.name}</strong>
              <small title={result.trace?.message || result.suite}>
                {result.trace?.message || result.suite}
              </small>
            </span>
            <span className="launches-reference-compact-result-duration">
              {formatResultDuration(result.duration)}
            </span>
            <StatusBadge status={result.status} />
            <ChevronRight
              aria-hidden="true"
              className="launches-reference-overview-row-chevron"
              size={16}
            />
          </button>
        ))}
      </div>
    </PagedCardContent>
  );
}

export function PagedDefectList({
  emptyText,
  items,
  onSelectResult,
  ...remote
}: RemotePages & {
  emptyText: string;
  items: DefectOverviewItem[];
  onSelectResult: (id: string) => void;
}) {
  const pager = usePagedItems(items, remote);

  if (items.length === 0) {
    return (
      <div className="launches-reference-centered launches-reference-defects-empty" role="status">
        <span className="launches-reference-defects-empty-icon">
          <Link2Off aria-hidden="true" />
        </span>
        <span className="launches-reference-defects-empty-copy">
          <strong>{emptyText}</strong>
        </span>
      </div>
    );
  }

  return (
    <PagedCardContent pager={pager}>
      <div className="launches-reference-defect-overview-list">
        <div className="launches-reference-defect-overview-head" aria-hidden="true">
          <span>{commonText.description}</span>
          <span>ID</span>
        </div>
        {pager.visibleItems.map((item) => (
          <button
            key={`${item.id}-${item.resultId}`}
            type="button"
            onClick={() => onSelectResult(item.resultId)}
          >
            <span>
              <strong>{item.title}</strong>
              {item.subtitle ? <small>{item.subtitle}</small> : null}
            </span>
            <em>{item.id}</em>
          </button>
        ))}
      </div>
    </PagedCardContent>
  );
}

export function PagedVariablesList({ parameters }: { parameters: ResultParameter[] }) {
  const pager = usePagedItems(parameters);

  if (parameters.length === 0) {
    return <div className="launches-reference-centered">{launchOverviewText.noVariables}</div>;
  }

  return (
    <PagedCardContent pager={pager}>
      <div className="launches-reference-variables-head" aria-hidden="true">
        <span>{commonText.name}</span>
        <span>{commonText.value}</span>
      </div>
      <dl className="launches-reference-variables">
        {pager.visibleItems.map((parameter, index) => (
          <div key={parameter.name + index}>
            <dt>{parameter.name}</dt>
            <dd>{parameter.value}</dd>
          </div>
        ))}
      </dl>
    </PagedCardContent>
  );
}

type PagedItems<T> = {
  currentPage: number;
  endIndex: number;
  goToNextPage: () => void;
  goToPreviousPage: () => void;
  pageCount: number;
  pageSize: number;
  setPageSize: (pageSize: number) => void;
  startIndex: number;
  totalItems: number;
  visibleItems: T[];
};

function usePagedItems<T>(
  items: T[],
  { page, onPageIndexChange, onPageSizeChange }: RemotePages = {}
): PagedItems<T> {
  const [currentPage, setCurrentPage] = useState(0);
  const [pageSize, setPageSizeState] = useState(defaultOverviewListPageSize);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const normalizedPage = Math.min(currentPage, pageCount - 1);
  const startIndex = normalizedPage * pageSize;
  const endIndex = Math.min(startIndex + pageSize, items.length);

  useEffect(() => {
    if (currentPage !== normalizedPage) {
      setCurrentPage(normalizedPage);
    }
  }, [currentPage, normalizedPage]);

  if (page) {
    const index = Math.floor(page.offset / page.limit);
    return {
      currentPage: index,
      endIndex: page.offset + page.returned,
      goToNextPage: () => onPageIndexChange?.(index + 1),
      goToPreviousPage: () => onPageIndexChange?.(index - 1),
      pageCount: Math.max(1, Math.ceil(page.total / page.limit)),
      pageSize: page.limit,
      setPageSize: (size) => onPageSizeChange?.(size),
      startIndex: page.offset,
      totalItems: page.total,
      visibleItems: items
    };
  }

  return {
    currentPage: normalizedPage,
    endIndex,
    goToNextPage: () => setCurrentPage((page) => Math.min(page + 1, pageCount - 1)),
    goToPreviousPage: () => setCurrentPage((page) => Math.max(page - 1, 0)),
    pageCount,
    pageSize,
    setPageSize: (nextPageSize) => {
      setPageSizeState(nextPageSize);
      setCurrentPage(0);
    },
    startIndex,
    totalItems: items.length,
    visibleItems: items.slice(startIndex, endIndex)
  };
}

function PagedCardContent<T>({ children, pager }: { children: ReactNode; pager: PagedItems<T> }) {
  return (
    <div className="launches-reference-card-content">
      <div className="launches-reference-card-scroll">{children}</div>
      <div className="launches-reference-card-spacer" aria-hidden="true" />
      {pager.totalItems > pager.pageSize ? <CardPager pager={pager} /> : null}
    </div>
  );
}

function CardPager<T>({ pager }: { pager: PagedItems<T> }) {
  return (
    <nav
      aria-label={launchOverviewText.listPages}
      className="launches-reference-card-pager"
      data-page-size={pager.pageSize}
      data-total={pager.totalItems}
    >
      <span>
        {pager.startIndex + 1}-{pager.endIndex} {commonText.of} {pager.totalItems}
      </span>
      <label>
        <span>{commonText.perPage}</span>
        <select
          aria-label={launchOverviewText.itemsPerPage}
          value={pager.pageSize}
          onChange={(event) => pager.setPageSize(Number(event.target.value))}
        >
          {overviewListPageSizeOptions.map((pageSize) => (
            <option key={pageSize} value={pageSize}>
              {pageSize}
            </option>
          ))}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </label>
      <div>
        <button
          aria-label={launchCommonText.previousPage}
          disabled={pager.currentPage === 0}
          type="button"
          onClick={pager.goToPreviousPage}
        >
          <ChevronLeft aria-hidden="true" size={16} />
        </button>
        <button
          aria-label={launchCommonText.nextPage}
          disabled={pager.currentPage >= pager.pageCount - 1}
          type="button"
          onClick={pager.goToNextPage}
        >
          <ChevronRight aria-hidden="true" size={16} />
        </button>
      </div>
    </nav>
  );
}

function StatusBadge({ status }: { status: ResultStatus }) {
  return (
    <span className={`launches-reference-status-badge ${status}`}>{formatStatus(status)}</span>
  );
}
