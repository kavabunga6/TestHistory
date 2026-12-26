import { catalogText } from "../i18n/catalogText.js";
import { commonText } from "../i18n/commonText.js";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ApiState } from "../api.js";
import type { TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import type { CaseView } from "../workspaceRouting.js";
import { CaseActions, useCaseManagement, type OnCaseSaved } from "./CaseManagement.js";
import type { OpenTestResult } from "./CaseRunHistory.js";
import type { OpenCase } from "./CaseSpecification.js";
import { ResultIdCopy } from "./ResultIdCopy.js";
import { filterResults } from "./TestCaseDetailReferenceUtils.js";
import { TestCaseDetails } from "./TestCaseDetails.js";
import {
  referenceListPageSize,
  useReferenceListPagination,
  type ReferenceListPage
} from "./ReferenceListPagination.js";
import { useMobileWidth } from "./useMobileDetailNavigation.js";
import "./TestCaseDetailReferenceScreen.css";
import "./CaseCatalog.css";
import { CaseListPage } from "./CaseListPage.js";
import "./CasePage.css";

export function TestCaseDetailReferenceScreen({
  apiState = { loading: false },
  integrationProviders = [],
  onPageIndexChange,
  onPageSizeChange,
  caseView = "current",
  caseFolders,
  onCaseViewChange,
  onCaseSaved,
  onOpenCase,
  runId,
  fromCoverage,
  projectName,
  onRetry,
  loading = false,
  onOpenResult,
  onOpenList,
  onOpenLaunchResultsByTag,
  onOpenTab,
  onSelect,
  page: serverPage,
  pageIndex: serverPageIndex,
  pageSize: serverPageSize,
  projectId = "ws",
  currentUserName,
  query: controlledQuery,
  onQueryChange,
  results,
  routeTab,
  selectedDetail,
  selectedId
}: {
  apiState?: ApiState | undefined;
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  onPageIndexChange?: ((index: number) => void) | undefined;
  onPageSizeChange?: ((size: number) => void) | undefined;
  caseView?: CaseView | undefined;
  caseFolders?: import("./CaseFolders.js").CaseFolderControl | undefined;
  onCaseViewChange?: ((view: CaseView) => void) | undefined;
  onCaseSaved?: OnCaseSaved | undefined;
  onOpenCase?: OpenCase | undefined;
  runId?: string | undefined;
  fromCoverage?: boolean | undefined;
  projectName?: string | undefined;
  onRetry?: (() => void) | undefined;
  loading?: boolean;
  onOpenResult?: OpenTestResult | undefined;
  onOpenList?: (() => void) | undefined;
  onOpenLaunchResultsByTag?: ((tag: string, resultId: string) => void) | undefined;
  onOpenTab?: ((tab: string) => void) | undefined;
  onSelect?: ((id: string) => void) | undefined;
  page?: ReferenceListPage | undefined;
  pageIndex?: number | undefined;
  pageSize?: number | undefined;
  projectId?: string | undefined;
  currentUserName?: string | undefined;
  query?: string | undefined;
  onQueryChange?: ((query: string) => void) | undefined;
  results: TestResult[];
  routeTab?: string | undefined;
  selectedDetail?: TestResult | undefined;
  selectedId?: string | undefined;
}) {
  const management = useCaseManagement(
    projectId,
    onCaseSaved,
    currentUserName,
    results,
    caseFolders?.path
  );
  const [localQuery, setLocalQuery] = useState("");
  const query = controlledQuery ?? localQuery;
  const setQuery = onQueryChange ?? setLocalQuery;
  const [activeFilterId, setActiveFilterId] = useState<string | undefined>();
  const screenRef = useRef<HTMLElement>(null);
  const shortId = useMobileWidth(640);
  const previousDetail = useRef(selectedId);
  const [position, setPosition] = useState<{ context: string; top: number; id: string }>();
  const context = JSON.stringify([projectId, caseView, caseFolders?.path, query]);
  const searchOnCurrentPage = serverPage !== undefined && onQueryChange === undefined;
  const filteredResults = useMemo(
    () =>
      serverPage !== undefined && !searchOnCurrentPage ? results : filterResults(results, query),
    [query, results, searchOnCurrentPage, serverPage]
  );
  const localPagination = useReferenceListPagination({
    context,
    count: filteredResults.length,
    selectedIndex: filteredResults.findIndex((result) => result.id === selectedId)
  });
  const page = serverPage
    ? (serverPageIndex ?? Math.floor(serverPage.offset / serverPage.limit))
    : localPagination.page;
  const pageSize = serverPage
    ? referenceListPageSize(serverPageSize ?? serverPage.limit)
    : localPagination.pageSize;
  const visibleResults = serverPage
    ? filteredResults
    : filteredResults.slice(page * pageSize, (page + 1) * pageSize);
  const total = serverPage?.total ?? filteredResults.length;
  const actorId =
    typeof window === "undefined"
      ? "admin"
      : (window.localStorage.getItem("testhistory.actorId") ?? "admin");
  const listContext = JSON.stringify([context, page, pageSize]);
  const returnId = position?.context === listContext ? position.id : undefined;
  const openRow = (id: string) => {
    const list = screenRef.current?.querySelector(".tc-detail-reference-list");
    setPosition({ context: listContext, top: list?.scrollTop ?? position?.top ?? 0, id });
    onSelect?.(id);
  };

  useLayoutEffect(() => {
    if (selectedId) {
      previousDetail.current = selectedId;
      return;
    }
    const screen = screenRef.current;
    if (!previousDetail.current || loading || !screen) return;
    const targetId = returnId ?? previousDetail.current;
    previousDetail.current = undefined;
    const list = screen.querySelector<HTMLElement>(".tc-detail-reference-list");
    const row = Array.from(list?.querySelectorAll<HTMLButtonElement>("[data-case-id]") ?? []).find(
      (button) => button.dataset.caseId === targetId
    );
    if (list && returnId && position) list.scrollTop = position.top;
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView?.({ block: "nearest" });
    } else {
      const title = screen.querySelector("h1");
      if (title) {
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      }
    }
  }, [loading, selectedId, returnId, position]);

  if (!selectedId) {
    return (
      <section
        ref={screenRef}
        className="tc-detail-reference-screen case-list-page"
        aria-label={commonText.testCases}
      >
        <CaseListPage
          management={management}
          serverPage={serverPage}
          searchOnCurrentPage={searchOnCurrentPage}
          total={total}
          results={results}
          caseView={caseView}
          caseFolders={caseFolders}
          onRefresh={onRetry}
          onCaseViewChange={onCaseViewChange}
          activeFilterId={activeFilterId}
          setActiveFilterId={setActiveFilterId}
          actorId={actorId}
          currentUserName={currentUserName}
          projectId={projectId}
          query={query}
          setQuery={setQuery}
          filteredResults={filteredResults}
          visibleResults={visibleResults}
          page={page}
          pageSize={pageSize}
          loading={loading}
          onCaseSaved={onCaseSaved}
          onPageIndexChange={onPageIndexChange ?? localPagination.setPage}
          onPageSizeChange={onPageSizeChange ?? localPagination.setPageSize}
          onSelect={openRow}
          returnId={returnId}
        />
        {management.dialog}
      </section>
    );
  }
  const result =
    selectedDetail?.id === selectedId
      ? selectedDetail
      : serverPage
        ? undefined
        : results.find((row) => row.id === selectedId);
  const index = visibleResults.findIndex((item) => item.id === selectedId);
  const previous = visibleResults[index - 1],
    next = index >= 0 ? visibleResults[index + 1] : undefined;
  const backToList = onOpenList ?? (() => onSelect?.(""));
  return (
    <section
      ref={screenRef}
      className="tc-detail-reference-screen case-detail-page"
      aria-label={catalogText.testCase}
    >
      <header className="case-page-bar tc-detail-reference-title-row">
        <div className="case-page-origin">
          {runId ? (
            <a className="case-page-back" href={"#runs/" + encodeURIComponent(runId)}>
              <ArrowLeft size={17} aria-hidden="true" />
              {catalogText.backToTestRun}
            </a>
          ) : fromCoverage ? (
            <a className="case-page-back" href="#dashboard/automation">
              <ArrowLeft size={17} aria-hidden="true" />
              {catalogText.backAutomatedTestCoverage}
            </a>
          ) : (
            <button
              className="case-page-back"
              type="button"
              onClick={backToList}
              aria-label={catalogText.backTestCaseList}
            >
              <ArrowLeft aria-hidden="true" size={17} />
              {commonText.testCases}
            </button>
          )}
          {projectName && <span title={projectName}>{projectName}</span>}
        </div>
        <div className="tc-detail-reference-identifiers">
          {result?.allureId && result.allureId !== result.id ? (
            <span className="tc-detail-reference-id" title={result.allureId}>
              Allure ID: {result.allureId}
            </span>
          ) : null}
          <ResultIdCopy
            compact
            label={shortId ? "ID" : commonText.testCaseId}
            resultId={selectedId}
          />
        </div>
        {result && management.open && <CaseActions result={result} open={management.open} />}
        {result && !runId && !fromCoverage && onSelect && (previous || next) && (
          <nav className="case-pager" aria-label={catalogText.testCasesOnPage}>
            <button
              type="button"
              aria-label={catalogText.previousTestCase}
              title={previous?.name ?? catalogText.startOfPage}
              disabled={!previous}
              onClick={() => previous && openRow(previous.id)}
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <span>
              {index + 1} {commonText.of} {visibleResults.length}
            </span>
            <button
              type="button"
              aria-label={catalogText.nextTestCase}
              title={next?.name ?? catalogText.endOfPage}
              disabled={!next}
              onClick={() => next && openRow(next.id)}
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </nav>
        )}
      </header>
      {management.dialog}
      {!result ? (
        <section
          className="tc-detail-reference-details empty"
          aria-label={catalogText.testCaseDetails}
        >
          <div className="tc-detail-reference-empty" role="status">
            <strong>
              {loading ? catalogText.loadingTestCase : catalogText.testCaseUnavailable}
            </strong>
            {!loading && (
              <>
                <span>{catalogText.checkProjectLinkTestCase}</span>
                {onRetry && (
                  <button className="case-page-back" type="button" onClick={onRetry}>
                    {commonText.retryLoading}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      ) : (
        <TestCaseDetails
          apiState={apiState}
          projectId={projectId}
          integrationProviders={integrationProviders}
          result={result}
          routeTab={routeTab}
          key={result.id}
          onOpenCase={onOpenCase}
          manage={management.open}
          onOpenResult={onOpenResult}
          onOpenTab={onOpenTab}
          onFilterByTag={(tag) => {
            if (onOpenLaunchResultsByTag && result.totalResults !== 0)
              onOpenLaunchResultsByTag(tag, result.id);
            else {
              setActiveFilterId(undefined);
              setQuery("tag = " + JSON.stringify(tag));
              backToList();
            }
          }}
        />
      )}
    </section>
  );
}
