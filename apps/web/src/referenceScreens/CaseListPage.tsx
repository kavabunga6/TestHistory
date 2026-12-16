import {
  Braces,
  ChevronRight,
  Flag,
  FilePenLine,
  Link2,
  ListFilter,
  ListPlus,
  UserRound
} from "lucide-react";
import type { TestResult } from "../m1Workspace.js";
import type { CaseView } from "../workspaceRouting.js";
import { CaseViews, type OnCaseSaved, type useCaseManagement } from "./CaseManagement.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";
import {
  ReferenceListPagination,
  type ReferenceListPage,
  type ReferenceListPageSize
} from "./ReferenceListPagination.js";
import { formatStatus, getTestCaseState } from "./TestCaseDetailReferenceUtils.js";
import { priorityLabels } from "./casePropertyOptions.js";
import { ThqlSearchPanel } from "./ThqlSearchPanel.js";
import { useState } from "react";
import { RunBuilder, type BuilderInput } from "./runs/RunBuilder.js";
import { asThql } from "./runs/runFilters.js";
import { caseDragType, CaseFolders, type CaseFolderControl } from "./CaseFolders.js";
import { useCaseSelection } from "./CaseBatch.js";
import "./CaseListPage.css";

type CaseListPageProps = {
  management: Pick<ReturnType<typeof useCaseManagement>, "create" | "quick">;
  serverPage?: ReferenceListPage | undefined;
  searchOnCurrentPage: boolean;
  total: number;
  results: TestResult[];
  caseView: CaseView;
  caseFolders?: CaseFolderControl | undefined;
  onRefresh?: (() => void) | undefined;
  onCaseViewChange?: ((view: CaseView) => void) | undefined;
  activeFilterId?: string | undefined;
  setActiveFilterId: (filterId: string | undefined) => void;
  actorId: string;
  currentUserName?: string | undefined;
  projectId: string;
  query: string;
  setQuery: (query: string) => void;
  filteredResults: TestResult[];
  visibleResults: TestResult[];
  page: number;
  pageSize: ReferenceListPageSize;
  loading: boolean;
  onCaseSaved?: OnCaseSaved | undefined;
  onPageIndexChange: (page: number) => void;
  onPageSizeChange: (size: ReferenceListPageSize) => void;
  onSelect?: ((id: string) => void) | undefined;
  returnId?: string | undefined;
};

