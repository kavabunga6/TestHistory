import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Bug,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  ListChecks,
  Rocket,
  type LucideIcon,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  PauseCircle,
  Trash2,
  XCircle
} from "lucide-react";

import { filterRecordsByQuery } from "../analyticsQuery.js";
import type { TestResult } from "../m1Workspace.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";
import { getHashFromRoute } from "../workspaceRouting.js";
import { CopyDefectText, DefectDescription } from "./DefectDescription.js";
import { formatHistoryDate } from "./LaunchesReferenceFormatters.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import {
  ReferenceListPagination,
  referenceListPageSize,
  useReferenceListPagination,
  type ReferenceListPage
} from "./ReferenceListPagination.js";
import { ThqlSearchPanel } from "./ThqlSearchPanel.js";
import { useResizableListWidth } from "./useResizableListWidth.js";
import { useMobileDetailNavigation, useMobileWidth } from "./useMobileDetailNavigation.js";

import "./DefectsReferenceScreen.css";

export type DefectStatus = "open" | "closed";
export type DefectStatusFilter = "all" | DefectStatus | "quarantined";

export type DefectSummary = {
  id: string;
  title: string;
  results: TestResult[];
  testCaseCount: number;
  affectedTestIds: string[];
  tags: string[];
  owners: string[];
  links: string[];
  quarantine?: NonNullable<TestResult["defectMute"]>;
  status: DefectStatus;
};

type DefectReferenceLink = {
  href: string;
  id: string;
  label: string;
  copyId?: boolean;
};

type DefectResultLink = {
  duration: string;
  href: string;
  id: string;
  launchName: string;
  startedAt: string;
  name: string;
  owner: string | undefined;
  status: TestResult["status"];
  tags: string[];
};

const DEFECT_LIST_WIDTH_KEY = "testhistory:defect-list-width";
const DEFECT_LIST_DEFAULT_WIDTH = 420;
const DEFECT_LIST_MIN_WIDTH = 360;
const DEFECT_LIST_MAX_WIDTH = 720;
const DEFECT_DETAIL_MIN_WIDTH = 360;
const SPLITTER_WIDTH = 9;

