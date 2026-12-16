import {
  ArrowLeft,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileText,
  Paperclip
} from "lucide-react";
import { StatusIcon } from "./LaunchesStatusIcon.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  AttachmentDownloadButton,
  AttachmentPreview,
  AttachmentViewerButton
} from "../AttachmentViewer.js";
import type { ResultAttachment, ResultTrace, ScenarioStep, TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { collapseHistoryToFinalRunResults, getCurrentRunRetryCount } from "../resultHistory.js";
import { collectTerminalFailurePaths, shouldExpandScenarioStep } from "../scenarioStepTree.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import {
  collectAttachments,
  filterResults,
  formatHistoryRailLabel,
  formatStatus,
  getTestCaseState,
  isResultQuarantined,
  uniqueStrings
} from "./TestCaseDetailReferenceUtils.js";
import { ResultIdCopy } from "./ResultIdCopy.js";
import { TestCaseMetadataSections } from "./TestCaseMetadataSections.js";
import { TestCaseDefectsTab, TestCaseQuarantineTab } from "./TestCaseDetailRelationsTabs.js";
import {
  referenceListPageSize,
  useReferenceListPagination,
  type ReferenceListPage
} from "./ReferenceListPagination.js";
import { useMobileWidth } from "./useMobileDetailNavigation.js";

import type { CaseView } from "../workspaceRouting.js";
import { CaseActions, useCaseManagement, type OnCaseSaved } from "./CaseManagement.js";
import {
  HistoryTab,
  RunSummary,
  RetriesTab,
  isHistoryPointNavigable,
  openHistoryPoint,
  type OpenTestResult
} from "./CaseRunHistory.js";
import { CaseFileList } from "./CaseFiles.js";
import { CaseRevisions } from "./CaseRevisions.js";
import {
  CaseSpecification,
  CaseLinks,
  CaseFacts,
  ParametersSection,
  type OpenCase
} from "./CaseSpecification.js";
import "./TestCaseDetailReferenceScreen.css";
import "./CaseCatalog.css";
import { CaseListPage } from "./CaseListPage.js";
import "./CasePage.css";

type DetailTab =
  "overview" | "history" | "retries" | "attachments" | "quarantine" | "defects" | "changelog";

const detailTabs: Array<{ key: DetailTab; label: string; count?: (result: TestResult) => number }> =
  [
    { key: "overview", label: "Обзор" },
    {
      key: "history",
      label: "История результатов",
      count: (result) =>
        collapseHistoryToFinalRunResults(result.historyPoints ?? []).length || result.history.length
    },
    { key: "retries", label: "Перезапуски", count: getCurrentRunRetryCount },
    { key: "changelog", label: "Изменения" },
    {
      key: "attachments",
      label: "Вложения",
      count: (result) => collectAttachments(result).length + (result.caseFiles?.length ?? 0)
    },
    {
      key: "defects",
      label: "Дефекты",
      count: (result) =>
        uniqueStrings([result.defect ?? "", ...result.issues]).length +
        (result.defectHistory?.length ?? 0)
    },
    {
      key: "quarantine",
      label: "Карантин",
      count: (result) => (isResultQuarantined(result) ? 1 : 0)
    }
  ];
function parseDetailTab(value: string | undefined): DetailTab {
  return detailTabs.some((tab) => tab.key === value) ? (value as DetailTab) : "overview";
}