export function CaseListPage({
  management,
  serverPage,
  searchOnCurrentPage,
  total,
  results,
  caseView,
  caseFolders,
  onRefresh,
  onCaseViewChange,
  activeFilterId,
  setActiveFilterId,
  actorId,
  currentUserName,
  projectId,
  query,
  setQuery,
  filteredResults,
  visibleResults,
  page,
  pageSize,
  loading,
  onCaseSaved,
  onPageIndexChange,
  onPageSizeChange,
  onSelect,
  returnId
}: CaseListPageProps) {
  const [builder, setBuilder] = useState<BuilderInput["kind"]>();
  const writable = Boolean(onCaseSaved);
  const bulk = useCaseSelection({
    projectId,
    caseView,
    query,
    folder: caseFolders?.path,
    visible: visibleResults,
    total,
    folders: caseFolders?.items ?? [],
    writable,
    loading: loading || Boolean(caseFolders?.pending),
    onRefresh
  });
  const selectedIds =
    builder === "run" && bulk.selected.size ? Array.from(bulk.selected.keys()) : undefined;
  return (
    <>
      {caseFolders && (
        <CaseFolders
          control={caseFolders}
          writable={writable && caseView !== "archived"}
          onDropCase={bulk.drop}
        />
      )}
      <aside className="tc-detail-reference-list-panel" aria-label="Список тест-кейсов">
        <header className="tc-detail-reference-list-header">
          <h1>
            <span>Тест-кейсы</span>
            <span
              className="tc-detail-reference-count-badge"
              title={
                serverPage
                  ? `${searchOnCurrentPage ? "Всего" : "Найдено"} тест-кейсов в проекте: ${total.toLocaleString("ru-RU")}`
                  : `Найдено ${total.toLocaleString("ru-RU")} из ${results.length.toLocaleString("ru-RU")}`
              }
              aria-hidden="true"
            >
              {total.toLocaleString("ru-RU")}
            </span>
            <span className="tc-detail-reference-sr-only">
              {serverPage
                ? `${searchOnCurrentPage ? "Всего" : "Найдено"} ${total.toLocaleString("ru-RU")} тест-кейсов в проекте`
                : `Найдено ${total.toLocaleString("ru-RU")} из ${results.length.toLocaleString("ru-RU")} тест-кейсов`}
            </span>
          </h1>
          <div className="catalog-tools">
            {caseView !== "archived" && (
              <>
                <button
                  type="button"
                  className="catalog-builder"
                  title="Фильтр по условиям"
                  aria-label="Фильтр по условиям"
                  onClick={() => setBuilder("filter")}
                >
                  <ListFilter size={17} />
                  <span>Фильтр</span>
                </button>
                {onCaseSaved && (
                  <button
                    type="button"
                    className="catalog-builder"
                    title={bulk.selected.size ? "Прогон по выбранным кейсам" : "Создать прогон"}
                    aria-label="Создать прогон"
                    onClick={() => setBuilder("run")}
                  >
                    <ListPlus size={17} />
                    <span>Прогон{bulk.selected.size ? " · " + bulk.selected.size : ""}</span>
                  </button>
                )}
              </>
            )}
            {management.create}
          </div>
        </header>
        {builder && (
          <RunBuilder
            projectId={projectId}
            writable={Boolean(onCaseSaved)}
            initial={
              selectedIds
                ? { kind: builder, ids: selectedIds }
                : {
                    kind: builder,
                    initialQuery: asThql(query),
                    caseView,
                    folder: caseFolders?.path
                  }
            }
            onFilter={
              selectedIds
                ? undefined
                : (q) => {
                    setActiveFilterId(undefined);
                    setQuery(q);
                  }
            }
            onClose={() => setBuilder(undefined)}
          />
        )}
        {management.quick}

        <div className="tc-detail-reference-filter-panel">
          {onCaseViewChange && (
            <CaseViews
              view={caseView}
              onChange={(view) => {
                setActiveFilterId(undefined);
                onCaseViewChange(view);
              }}
            />
          )}
          <ThqlSearchPanel
            activeFilterId={activeFilterId}
            actorId={actorId}
            entity="testCases"
            currentUserName={currentUserName}
            projectId={projectId}
            query={query}
            onActiveFilterChange={setActiveFilterId}
            onQueryChange={setQuery}
          />
          {serverPage && query.trim() ? (
            <p className="tc-detail-reference-page-search-note">
              {searchOnCurrentPage
                ? "THQL-фильтр на текущей странице"
                : caseFolders?.path !== undefined
                  ? "Поиск в выбранной папке"
                  : "Поиск по всему проекту"}
              {searchOnCurrentPage && query.trim()
                ? ` · найдено ${filteredResults.length} из ${results.length}`
                : ""}
            </p>
          ) : null}
        </div>

        {bulk.bar}
        <div
          className="tc-detail-reference-list"
          aria-busy={loading}
          key={JSON.stringify([caseView, caseFolders?.path, page, query, visibleResults[0]?.id])}
        >
          {visibleResults.map((result) => (
            <CaseRow
              key={result.id}
              recent={returnId === result.id}
              result={result}
              bulk={writable ? bulk : undefined}
              onSelect={onSelect}
            />
          ))}

          {filteredResults.length === 0 ? (
            <div className="tc-detail-reference-empty" role="status">
              <strong>
                {loading
                  ? "Загружаем тест-кейсы…"
                  : caseFolders?.path !== undefined && !query
                    ? "В папке нет кейсов"
                    : caseView === "archived" && !query
                      ? "Архив пуст"
                      : "Нет тест-кейсов"}
              </strong>
              <span>
                {loading
                  ? ""
                  : caseFolders?.path !== undefined && !query.trim()
                    ? writable && caseView === "current"
                      ? "Создайте тест-кейс здесь или перенесите его из другой папки."
                      : "Выберите другую папку или измените вид списка."
                    : !query.trim()
                      ? caseView === "archived"
                        ? "Здесь появятся тест-кейсы, которые можно восстановить."
                        : caseView === "current"
                          ? onCaseSaved
                            ? "Создайте первый кейс или загрузите результаты автотестов."
                            : "В проекте ещё нет кейсов."
                          : "Попробуйте другой вид списка."
                      : searchOnCurrentPage
                        ? "На этой странице совпадений нет. Перейдите на другую страницу или измените поиск."
                        : "Измените фильтр или строку поиска."}
              </span>
            </div>
          ) : null}
        </div>
        <ReferenceListPagination
          count={total}
          label="Тест-кейсы"
          offset={serverPage?.offset}
          returned={serverPage?.returned}
          onPageChange={onPageIndexChange}
          onPageSizeChange={onPageSizeChange}
          page={page}
          pageSize={pageSize}
        />
      </aside>
    </>
  );
}

const resultNouns = new Intl.PluralRules("ru-RU");