export function DefectsReferenceScreen({
  onDeleteDefect,
  onOpenDefect,
  onOpenList,
  onPageIndexChange,
  onPageSizeChange,
  page: serverPage,
  pageIndex: serverPageIndex,
  pageSize: serverPageSize,
  projectId = "ws",
  query: controlledQuery,
  onQueryChange,
  routeDefectId,
  results,
  selectedDetail
}: {
  onDeleteDefect?: ((id: string) => void) | undefined;
  onOpenDefect?: ((id: string) => void) | undefined;
  onOpenList?: (() => void) | undefined;
  onPageIndexChange?: ((index: number) => void) | undefined;
  onPageSizeChange?: ((size: number) => void) | undefined;
  page?: ReferenceListPage | undefined;
  pageIndex?: number | undefined;
  pageSize?: number | undefined;
  projectId?: string | undefined;
  query?: string | undefined;
  onQueryChange?: ((query: string) => void) | undefined;
  routeDefectId?: string | undefined;
  results: TestResult[];
  selectedDetail?: TestResult | undefined;
}) {
  const [localQuery, setLocalQuery] = useState("");
  const query = controlledQuery ?? localQuery;
  const setQuery = onQueryChange ?? setLocalQuery;
  const [activeFilterId, setActiveFilterId] = useState<string | undefined>();
  const isMobile = useMobileWidth(980);
  const [selectedDefectId, setSelectedDefectId] = useState<string | undefined>();
  const listRef = useRef<HTMLDivElement>(null);
  const [maxListWidth, setMaxListWidth] = useState(DEFECT_LIST_MAX_WIDTH);
  const { listWidth, onSeparatorKeyDown, onSeparatorPointerDown, resizing, screenRef } =
    useResizableListWidth({
      bodyClass: "defects-reference-is-resizing",
      defaultWidth: DEFECT_LIST_DEFAULT_WIDTH,
      maxWidth: maxListWidth,
      minWidth: DEFECT_LIST_MIN_WIDTH,
      storageKey: DEFECT_LIST_WIDTH_KEY
    });

  // Keep the keyboard, pointer and accessible range in sync when the sidebar changes size.
  useLayoutEffect(() => {
    const screen = screenRef.current;
    if (!screen || isMobile || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const available = screen.clientWidth - DEFECT_DETAIL_MIN_WIDTH - SPLITTER_WIDTH;
      setMaxListWidth(Math.max(DEFECT_LIST_MIN_WIDTH, Math.min(available, DEFECT_LIST_MAX_WIDTH)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(screen);
    return () => observer.disconnect();
  }, [isMobile, screenRef]);

  const defects = useMemo(() => buildDefectSummaries(results), [results]);
  const searchOnCurrentPage =
    serverPage !== undefined && (onQueryChange === undefined || isLikelyThqlQuery(query));
  const filteredDefects = useMemo(
    () =>
      serverPage !== undefined && !searchOnCurrentPage
        ? defects
        : filterDefects(defects, query, "all"),
    [defects, query, searchOnCurrentPage, serverPage]
  );
  const effectiveSelectedDefectId = routeDefectId ?? selectedDefectId;
  const localPagination = useReferenceListPagination({
    context: JSON.stringify([effectiveSelectedDefectId, query, projectId]),
    count: filteredDefects.length,
    selectedIndex: filteredDefects.findIndex((defect) => defect.id === effectiveSelectedDefectId)
  });
  const page = serverPage
    ? (serverPageIndex ?? Math.floor(serverPage.offset / serverPage.limit))
    : localPagination.page;
  const pageSize = serverPage
    ? referenceListPageSize(serverPageSize ?? serverPage.limit)
    : localPagination.pageSize;
  const visibleDefects = serverPage
    ? filteredDefects
    : filteredDefects.slice(page * pageSize, (page + 1) * pageSize);
  const visibleDefectIds = visibleDefects.map((defect) => defect.id).join("|");
  const total = serverPage?.total ?? filteredDefects.length;
  const actorId =
    typeof window === "undefined"
      ? "admin"
      : (window.localStorage.getItem("testhistory.actorId") ?? "admin");
  const selectedDefect =
    filteredDefects.find((defect) => defect.id === effectiveSelectedDefectId) ??
    (selectedDetail !== undefined && selectedDetail.id === effectiveSelectedDefectId
      ? buildDefectSummaries([selectedDetail])[0]
      : undefined) ??
    (routeDefectId ? undefined : visibleDefects[0]);
  const { showDetail, showList: onBackToList } = useMobileDetailNavigation(
    screenRef,
    effectiveSelectedDefectId ? selectedDefect?.id : undefined,
    980
  );

  useLayoutEffect(() => {
    const list = listRef.current;
    const selectedRow = list?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (list === null || selectedRow === null || selectedRow === undefined) return;

    const centerSelection = () => {
      // Allow the final row to sit in the middle instead of pinning it against pagination.
      list.style.paddingBottom = "0px";
      const listBounds = list.getBoundingClientRect();
      const rowBounds = selectedRow.getBoundingClientRect();
      const rowTop = rowBounds.top - listBounds.top + list.scrollTop;
      const desiredScroll = rowTop - (list.clientHeight - selectedRow.clientHeight) / 2;
      const availableScroll = list.scrollHeight - list.clientHeight;
      list.style.paddingBottom = `${Math.max(0, Math.ceil(desiredScroll - availableScroll + 8))}px`;
      list.scrollTop = Math.max(0, desiredScroll);

      const firstVisibleRow = Array.from(
        list.querySelectorAll<HTMLElement>(".defects-reference-row")
      ).find((row) => row.getBoundingClientRect().bottom > listBounds.top);
      if (firstVisibleRow === undefined) return;
      const adjustment = firstVisibleRow.getBoundingClientRect().top - listBounds.top;
      if (
        adjustment < 0 &&
        selectedRow.getBoundingClientRect().bottom - adjustment < listBounds.bottom - 12
      ) {
        list.scrollTop += adjustment;
      }
    };

    centerSelection();
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) centerSelection();
    });
    return () => {
      cancelled = true;
      list.style.paddingBottom = "0px";
    };
  }, [page, selectedDefect?.id, visibleDefectIds]);

  const screenStyle = {
    "--defects-reference-list-width": `${listWidth}px`,
    "--defect-splitter-width": `${SPLITTER_WIDTH}px`
  } as CSSProperties;

  return (
    <section
      ref={screenRef}
      className={`defects-reference-screen ${resizing ? "is-resizing" : ""} ${!effectiveSelectedDefectId ? "is-mobile-list-route" : selectedDefect ? "is-mobile-detail-route" : ""}`}
      style={screenStyle}
      aria-label="Дефекты"
    >
      <div className="defects-reference-workspace">
        <aside className="defects-reference-list-panel" aria-label="Список дефектов">
          <header className="defects-reference-header">
            <h1>
              <span>Дефекты</span>
              <span
                className="defects-reference-total"
                title={
                  serverPage
                    ? `${searchOnCurrentPage ? "Всего" : "Найдено"} дефектов в проекте: ${formatCount(total)}`
                    : `Найдено дефектов: ${formatCount(total)}`
                }
              >
                ({formatCount(total)})
              </span>
            </h1>
          </header>

          <ThqlSearchPanel
            activeFilterId={activeFilterId}
            actorId={actorId}
            entity="defects"
            projectId={projectId}
            query={query}
            onActiveFilterChange={setActiveFilterId}
            onQueryChange={setQuery}
          />
          {serverPage ? (
            <p className="defects-reference-page-search-note">
              {searchOnCurrentPage ? "THQL-фильтр на текущей странице" : "Поиск по всему проекту"}
              {searchOnCurrentPage && query.trim()
                ? ` · найдено ${filteredDefects.length} из ${defects.length}`
                : ""}
            </p>
          ) : null}

          {selectedDetail !== undefined &&
          selectedDetail.id === effectiveSelectedDefectId &&
          !defects.some((defect) => defect.id === effectiveSelectedDefectId) ? (
            <div className="defects-reference-pinned" role="status">
              <small>Выбранный дефект вне текущей страницы</small>
              <strong>{selectedDetail.name}</strong>
            </div>
          ) : null}

          <div className="defects-reference-list" ref={listRef}>
            {visibleDefects.map((defect) => (
              <button
                aria-pressed={
                  (Boolean(effectiveSelectedDefectId) || !isMobile) &&
                  selectedDefect?.id === defect.id
                }
                aria-label={`${defect.title}, ${formatDefectStatus(defect.status)}, ${defect.id}`}
                className={`defects-reference-row ${(effectiveSelectedDefectId || !isMobile) && selectedDefect?.id === defect.id ? "selected" : ""}`}
                key={defect.id}
                type="button"
                onClick={() => {
                  if (onOpenDefect) onOpenDefect(defect.id);
                  else setSelectedDefectId(defect.id);
                  if (selectedDefect?.id === defect.id) showDetail();
                }}
              >
                <span
                  className={`defects-reference-list-status ${defect.status}`}
                  title={formatDefectStatus(defect.status)}
                  aria-hidden="true"
                >
                  {defect.status === "closed" ? (
                    <CheckCircle2 size={17} />
                  ) : (
                    <AlertCircle size={17} />
                  )}
                </span>
                <span className="defects-reference-row-copy">
                  <strong title={defect.title}>{defect.title}</strong>
                  <small title={[defect.id, ...defect.affectedTestIds].join(" · ")}>
                    #{formatDefectId(defect.id)}
                    {defect.affectedTestIds.length > 0
                      ? ` · ${defect.affectedTestIds.slice(0, 2).map(shortKey).join(", ")}${
                          defect.affectedTestIds.length > 2
                            ? ` +${defect.affectedTestIds.length - 2}`
                            : ""
                        }`
                      : " · Нет связанных кейсов"}
                  </small>
                </span>
              </button>
            ))}

            {visibleDefects.length === 0 ? (
              <div className="defects-reference-list-empty">
                <Bug size={18} />
                <strong>Дефекты не найдены</strong>
                <span>
                  {searchOnCurrentPage && query.trim()
                    ? "На этой странице совпадений нет. Перейдите на другую страницу или измените поиск."
                    : "Измените поиск, чтобы увидеть связанные дефекты."}
                </span>
              </div>
            ) : null}
          </div>

          <ReferenceListPagination
            count={total}
            label="Дефекты"
            offset={serverPage?.offset}
            returned={serverPage?.returned}
            onPageChange={onPageIndexChange ?? localPagination.setPage}
            onPageSizeChange={onPageSizeChange ?? localPagination.setPageSize}
            page={page}
            pageSize={pageSize}
          />
        </aside>

        <button
          className="defects-reference-splitter"
          type="button"
          aria-label="Изменить ширину списка дефектов"
          aria-valuemax={maxListWidth}
          aria-valuemin={DEFECT_LIST_MIN_WIDTH}
          aria-valuenow={listWidth}
          role="separator"
          title="Потяните, чтобы изменить ширину списка"
          onKeyDown={onSeparatorKeyDown}
          onPointerDown={onSeparatorPointerDown}
        />

        {selectedDefect === undefined ? (
          <DefectEmptyState requestedId={routeDefectId} />
        ) : (
          <DefectDetails
            key={selectedDefect.id}
            defect={selectedDefect}
            onBackToList={() => {
              if (onOpenList) onOpenList();
              else {
                setSelectedDefectId(undefined);
                onBackToList();
              }
            }}
            onDeleteDefect={onDeleteDefect}
          />
        )}
      </div>
    </section>
  );
}