export function TestCaseDetailReferenceScreen({
  integrationProviders = [],
  onPageIndexChange,
  onPageSizeChange,
  caseView = "current",
  caseFolders,
  onCaseViewChange,
  onCaseSaved,
  onOpenCase,
  runId,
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
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  onPageIndexChange?: ((index: number) => void) | undefined;
  onPageSizeChange?: ((size: number) => void) | undefined;
  caseView?: CaseView | undefined;
  caseFolders?: import("./CaseFolders.js").CaseFolderControl | undefined;
  onCaseViewChange?: ((view: CaseView) => void) | undefined;
  onCaseSaved?: OnCaseSaved | undefined;
  onOpenCase?: OpenCase | undefined;
  runId?: string | undefined;
  projectName?: string | undefined;
  onRetry?: (() => void) | undefined;
  loading?: boolean;
  onOpenResult?: OpenTestResult | undefined;
  onOpenList?: (() => void) | undefined;
  onOpenLaunchResultsByTag?: ((tag: string, resultId: string) => void) | undefined;
  onOpenTab?: ((tab: string) => void) | undefined;
  onSelect?: ((id: string) => void) | undefined;
  onUnlinkResultDefect?: ((resultId: string, defectId: string) => void) | undefined;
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
        aria-label="Тест-кейсы"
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
      aria-label="Тест-кейс"
    >
      <header className="case-page-bar tc-detail-reference-title-row">
        <div className="case-page-origin">
          {runId ? (
            <a className="case-page-back" href={"#runs/" + encodeURIComponent(runId)}>
              <ArrowLeft size={17} aria-hidden="true" />К прогону
            </a>
          ) : (
            <button
              className="case-page-back"
              type="button"
              onClick={backToList}
              aria-label="К списку тест-кейсов"
            >
              <ArrowLeft aria-hidden="true" size={17} />
              Тест-кейсы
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
          <ResultIdCopy compact label={shortId ? "ID" : "ID тест-кейса"} resultId={selectedId} />
        </div>
        {result && management.open && <CaseActions result={result} open={management.open} />}
        {result && !runId && onSelect && (previous || next) && (
          <nav className="case-pager" aria-label="Кейсы на текущей странице">
            <button
              type="button"
              aria-label="Предыдущий тест-кейс"
              title={previous?.name ?? "Начало страницы"}
              disabled={!previous}
              onClick={() => previous && openRow(previous.id)}
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <span>
              {index + 1} из {visibleResults.length}
            </span>
            <button
              type="button"
              aria-label="Следующий тест-кейс"
              title={next?.name ?? "Конец страницы"}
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
        <section className="tc-detail-reference-details empty" aria-label="Детали тест-кейса">
          <div className="tc-detail-reference-empty" role="status">
            <strong>{loading ? "Загружаем тест-кейс…" : "Тест-кейс недоступен"}</strong>
            {!loading && (
              <>
                <span>Проверьте проект и ссылку на кейс.</span>
                {onRetry && (
                  <button className="case-page-back" type="button" onClick={onRetry}>
                    Повторить загрузку
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      ) : (
        <TestCaseDetails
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

function TestCaseDetails({
  projectId,
  integrationProviders,
  manage,
  onOpenCase,
  onFilterByTag,
  onOpenResult,
  onOpenTab,
  routeTab,
  result
}: {
  integrationProviders: IntegrationLinkProvider[];
  projectId: string;
  manage: ReturnType<typeof useCaseManagement>["open"];
  onOpenCase: OpenCase | undefined;
  onFilterByTag: (tag: string) => void;
  onOpenResult: OpenTestResult | undefined;
  onOpenTab?: ((tab: string) => void) | undefined;
  routeTab?: string | undefined;
  result: TestResult;
}) {
  const [activeTab, setActiveTab] = useState<DetailTab>(parseDetailTab(routeTab));
  const [failureJump, setFailureJump] = useState(0);
  const tabsRef = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [result.id]);
  const isQuarantined = isResultQuarantined(result);
  const failedStep = findFirstFailedStep(result.steps);
  const failureTrace = failedStep?.step.trace ?? result.trace;
  const failureReason =
    firstTraceLine(failureTrace?.message) ??
    failureTrace?.stack.map(firstTraceLine).find((line) => line !== undefined) ??
    (failedStep
      ? `Шаг ${failedStep.path}: ${failedStep.step.name}`
      : "Причина не передана вместе с результатом");
  const latestAvailablePoint = collapseHistoryToFinalRunResults(result.historyPoints ?? [])
    .filter((point) => point.launchId.trim() !== "" && point.resultUuid.trim() !== "")
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt))[0];
  const caseState = getTestCaseState(result);
  const hasCaseFiles = Boolean(result.caseFiles?.length);

  useEffect(() => {
    const requested = parseDetailTab(routeTab);
    const unavailable = result.totalResults === 0 && requiresRun(requested, hasCaseFiles);
    setActiveTab(unavailable ? "overview" : requested);
  }, [result.id, result.totalResults, routeTab, hasCaseFiles]);
  useEffect(() => {
    if (activeTab === "quarantine" && !isQuarantined) {
      setActiveTab("overview");
      onOpenTab?.("overview");
    }
  }, [activeTab, isQuarantined, onOpenTab]);
  useLayoutEffect(() => {
    const tabs = tabsRef.current;
    const active = tabs?.querySelector<HTMLElement>('button[aria-current="page"]');
    if (!tabs || !active) return;

    const center = () => {
      const tabLeft = active.getBoundingClientRect().left - tabs.getBoundingClientRect().left;
      tabs.scrollLeft += tabLeft - (tabs.clientWidth - active.clientWidth) / 2;
    };
    center();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(center);
    observer.observe(tabs);
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeTab, result.id]);

  return (
    <section className="tc-detail-reference-details" aria-label="Детали выбранного тест-кейса">
      <header className="tc-detail-reference-detail-header">
        <div className="tc-detail-reference-primary">
          {result.suite ? <p title={result.suite}>{result.suite}</p> : null}
          <div className="tc-detail-reference-heading-line">
            <h2 ref={heading} tabIndex={-1} className="typography-role-title">
              {result.name}
            </h2>
            <div className="tc-detail-reference-badges">
              <span className={caseState.className} title={`Состояние кейса: ${caseState.label}`}>
                {caseState.label}
              </span>
              {result.totalResults === 0 ? (
                <span>Без запусков АТ</span>
              ) : (
                <span
                  className={`result-status-${result.status}`}
                  title={`Последний результат: ${formatStatus(result.status)}`}
                >
                  <StatusIcon status={result.status} size={14} />
                  {formatStatus(result.status)}
                </span>
              )}
              {isQuarantined ? <span className="muted">Карантин</span> : null}
            </div>
          </div>
        </div>
        {result.status === "failed" || result.status === "broken" ? (
          <div className={`tc-detail-reference-failure-summary ${result.status}`}>
            <CircleAlert aria-hidden="true" size={19} />
            <div>
              <strong>{result.status === "broken" ? "Причина сбоя" : "Причина падения"}</strong>
              <p>{failureReason}</p>
            </div>
            {failedStep ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("overview");
                  onOpenTab?.("overview");
                  setFailureJump((value) => value + 1);
                }}
              >
                К шагу {failedStep.path}
                <ChevronRight aria-hidden="true" size={15} />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="tc-detail-reference-secondary">
          <CaseFacts result={result} />
          <div className="case-result-controls">
            {latestAvailablePoint !== undefined && onOpenResult !== undefined ? (
              <button
                className="tc-detail-reference-open-latest"
                type="button"
                aria-label={`Открыть результат из истории «${latestAvailablePoint.launchName}»`}
                title={`Открыть результат из загруженной истории: ${latestAvailablePoint.launchName}`}
                onClick={() =>
                  openHistoryPoint(
                    latestAvailablePoint,
                    onOpenResult,
                    result.automationId ?? result.id
                  )
                }
              >
                Открыть результат
                <ChevronRight aria-hidden="true" size={15} />
              </button>
            ) : null}
            <details className="tc-detail-reference-quick-fields">
              <summary>
                Поля и связи <ChevronDown aria-hidden="true" size={15} />
              </summary>
              <div className="tc-detail-reference-quick-fields-grid">
                {result.allureId && result.allureId !== result.id ? (
                  <span className="tc-detail-reference-mobile-allure-id">
                    Allure ID: {result.allureId}
                  </span>
                ) : null}
                <TestCaseMetadataSections
                  compact
                  integrationProviders={integrationProviders}
                  onFilterByTag={onFilterByTag}
                  result={result}
                />
              </div>
            </details>
          </div>
        </div>
      </header>

      <nav ref={tabsRef} className="tc-detail-reference-tabs" aria-label="Вкладки тест-кейса">
        {detailTabs
          .filter((tab) => result.totalResults !== 0 || !requiresRun(tab.key, hasCaseFiles))
          .map((tab) => {
            const count = tab.count?.(result);
            const disabled = tab.key === "quarantine" && !isQuarantined;

            return (
              <button
                className={activeTab === tab.key && !disabled ? "active" : ""}
                disabled={disabled}
                title={disabled ? "Тест не находится в карантине" : undefined}
                key={tab.key}
                type="button"
                aria-current={activeTab === tab.key && !disabled ? "page" : undefined}
                onClick={() => {
                  if (!disabled) {
                    setActiveTab(tab.key);
                    onOpenTab?.(tab.key);
                  }
                }}
              >
                {tab.label}
                {count !== undefined && count > 0 ? (
                  <span className="typography-role-meta">{count.toLocaleString("ru-RU")}</span>
                ) : null}
              </button>
            );
          })}
      </nav>

      {activeTab === "overview" ? (
        <OverviewTab
          projectId={projectId}
          integrationProviders={integrationProviders}
          result={result}
          onFilterByTag={onFilterByTag}
          onOpenResult={onOpenResult}
          onOpenCase={onOpenCase}
          onEdit={
            manage && result.canEdit !== false && !result.deletedAt
              ? () => manage({ mode: "edit", result })
              : undefined
          }
          onHistory={() => {
            setActiveTab("history");
            onOpenTab?.("history");
          }}
          failureJump={failureJump}
          failurePath={failedStep?.path}
        />
      ) : null}
      {activeTab === "history" ? <HistoryTab result={result} onOpenResult={onOpenResult} /> : null}
      {activeTab === "changelog" ? (
        <CaseRevisions
          key={JSON.stringify([projectId, result.id, result.caseUpdatedAt])}
          projectId={projectId}
          caseId={result.id}
        />
      ) : null}
      {activeTab === "retries" ? <RetriesTab result={result} onOpenResult={onOpenResult} /> : null}
      {activeTab === "attachments" ? (
        <AttachmentsTab result={result} projectId={projectId} />
      ) : null}
      {activeTab === "quarantine" ? <TestCaseQuarantineTab result={result} /> : null}
      {activeTab === "defects" ? (
        <TestCaseDefectsTab integrationProviders={integrationProviders} result={result} />
      ) : null}
    </section>
  );
}

function requiresRun(tab: DetailTab, hasCaseFiles: boolean) {
  return tab === "retries" || tab === "quarantine" || (tab === "attachments" && !hasCaseFiles);
}

function OverviewTab({
  projectId,
  onEdit,
  onHistory,
  onOpenCase,
  failureJump,
  failurePath,
  integrationProviders,
  onFilterByTag,
  onOpenResult,
  result
}: {
  projectId: string;
  onEdit: (() => void) | undefined;
  onHistory: () => void;
  onOpenCase: OpenCase | undefined;
  failureJump: number;
  failurePath: string | undefined;
  integrationProviders: IntegrationLinkProvider[];
  onFilterByTag: (tag: string) => void;
  onOpenResult: OpenTestResult | undefined;
  result: TestResult;
}) {
  const [railCollapsed, setRailCollapsed] = useState(false);
  const stackedRail = useMobileWidth(790);
  const scenarioRef = useRef<HTMLDivElement>(null);
  const hasHistory = collapseHistoryToFinalRunResults(result.historyPoints ?? []).length > 0;
  const terminalFailurePaths = collectTerminalFailurePaths(result.steps);
  const fallbackPath =
    (result.status === "failed" || result.status === "broken") && terminalFailurePaths.length === 1
      ? terminalFailurePaths[0]
      : undefined;

  useLayoutEffect(() => {
    if (failureJump === 0 || failurePath === undefined) return;
    const step = scenarioRef.current?.querySelector<HTMLElement>(
      `[data-failure-step-path="${failurePath}"]`
    );
    if (!step) return;
    step.focus({ preventScroll: true });
    step.querySelector(".tc-detail-reference-step-line")?.scrollIntoView?.({ block: "center" });
  }, [failureJump, failurePath]);

  return (
    <div className={`tc-detail-reference-overview ${railCollapsed ? "is-wide" : ""}`}>
      <div className="tc-detail-reference-overview-main">
        <CaseLinks result={result} onOpenCase={onOpenCase} onEdit={onEdit} />
        <section>
          <h3>Описание</h3>
          <p className={!result.description ? "muted" : undefined}>
            {result.description?.trim() || "Нет описания"}
          </p>
        </section>

        <CaseSpecification result={result} projectId={projectId} />
        <CaseFileList
          projectId={projectId}
          testCaseId={result.id}
          caseFiles={result.caseFiles?.filter((file) => file.stepIndex === undefined)}
        />
        <ParametersSection result={result} />

        {result.totalResults !== 0 && (
          <section>
            <div className="tc-detail-reference-scenario-heading">
              <h3>Сценарий из тестового результата</h3>
              <button
                type="button"
                aria-controls="tc-detail-reference-side-rail"
                aria-expanded={!railCollapsed}
                onClick={() => setRailCollapsed((value) => !value)}
              >
                {railCollapsed
                  ? "Показать свойства"
                  : stackedRail
                    ? "Скрыть свойства"
                    : "Развернуть сценарий"}
              </button>
            </div>
            {result.steps.length === 0 ? (
              <p className="muted">Шаги не переданы в результате.</p>
            ) : (
              <div
                className="tc-detail-reference-steps"
                key={`${result.id}-${failureJump}`}
                ref={scenarioRef}
                role="tree"
              >
                {result.steps.map((step, index) => (
                  <StepTreeItem
                    fallbackPath={fallbackPath}
                    fallbackTrace={result.trace}
                    index={index}
                    key={`${result.id}-${step.name}-${index}`}
                    path={`${index + 1}`}
                    step={step}
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <aside
        className="tc-detail-reference-side-rail"
        id="tc-detail-reference-side-rail"
        aria-label="Свойства тест-кейса"
        hidden={railCollapsed}
      >
        <section
          className={`tc-detail-reference-rail-card tc-detail-reference-history-card ${hasHistory ? "" : "is-empty"}`}
        >
          <h3>Запуски АТ</h3>
          <HistoryRail result={result} onOpenResult={onOpenResult} />
          {hasHistory && (
            <button className="case-show-history" type="button" onClick={onHistory}>
              Все результаты <ChevronRight size={14} aria-hidden="true" />
            </button>
          )}
        </section>

        <TestCaseMetadataSections
          integrationProviders={integrationProviders}
          onFilterByTag={onFilterByTag}
          result={result}
        />
      </aside>
    </div>
  );
}

function HistoryRail({
  onOpenResult,
  result
}: {
  onOpenResult: OpenTestResult | undefined;
  result: TestResult;
}) {
  const points = collapseHistoryToFinalRunResults(result.historyPoints ?? []);
  if (!points.length) return null;
  return (
    <>
      <RunSummary points={points} />
      <div className="tc-detail-reference-history">
        {points.slice(0, 7).map((point, index) => {
          const navigable = isHistoryPointNavigable(point, onOpenResult);
          const target =
            result.automations && result.automations.length > 1
              ? result.automations.find((item) => item.id === point.testCaseId)?.name
              : undefined;
          const label = [point.launchName, target, point.variant].filter(Boolean).join(" · ");

          return (
            <button
              className={`tc-detail-reference-history-item ${point.status}`}
              disabled={!navigable}
              key={`${point.resultUuid}-${index}`}
              type="button"
              aria-label={`Открыть результат ${label}: ${formatStatus(point.status)}`}
              title={
                navigable
                  ? `Открыть результат ${label}`
                  : "Для этой записи нет ссылки на конкретный результат запуска"
              }
              onClick={() =>
                openHistoryPoint(point, onOpenResult, result.automationId ?? result.id)
              }
            >
              <span className={`tc-detail-reference-status-mark ${point.status}`}>
                <StatusIcon status={point.status} />
              </span>
              <span className="case-run-name">
                <strong>{label}</strong>
                <small>
                  <time>{formatHistoryRailLabel(point)}</time>
                  {point.duration && " · " + formatResultDuration(point.duration)}
                </small>
              </span>
              <ChevronRight className="case-run-chevron" aria-hidden="true" size={14} />
            </button>
          );
        })}
      </div>
    </>
  );
}

function AttachmentsTab({ result, projectId }: { result: TestResult; projectId: string }) {
  const attachments = collectAttachments(result);

  return (
    <div className="tc-detail-reference-tab-panel">
      <CaseFileList projectId={projectId} testCaseId={result.id} caseFiles={result.caseFiles} />
      {result.totalResults !== 0 && (
        <section>
          <h3>Вложения последнего запуска АТ</h3>
          {attachments.length === 0 ? (
            <p className="muted">Вложения не переданы в результате.</p>
          ) : (
            <div className="tc-detail-reference-attachments">
              {attachments.map(({ attachment, ownerPath }) => (
                <AttachmentRow
                  attachment={attachment}
                  key={`${ownerPath}-${attachment.source}-${attachment.name}`}
                  ownerPath={ownerPath}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function StepTreeItem({
  depth = 0,
  fallbackPath,
  fallbackTrace,
  index,
  path,
  step
}: {
  depth?: number;
  fallbackPath: string | undefined;
  fallbackTrace: ResultTrace | undefined;
  index: number;
  path: string;
  step: ScenarioStep;
}) {
  const childSteps = step.steps ?? [];
  const attachments = step.attachments ?? [];
  const hasChildren = childSteps.length > 0 || attachments.length > 0;
  const [expanded, setExpanded] = useState(() => shouldExpandScenarioStep(step));
  const trace = step.trace ?? (path === fallbackPath ? fallbackTrace : undefined);
  const hasFailure =
    (step.status === "failed" || step.status === "broken") &&
    (trace?.message.trim() || trace?.stack.some((line) => line.trim()));
  const failure =
    hasFailure && trace ? <StepFailure path={path} status={step.status} trace={trace} /> : null;

  return (
    <div
      className="tc-detail-reference-step-node"
      role="treeitem"
      aria-expanded={hasChildren ? expanded : undefined}
      data-failure-step-path={path}
      tabIndex={-1}
    >
      <div className={`tc-detail-reference-step-line ${step.status}`}>
        {hasChildren ? (
          <button
            className="tc-detail-reference-step-expander"
            type="button"
            aria-label={expanded ? "Свернуть шаг" : "Раскрыть шаг"}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          <span className="tc-detail-reference-step-expander" aria-hidden="true" />
        )}
        <span className="tc-detail-reference-step-index" aria-label={`Шаг ${path}`}>
          <span className="tc-detail-reference-step-index-full">
            {depth <= 1 ? path : index + 1}
          </span>
          <span className="tc-detail-reference-step-index-compact" aria-hidden="true">
            {index + 1}
          </span>
        </span>
        <span
          className={`tc-detail-reference-status-mark ${step.status}`}
          title={formatStatus(step.status)}
        >
          <StatusIcon status={step.status} />
        </span>
        <span className="tc-detail-reference-step-copy">
          <strong>{step.name}</strong>
        </span>
        {attachments.length > 0 ? (
          <span className="tc-detail-reference-step-attachments">
            <Paperclip size={13} />
            {attachments.length}
          </span>
        ) : null}
        <span className="tc-detail-reference-step-duration">
          {formatResultDuration(step.duration)}
        </span>
      </div>

      {expanded ? (
        <div className="tc-detail-reference-step-children" role="group">
          {failure}
          {childSteps.map((child, childIndex) => (
            <StepTreeItem
              depth={depth + 1}
              fallbackPath={fallbackPath}
              fallbackTrace={fallbackTrace}
              index={childIndex}
              key={`${child.name}-${childIndex}`}
              path={`${path}.${childIndex + 1}`}
              step={child}
            />
          ))}
          {attachments.map((attachment) => (
            <StepAttachmentRow
              attachment={attachment}
              key={`${step.name}-${attachment.source}-${attachment.name}`}
            />
          ))}
        </div>
      ) : null}
      {!hasChildren ? failure : null}
    </div>
  );
}

function findFirstFailedStep(
  steps: ScenarioStep[],
  parentPath = ""
): { path: string; step: ScenarioStep } | undefined {
  for (const [index, step] of steps.entries()) {
    const path = parentPath ? `${parentPath}.${index + 1}` : `${index + 1}`;
    const childFailure = findFirstFailedStep(step.steps ?? [], path);
    if (childFailure) return childFailure;
    if (step.status === "failed" || step.status === "broken") return { path, step };
  }
  return undefined;
}

function firstTraceLine(value: string | undefined): string | undefined {
  return value
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
}

function StepFailure({
  path,
  status,
  trace
}: {
  path: string;
  status: ScenarioStep["status"];
  trace: ResultTrace;
}) {
  const message = trace.message.trim();
  const stack = trace.stack.map((line) => line.trim()).filter(Boolean);
  const exception = stack.find((line) => /(?:Error|Exception|Failure)(?::|$)/i.test(line));

  return (
    <div
      aria-label={`Диагностика шага ${path}`}
      className={`tc-detail-reference-step-failure ${status}`}
      role="group"
    >
      <strong>{status === "broken" ? "Сбой на шаге" : "Ошибка на шаге"}</strong>
      {exception && exception !== message ? <code>{exception}</code> : null}
      {message ? <p>{message}</p> : null}
      {stack.length > 0 ? (
        <details>
          <summary>Стек вызовов</summary>
          <pre>{stack.join("\n")}</pre>
        </details>
      ) : null}
    </div>
  );
}

function StepAttachmentRow({ attachment }: { attachment: ResultAttachment }) {
  return (
    <div className="tc-detail-reference-step-attachment-row">
      <Paperclip size={14} />
      <span>
        <strong>{attachment.name}</strong>
        <small>{attachment.mediaType}</small>
      </span>
      <em>{attachment.size}</em>
      <AttachmentViewerButton attachment={attachment} compact />
      <AttachmentDownloadButton attachment={attachment} compact />
      <AttachmentPreview attachment={attachment} />
    </div>
  );
}

function AttachmentRow({
  attachment,
  ownerPath
}: {
  attachment: ResultAttachment;
  ownerPath: string;
}) {
  return (
    <article>
      <FileText size={15} />
      <span>
        <strong>{attachment.name}</strong>
        <small>
          {ownerPath} · {attachment.mediaType} · {attachment.size}
        </small>
      </span>
      <em>{attachment.retained ? "сохранено" : "очистка"}</em>
      <AttachmentViewerButton attachment={attachment} compact />
      <AttachmentDownloadButton attachment={attachment} compact />
      <AttachmentPreview attachment={attachment} />
    </article>
  );
}
