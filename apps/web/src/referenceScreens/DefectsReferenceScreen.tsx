import { commonText } from "../i18n/commonText.js";
import { defectsText } from "../i18n/defectsText.js";
import { useMemo, useState, type CSSProperties } from "react";
import type { TestResult } from "../m1Workspace.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";
import { DefectDetails, DefectEmptyState } from "./DefectDetails.js";
import { DefectList } from "./DefectList.js";
import { buildDefectSummaries, filterDefects, formatCount } from "./DefectsReferenceModel.js";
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

export {
  buildDefectSummaries,
  filterDefects,
  type DefectSummary,
  type DefectStatus,
  type DefectStatusFilter
} from "./DefectsReferenceModel.js";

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
  const {
    listWidth,
    maxListWidth,
    onSeparatorKeyDown,
    onSeparatorPointerDown,
    resizing,
    screenRef,
    bindScreen
  } = useResizableListWidth({
    bodyClass: "defects-reference-is-resizing",
    defaultWidth: DEFECT_LIST_DEFAULT_WIDTH,
    maxWidth: DEFECT_LIST_MAX_WIDTH,
    minWidth: DEFECT_LIST_MIN_WIDTH,
    reservedWidth: DEFECT_DETAIL_MIN_WIDTH + SPLITTER_WIDTH,
    storageKey: DEFECT_LIST_WIDTH_KEY
  });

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

  const screenStyle = {
    "--defects-reference-list-width": `${listWidth}px`,
    "--defect-splitter-width": `${SPLITTER_WIDTH}px`
  } as CSSProperties;

  return (
    <section
      ref={bindScreen}
      className={`defects-reference-screen ${resizing ? "is-resizing" : ""} ${!effectiveSelectedDefectId ? "is-mobile-list-route" : selectedDefect ? "is-mobile-detail-route" : ""}`}
      style={screenStyle}
      aria-label={commonText.defects}
    >
      <div className="defects-reference-workspace">
        <aside className="defects-reference-list-panel" aria-label={defectsText.defectList}>
          <header className="defects-reference-header">
            <h1>
              <span>{commonText.defects}</span>
              <span
                className="defects-reference-total"
                title={
                  serverPage
                    ? defectsText.defectsInProject(
                        searchOnCurrentPage ? commonText.total : commonText.found,
                        formatCount(total)
                      )
                    : defectsText.defectsFound(formatCount(total))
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
              {searchOnCurrentPage
                ? commonText.thqlFilterOnPage
                : commonText.searchAcrossTheProject}
              {searchOnCurrentPage && query.trim()
                ? " " + commonText.foundOf(filteredDefects.length, defects.length)
                : ""}
            </p>
          ) : null}

          {selectedDetail !== undefined &&
          selectedDetail.id === effectiveSelectedDefectId &&
          !defects.some((defect) => defect.id === effectiveSelectedDefectId) ? (
            <div className="defects-reference-pinned" role="status">
              <small>{defectsText.selectedDefectOnAnotherPage}</small>
              <strong>{selectedDetail.name}</strong>
            </div>
          ) : null}

          <DefectList
            visibleDefects={visibleDefects}
            page={page}
            selectedId={selectedDefect?.id}
            highlightSelection={Boolean(effectiveSelectedDefectId) || !isMobile}
            searchingPage={searchOnCurrentPage && Boolean(query.trim())}
            onSelect={(id) => {
              if (onOpenDefect) onOpenDefect(id);
              else setSelectedDefectId(id);
              if (selectedDefect?.id === id) showDetail();
            }}
          />

          <ReferenceListPagination
            count={total}
            label={commonText.defects}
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
          aria-label={defectsText.resizeDefectList}
          aria-valuemax={maxListWidth}
          aria-valuemin={DEFECT_LIST_MIN_WIDTH}
          aria-valuenow={listWidth}
          role="separator"
          title={defectsText.dragResizeList}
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