function DefectEmptyState({ requestedId }: { requestedId?: string | undefined }) {
  return (
    <section className="defects-reference-detail-panel empty" aria-label="Детали дефекта">
      <div className="defects-reference-empty-state">
        <Bug size={28} />
        <strong>{requestedId ? "Дефект не найден" : "Выберите дефект для отображения"}</strong>
        {requestedId ? <span>Проверьте ссылку или выберите дефект из списка.</span> : null}
      </div>
    </section>
  );
}

function DefectDetails({
  defect,
  onBackToList,
  onDeleteDefect
}: {
  defect: DefectSummary;
  onBackToList: () => void;
  onDeleteDefect?: ((id: string) => void) | undefined;
}) {
  const cluster = defect.results.find((result) => result.id === defect.id);
  const description = cluster?.description?.trim();
  const fields = cluster?.defectStatus ? cluster.customFields : undefined;
  const firstSeen = fields?.find((field) => field.label === "First seen")?.value;
  const lastSeen = fields?.find((field) => field.label === "Last seen")?.value;
  const linkedResults = collectResultLinks(defect);
  const firstResult = linkedResults[0];
  const launches = collectLaunchLinks(defect);
  const testCases = defect.affectedTestIds.map(testCaseLink);
  const linkedTestResults = defect.results.filter((result) => result.defectStatus === undefined);
  const owners = uniqueValues(linkedTestResults.map((result) => result.owner)).filter(
    (owner) => owner !== "Unassigned"
  );
  const severityOrder = { critical: 0, normal: 1, minor: 2 } as const;
  const highestSeverity = [...linkedTestResults].sort(
    (left, right) => severityOrder[left.severity] - severityOrder[right.severity]
  )[0]?.severity;
  const diagnostic = defect.results
    .find(
      (result) =>
        (result.status === "failed" || result.status === "broken") && result.trace?.message.trim()
    )
    ?.trace?.message.trim();

  return (
    <section
      className="defects-reference-detail-panel"
      aria-label="Информация о выбранном дефекте"
      data-mobile-selected-detail
    >
      <button className="defects-reference-mobile-back" type="button" onClick={onBackToList}>
        <ArrowLeft aria-hidden="true" size={16} />К списку дефектов
      </button>
      <header className="defects-reference-detail-header">
        <div className="defects-reference-detail-title">
          <div className="defects-reference-detail-meta">
            <span className={`defects-reference-status typography-role-meta ${defect.status}`}>
              {defect.status === "closed" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              {formatDefectStatus(defect.status)}
            </span>
            <span className="defect-id">
              <code>#{defect.id.replace(/^defect:/i, "")}</code>
              <CopyDefectText label="Скопировать ID дефекта" value={defect.id} />
            </span>
          </div>
          <h2 className="typography-role-title">{defect.title}</h2>
        </div>
        {firstResult !== undefined || onDeleteDefect !== undefined ? (
          <div className="defects-reference-detail-actions">
            {firstResult && (
              <a href={firstResult.href}>
                Открыть результат
                <ArrowUpRight aria-hidden="true" size={16} />
              </a>
            )}
            {onDeleteDefect && (
              <button
                className="danger"
                title="Удалить дефект из активных связей, сохранив его в истории тестов"
                type="button"
                onClick={() => onDeleteDefect(defect.id)}
              >
                <Trash2 aria-hidden="true" size={16} />
                Удалить
              </button>
            )}
          </div>
        ) : null}
      </header>

      {(firstSeen || lastSeen || owners.length > 0 || highestSeverity) && (
        <div className="defects-reference-triage">
          {firstSeen && (
            <span>
              <CalendarDays size={15} />
              Впервые <time dateTime={firstSeen}>{formatHistoryDate(firstSeen)}</time>
            </span>
          )}
          {lastSeen && lastSeen !== firstSeen && (
            <span>
              <Clock3 size={15} />
              Последний раз <time dateTime={lastSeen}>{formatHistoryDate(lastSeen)}</time>
            </span>
          )}
          {owners.length > 0 && (
            <span>
              Владельцы тестов <strong>{owners.join(", ")}</strong>
            </span>
          )}
          {highestSeverity && (
            <span>
              Макс. серьёзность тестов{" "}
              <strong>
                {{ critical: "Критичная", normal: "Обычная", minor: "Низкая" }[highestSeverity]}
              </strong>
            </span>
          )}
        </div>
      )}

      <div className="defects-reference-detail-grid">
        <div className="defect-evidence">
          {description && <DefectDescription text={description} title={defect.title} />}
          {diagnostic && diagnostic !== description && (
            <DefectDescription text={diagnostic} title={defect.title} diagnostic />
          )}
          <DefectSection title="Результаты тестов" icon={ListChecks} count={linkedResults.length}>
            <DefectResultList linkedResults={linkedResults} title={defect.title} />
          </DefectSection>
        </div>

        <div className="defect-links">
          <DefectSection title="Запуски" icon={Rocket} count={launches.length}>
            <DefectSimpleList empty="Нет информации о запусках" items={launches} label="Запуск" />
          </DefectSection>
          <DefectSection title="Тест-кейсы" icon={ClipboardCheck} count={testCases.length}>
            <DefectSimpleList empty="Нет тест-кейсов" items={testCases} label="Кейс" />
          </DefectSection>
        </div>
      </div>
    </section>
  );
}

function DefectSection({
  children,
  icon: Icon,
  title,
  count
}: {
  children: ReactNode;
  icon: LucideIcon;
  title: string;
  count: number;
}) {
  return (
    <section className="defects-reference-section">
      <header>
        <h3>
          <Icon size={18} aria-hidden="true" />
          {title} ({formatCount(count)})
        </h3>
      </header>
      {children}
    </section>
  );
}

function DefectSimpleList({
  empty,
  items,
  label
}: {
  empty: string;
  items: DefectReferenceLink[];
  label: string;
}) {
  if (items.length === 0) return <p>{empty}</p>;
  return (
    <div className="defects-reference-simple-list">
      {items.map((item, index) => (
        <div key={item.id}>
          <a href={item.href} title={item.copyId ? item.id : item.label}>
            <small>
              {label} {index + 1}
            </small>
            <strong>{item.label}</strong>
            <ChevronRight size={16} aria-hidden="true" />
          </a>
          {item.copyId && <CopyDefectText label="Скопировать ID тест-кейса" value={item.id} />}
        </div>
      ))}
    </div>
  );
}

function DefectResultList({
  linkedResults,
  title
}: {
  linkedResults: DefectResultLink[];
  title: string;
}) {
  if (linkedResults.length === 0) return <p>Нет результатов тестов</p>;

  const hasContext = linkedResults.some((result) => result.tags.length || result.owner);
  const hasDuration = linkedResults.some((result) => result.duration && result.duration !== "—");
  return (
    <div
      className="defects-reference-result-list"
      data-context={hasContext}
      data-duration={hasDuration}
    >
      <div className="defects-reference-result-head typography-role-meta" aria-hidden="true">
        <span>Статус</span>
        <span>Результат</span>
        {hasContext && <span>Владелец / теги</span>}
        {hasDuration && <span>Длительность</span>}
      </div>
      {linkedResults.map((result) => {
        const showLaunchAsTitle = title === result.name && Boolean(result.launchName);
        return (
          <a className="defects-reference-result-row" href={result.href} key={result.id}>
            <span
              className={`defects-reference-result-status typography-role-meta ${result.status}`}
            >
              <DefectResultStatusIcon status={result.status} />
              {formatResultStatus(result.status)}
            </span>
            <span className="defect-result-name">
              <strong>{showLaunchAsTitle ? result.launchName : result.name}</strong>
              {!showLaunchAsTitle && result.launchName && <small>{result.launchName}</small>}
              {result.startedAt && (
                <time dateTime={result.startedAt}>{formatHistoryDate(result.startedAt)}</time>
              )}
            </span>
            {hasContext && (
              <span className="defects-reference-result-context">
                <strong>{result.owner || "Не назначен"}</strong>
                {result.tags.length > 0 && (
                  <span className="defects-reference-result-tags">
                    {result.tags.map((tag) => (
                      <small key={tag}>{tag}</small>
                    ))}
                  </span>
                )}
              </span>
            )}
            {hasDuration && <time className="defect-duration">{result.duration || "—"}</time>}
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        );
      })}
    </div>
  );
}

export function buildDefectSummaries(results: TestResult[]): DefectSummary[] {
  const groups = new Map<string, TestResult[]>();

  for (const result of results) {
    if (result.defect === undefined || result.defect.trim().length === 0) {
      continue;
    }

    groups.set(result.defect, [...(groups.get(result.defect) ?? []), result]);
  }

  return [...groups.entries()]
    .map(([id, groupedResults]) => {
      const cluster = groupedResults.find((result) => result.id === id && result.defectStatus);
      const affectedTestIds = uniqueValues(groupedResults.flatMap((result) => result.testKeys));
      const quarantine = groupedResults.find(
        (result) => result.defectMute !== undefined
      )?.defectMute;
      const hasActiveFailure = groupedResults.some(
        (result) => result.status === "failed" || result.status === "broken"
      );
      const status: DefectStatus =
        cluster?.defectStatus ??
        groupedResults.find((result) => result.defectStatus)?.defectStatus ??
        (hasActiveFailure ? "open" : "closed");
      const base = {
        id,
        title: cluster?.name ?? groupedResults[0]?.name ?? id,
        results: groupedResults,
        testCaseCount:
          affectedTestIds.length || new Set(groupedResults.map((result) => result.id)).size,
        affectedTestIds,
        tags: uniqueValues(groupedResults.flatMap((result) => result.tags)),
        owners: uniqueValues(groupedResults.map((result) => result.owner)),
        links: uniqueValues(
          groupedResults.flatMap((result) => [...result.issues, ...result.links])
        ),
        status
      };

      return quarantine === undefined ? base : { ...base, quarantine };
    })
    .sort((left, right) => {
      const statusOrder = { open: 0, closed: 1 } satisfies Record<DefectStatus, number>;
      return (
        statusOrder[left.status] - statusOrder[right.status] || left.id.localeCompare(right.id)
      );
    });
}

export function filterDefects(
  defects: DefectSummary[],
  query: string,
  statusFilter: DefectStatusFilter
): DefectSummary[] {
  const normalizedQuery = query.trim().toLowerCase();
  const statusMatchedDefects = defects.filter((defect) =>
    matchesDefectStatusFilter(defect, statusFilter)
  );

  if (normalizedQuery.length > 0 && isLikelyThqlQuery(query)) {
    try {
      return filterRecordsByQuery(statusMatchedDefects, query, toDefectSearchRecord);
    } catch {
      return [];
    }
  }

  return statusMatchedDefects.filter((defect) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [
        defect.id,
        defect.title,
        defect.status,
        formatDefectStatus(defect.status),
        ...defect.tags,
        ...defect.owners,
        ...defect.links,
        ...defect.affectedTestIds,
        ...defect.results.map((result) => result.name)
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);

    return matchesQuery;
  });
}