function resultCount(count: number) {
  const form = resultNouns.select(count);
  const noun = form === "one" ? "результат" : form === "few" ? "результата" : "результатов";
  return count.toLocaleString("ru-RU") + " " + noun;
}

function CaseRow({
  result,
  bulk,
  recent,
  onSelect
}: {
  result: TestResult;
  bulk: ReturnType<typeof useCaseSelection> | undefined;
  recent: boolean;
  onSelect: CaseListPageProps["onSelect"];
}) {
  const manual = result.caseType === "manual";
  const archived = result.deletedAt !== undefined || result.workflow === "Deprecated";
  const noRuns = result.totalResults === 0;
  const automation = manual ? result.automationId : result.allureId;
  const owner = result.owner && result.owner !== "Unassigned" ? result.owner : "";
  const priority = result.caseProperties?.priority;
  const tags = [...new Set(result.tags.filter(Boolean))];
  const links = result.automationIds?.length ?? 0;
  const kind = manual
    ? links > 1
      ? `Кейс + ${links} АТ`
      : automation
        ? "Кейс + АТ"
        : "Ручной кейс"
    : "Автотест";
  const state = archived
    ? "В архиве"
    : result.workflow === "Ready"
      ? ""
      : getTestCaseState(result).label;
  const meta = [
    kind,
    state,
    result.muted || result.defectMute !== undefined ? "Карантин" : "",
    automation ? "#" + automation : "",
    result.caseProperties?.section
  ]
    .filter(Boolean)
    .join(" · ");
  const Icon = manual ? (automation ? Link2 : FilePenLine) : Braces;
  const count = result.totalResults ? resultCount(result.totalResults) : "";

  return (
    <article
      data-checked={bulk?.selected.has(result.id)}
      draggable={Boolean(bulk && !bulk.disabled && result.canEdit !== false && !archived)}
      onDragStart={(event) => {
        event.dataTransfer.setData(caseDragType, result.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      className={`tc-detail-reference-row${recent ? " selected" : ""}${archived ? " deleted" : ""}`}
    >
      {bulk && (
        <label
          className="case-batch__row"
          title={result.canEdit === false ? "Только чтение" : "Выбрать кейс · Shift для диапазона"}
        >
          <input
            type="checkbox"
            aria-label={"Выбрать " + result.name}
            checked={bulk.selected.has(result.id)}
            disabled={bulk.disabled || result.canEdit === false}
            onChange={(event) => bulk.toggle(result, event)}
          />
        </label>
      )}
      <button
        className="tc-detail-reference-row-main"
        type="button"
        data-case-id={result.id}
        aria-current={recent || undefined}
        aria-label={`${result.name}, ${noRuns ? "без запусков АТ" : "последний результат: " + formatStatus(result.status)}, владелец: ${result.owner || "не назначен"}`}
        aria-description={[
          meta,
          count,
          priority && "Приоритет " + priorityLabels[priority],
          ...tags
        ]
          .filter(Boolean)
          .join(", ")}
        onClick={() => onSelect?.(result.id)}
      >
        <span
          className="case-list__kind"
          data-kind={manual ? (automation ? "linked" : "case") : "auto"}
          aria-hidden="true"
        >
          <Icon size={18} />
        </span>
        <span className="tc-detail-reference-row-copy">
          <strong title={result.name}>{result.name}</strong>
          <span className="case-list__meta">
            {priority && (
              <small
                className="case-list__priority"
                data-priority={priority}
                title={"Приоритет — " + priorityLabels[priority]}
              >
                <Flag size={12} aria-hidden="true" />
                {priorityLabels[priority]}
              </small>
            )}
            <small title={meta}>{meta}</small>
          </span>
        </span>
        <span className="case-list__tags" title={tags.join(", ")}>
          {tags.slice(0, 2).map((tag) => (
            <small key={tag}>{tag}</small>
          ))}
          {tags.length > 2 && <small>+{tags.length - 2}</small>}
        </span>
        <span className="case-list__owner" title={owner && "Владелец — " + owner}>
          {owner && (
            <>
              <UserRound size={15} aria-hidden="true" />
              <span>{owner}</span>
            </>
          )}
        </span>
        <span className="case-list__last">
          {noRuns ? (
            <small>Без запусков АТ</small>
          ) : (
            <>
              <span
                className="case-list__status"
                data-status={result.status}
                title={"Последний результат — " + formatStatus(result.status)}
              >
                <StatusIcon status={result.status} size={15} />
                {formatStatus(result.status)}
              </span>
              {count && <small>{count}</small>}
            </>
          )}
        </span>
        <ChevronRight className="case-list__arrow" size={17} aria-hidden="true" />
      </button>
    </article>
  );
}