function matchesDefectStatusFilter(defect: DefectSummary, statusFilter: DefectStatusFilter) {
  return (
    statusFilter === "all" ||
    (statusFilter === "quarantined"
      ? defect.quarantine !== undefined
      : defect.status === statusFilter)
  );
}

function toDefectSearchRecord(defect: DefectSummary) {
  return {
    id: defect.id,
    link: defect.links,
    owner: defect.owners,
    quarantined: defect.quarantine !== undefined,
    status: defect.status,
    tag: defect.tags,
    tags: defect.tags,
    testcasecount: defect.testCaseCount,
    title: defect.title
  };
}

function testCaseLink(id: string): DefectReferenceLink {
  const label = shortKey(id);
  return {
    href: getHashFromRoute({ mode: "case", testCaseId: id, testCaseTab: "overview" }),
    id,
    label,
    copyId: label !== id
  };
}

function collectLaunchLinks(defect: DefectSummary): DefectReferenceLink[] {
  const launches = new Map<string, string>();

  for (const result of defect.results) {
    const candidates = [
      result.historyCompare?.to,
      result.historyCompare?.from,
      ...(result.historyPoints ?? [])
    ];
    for (const candidate of candidates) {
      if (
        candidate?.launchId !== undefined &&
        candidate.launchId.trim().length > 0 &&
        candidate.launchName.trim().length > 0
      ) {
        launches.set(candidate.launchId, candidate.launchName);
      }
    }
  }

  return [...launches].map(([id, label]) => ({
    href: getHashFromRoute({ launchId: id, mode: "launch" }),
    id,
    label
  }));
}

function collectResultLinks(defect: DefectSummary): DefectResultLink[] {
  const results = new Map<string, DefectResultLink>();

  for (const result of defect.results) {
    // The API cluster's synthetic tags describe its lifecycle and signature.
    const tags = result.id === defect.id && result.defectStatus ? [] : uniqueValues(result.tags);
    for (const point of result.historyPoints ?? []) {
      if (point.launchId.trim().length === 0 || point.resultUuid.trim().length === 0) {
        continue;
      }

      const id = `${point.launchId}:${point.resultUuid}`;
      results.set(id, {
        duration: formatResultDuration(point.duration),
        startedAt: point.startedAt,
        href: getHashFromRoute({
          launchId: point.launchId,
          mode: "launch",
          resultId: point.resultUuid,
          resultTab: "overview"
        }),
        id,
        launchName: point.launchName,
        name: result.name,
        owner: result.owner === "Unassigned" ? undefined : result.owner,
        status: point.status,
        tags
      });
    }
  }

  return [...results.values()];
}

function shortKey(value: string) {
  return /^[a-f0-9]{24,}$/i.test(value) ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
}

function formatDefectId(id: string): string {
  const normalizedId = id.replace(/^defect:/i, "");
  return normalizedId.length > 12 ? `${normalizedId.slice(0, 8)}…` : normalizedId;
}

function uniqueValues(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function formatDefectStatus(status: DefectStatus): string {
  return status === "closed" ? "ЗАКРЫТ" : "ОТКРЫТ";
}

function formatResultStatus(status: TestResult["status"]): string {
  const labels: Record<TestResult["status"], string> = {
    broken: "Сломан",
    failed: "Провален",
    muted: "Карантин",
    passed: "Пройден",
    skipped: "Пропущен",
    unknown: "Неизвестен"
  };

  return labels[status];
}

function DefectResultStatusIcon({ status }: { status: TestResult["status"] }) {
  if (status === "passed") return <CheckCircle2 aria-hidden="true" size={17} />;
  if (status === "failed") return <XCircle aria-hidden="true" size={17} />;
  if (status === "broken") return <AlertCircle aria-hidden="true" size={17} />;
  if (status === "unknown") return <CircleHelp aria-hidden="true" size={17} />;
  if (status === "muted") return <PauseCircle aria-hidden="true" size={17} />;
  return <CircleDashed aria-hidden="true" size={17} />;
}

function formatCount(count: number): string {
  return count.toLocaleString("ru-RU");
}
