import { commonText } from "../i18n/commonText.js";
import { searchText } from "../i18n/searchText.js";
import { Check, EyeOff, MoreHorizontal, Plus, Search, Settings2, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import "./ThqlSearchPanel.css";

import { validateDashboardQuery } from "../analyticsQuery.js";
import { useAccount } from "../Account.js";
import { toUserErrorMessage, UserFacingRequestError } from "../userFacingErrors.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";
import {
  createThqlFilterInApi,
  deleteThqlFilterFromApi,
  loadThqlFiltersFromApi
} from "../thqlSavedFiltersApi.js";
import {
  deleteThqlFilter,
  getAvailableThqlFilters,
  getVisibleThqlFilters,
  isDefaultThqlFilter,
  loadThqlFilterVisibility,
  saveThqlFilter,
  saveThqlFilterVisibility,
  thqlScopeLabels,
  type ThqlFilterEntity,
  type ThqlFilterScope,
  type ThqlSavedFilter
} from "../thqlSavedFilters.js";

const visibleFilterLimit = 6;
const launchResultsThqlHint = searchText.thqlQueryLanguageFilteringResults;
const thqlEntitySearchLabels: Record<ThqlFilterEntity, string> = {
  defects: searchText.searchDefectsWithThql,
  launchResults: searchText.searchLaunchResultsThql,
  launches: searchText.searchLaunchesWithThql,
  testCases: searchText.searchTestCasesThql
};
const searchPlaceholders: Record<ThqlFilterEntity, string> = {
  defects: searchText.defectTitleOrThqlQuery,
  launchResults: searchText.testNameOrThqlQuery,
  launches: searchText.launchNameOrThqlQuery,
  testCases: searchText.nameIdOrThql
};

type ThqlSearchProps = {
  actorId: string;
  currentUserName?: string | undefined;
  activeFilterId?: string | undefined;
  entity: ThqlFilterEntity;
  onActiveFilterChange: (id: string | undefined) => void;
  onQueryChange: (query: string) => void;
  projectId: string;
  query: string;
  trailingFilters?: ReactNode;
};

export function ThqlSearchPanel(props: ThqlSearchProps) {
  const actorId = useAccount()?.user.email ?? props.actorId;
  return (
    <ScopedThqlSearch
      key={JSON.stringify([actorId, props.entity, props.projectId])}
      {...props}
      actorId={actorId}
    />
  );
}

function ScopedThqlSearch({
  actorId,
  currentUserName,
  activeFilterId,
  entity,
  onActiveFilterChange,
  onQueryChange,
  projectId,
  query,
  trailingFilters
}: ThqlSearchProps) {
  const [revision, setRevision] = useState(0);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [serverFilters, setServerFilters] = useState<ThqlSavedFilter[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    loadThqlFiltersFromApi({ actorId, entity, projectId, signal: request.signal })
      .then((items) => {
        if (!request.signal.aborted) {
          setServerFilters(items);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) {
          setServerFilters([]);
        }
      });
    return () => request.abort();
  }, [actorId, entity, projectId, revision]);

  const allFilters = useMemo(
    () =>
      getAvailableThqlFilters({
        actorId,
        currentUserName,
        entity,
        filters: serverFilters,
        projectId
      }),
    [actorId, currentUserName, entity, projectId, revision, serverFilters]
  );
  const visibleFilters = useMemo(
    () => getVisibleThqlFilters({ actorId, filters: allFilters }),
    [actorId, allFilters, revision]
  );
  const { overflowFilters, pinnedFilters } = splitVisibleThqlFilters(
    visibleFilters,
    activeFilterId
  );
  const validation = validateDashboardQuery(query);
  const showValidation = query.trim().length > 0 && isLikelyThqlQuery(query);
  const manageFiltersButton = (
    <button
      aria-label={searchText.filtersConfigureQuickFilters}
      className={`thql-search__manage ${entity === "launchResults" ? "thql-search__manage--labeled" : ""}`}
      title={searchText.configureQuickFilters}
      type="button"
      onClick={() => setSettingsOpen(true)}
    >
      <Settings2 aria-hidden="true" size={15} />
      {entity === "launchResults" ? <span>{searchText.filters}</span> : null}
    </button>
  );

  const applyFilter = (filter: ThqlSavedFilter) => {
    if (activeFilterId === filter.id) {
      onQueryChange("");
      onActiveFilterChange(undefined);
      setOverflowOpen(false);
      return;
    }

    onQueryChange(filter.query);
    onActiveFilterChange(filter.id);
    setOverflowOpen(false);
  };

  return (
    <section className="thql-search" aria-label={searchText.thqlSearch}>
      <div className="thql-search__search-row">
        <div className={`thql-search__field-wrap ${query.length > 0 ? "has-clear" : ""}`}>
          <label className="thql-search__field">
            <Search aria-hidden="true" size={16} />
            {entity === "launchResults" && showValidation ? (
              <span className="thql-search__mode" aria-hidden="true">
                THQL
              </span>
            ) : null}
            <input
              aria-label={thqlEntitySearchLabels[entity]}
              aria-description={entity === "launchResults" ? launchResultsThqlHint : undefined}
              placeholder={searchPlaceholders[entity]}
              title={entity === "launchResults" ? launchResultsThqlHint : undefined}
              type="search"
              value={query}
              onChange={(event) => {
                onQueryChange(event.target.value);
                onActiveFilterChange(undefined);
              }}
            />
          </label>
          {query.length > 0 ? (
            <button
              aria-label={commonText.clearSearch}
              className="thql-search__clear"
              title={commonText.clearSearch}
              type="button"
              onClick={() => {
                onQueryChange("");
                onActiveFilterChange(undefined);
              }}
            >
              <X aria-hidden="true" size={15} />
            </button>
          ) : null}
        </div>
        {entity === "launchResults" ? manageFiltersButton : null}
      </div>

      <div className="thql-search__filters" aria-label={searchText.availableFilters}>
        {visibleFilters.length > 0 ? (
          <span className="thql-search__filters-caption">{searchText.quickFilters}</span>
        ) : null}
        {pinnedFilters.map((filter) => (
          <button
            aria-label={`${filter.name}. ${thqlScopeLabels[filter.scope]}`}
            aria-pressed={activeFilterId === filter.id}
            className={`thql-search__chip thql-search__chip--${filter.scope} ${
              activeFilterId === filter.id ? "active" : ""
            }`}
            key={filter.id}
            title={`${thqlScopeLabels[filter.scope]}: ${filter.description}`}
            type="button"
            onClick={() => applyFilter(filter)}
          >
            {activeFilterId === filter.id ? <Check aria-hidden="true" size={13} /> : null}
            <span>{filter.name}</span>
          </button>
        ))}
        <div className="thql-search__filter-actions">
          {overflowFilters.length > 0 ? (
            <div className="thql-search__overflow">
              <button
                aria-expanded={overflowOpen}
                aria-label={searchText.showMoreFilters}
                className="thql-search__icon-button"
                type="button"
                onClick={() => setOverflowOpen((open) => !open)}
              >
                <MoreHorizontal aria-hidden="true" size={18} />
              </button>
              {overflowOpen ? (
                <div className="thql-search__menu" role="menu">
                  {overflowFilters.map((filter) => (
                    <button
                      className={`thql-search__menu-item thql-search__menu-item--${filter.scope} ${
                        activeFilterId === filter.id ? "active" : ""
                      }`}
                      key={filter.id}
                      role="menuitem"
                      title={thqlScopeLabels[filter.scope]}
                      type="button"
                      onClick={() => applyFilter(filter)}
                    >
                      <span>{filter.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {entity === "launchResults" ? null : manageFiltersButton}
        </div>
        {trailingFilters ? <div className="thql-search__trailing">{trailingFilters}</div> : null}
      </div>

      {showValidation ? (
        <div className={`thql-search__validation ${validation.ok ? "ok" : "error"}`} role="status">
          {validation.ok ? (
            <>
              <Check aria-hidden="true" size={14} />
              <span>{searchText.validThqlQuery}</span>
            </>
          ) : (
            <>
              <EyeOff aria-hidden="true" size={14} />
              <span>{validation.error}</span>
            </>
          )}
        </div>
      ) : null}

      {settingsOpen ? (
        <ThqlFilterSettingsDialog
          actorId={actorId}
          entity={entity}
          filters={allFilters}
          serverFilters={serverFilters}
          projectId={projectId}
          query={query}
          onClose={() => setSettingsOpen(false)}
          onChanged={() => setRevision((value) => value + 1)}
        />
      ) : null}
    </section>
  );
}

function ThqlFilterSettingsDialog({
  actorId,
  entity,
  filters,
  serverFilters,
  onChanged,
  onClose,
  projectId,
  query
}: {
  actorId: string;
  entity: ThqlFilterEntity;
  filters: ThqlSavedFilter[];
  serverFilters: ThqlSavedFilter[];
  onChanged: () => void;
  onClose: () => void;
  projectId: string;
  query: string;
}) {
  const [hiddenIds, setHiddenIds] = useState(loadThqlFilterVisibility(actorId).hiddenFilterIds);
  const [newFilterName, setNewFilterName] = useState("");
  const [newFilterQuery, setNewFilterQuery] = useState(query);
  const account = useAccount();
  const allowedScopes = getAllowedThqlFilterScopes(account, projectId);
  const [newFilterScope, setNewFilterScope] = useState<ThqlFilterScope>(
    allowedScopes[0] ?? "personal"
  );
  const dialogRef = useRef<HTMLElement>(null);
  const allowed = allowedScopes.includes(newFilterScope);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocusedElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || dialogRef.current === null) {
        return;
      }

      const focusableElements = getFocusableDialogElements(dialogRef.current);
      const firstElement = focusableElements[0];
      const lastElement = focusableElements.at(-1);
      if (firstElement === undefined || lastElement === undefined) {
        event.preventDefault();
        return;
      }

      const activeElement = document.activeElement;
      if (
        event.shiftKey &&
        (activeElement === firstElement || !dialogRef.current.contains(activeElement))
      ) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocusedElement?.focus();
    };
  }, []);

  const toggleHidden = (id: string) => {
    setHiddenIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };
  const saveVisibility = () => {
    try {
      saveThqlFilterVisibility(actorId, { hiddenFilterIds: hiddenIds });
      onChanged();
      onClose();
    } catch {
      setNotice(searchText.filterSaveError);
    }
  };
  async function mutate(operation: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      await operation();
      onChanged();
    } catch (error) {
      setNotice(toUserErrorMessage(error, searchText.filterSaveError));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const saveCurrentFilter = () => {
    const name = newFilterName.trim();
    const filterQuery = newFilterQuery.trim();
    if (!allowed || name.length === 0 || filterQuery.length === 0) {
      return;
    }
    void mutate(async () => {
      const filter = { entity, name, projectId, query: filterQuery, scope: newFilterScope };
      try {
        await createThqlFilterInApi({ actorId, ...filter });
      } catch (error) {
        if (
          newFilterScope !== "personal" ||
          !(error instanceof UserFacingRequestError) ||
          error.kind !== "network"
        )
          throw error;
        saveThqlFilter(actorId, filter);
        setNotice(searchText.filterLocalOnly);
      }
      setNewFilterName("");
      setNewFilterQuery("");
    });
  };
  const deleteFilter = (filter: ThqlSavedFilter) => {
    if (!canDeleteFilter(filter, actorId, allowedScopes)) return;
    void mutate(async () => {
      if (serverFilters.some((item) => item.id === filter.id)) {
        await deleteThqlFilterFromApi({ actorId, filter, projectId });
      } else {
        deleteThqlFilter(actorId, filter.id);
      }
    });
  };

  return (
    <div className="thql-dialog-backdrop" role="presentation">
      <section
        aria-describedby="thql-filter-dialog-description"
        aria-labelledby="thql-filter-dialog-title"
        aria-modal="true"
        className="thql-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <div className="thql-dialog__heading">
            <h2 id="thql-filter-dialog-title">{searchText.thqlFilters}</h2>
            <p id="thql-filter-dialog-description">{searchText.chooseWhichPresetsShowOr}</p>
          </div>
          <button
            aria-label={searchText.closeFilterSettings}
            className="thql-dialog__close"
            ref={closeButtonRef}
            title={commonText.close}
            type="button"
            onClick={onClose}
          >
            <X aria-hidden="true" size={18} strokeWidth={2.2} />
          </button>
        </header>
        <div className="thql-dialog__body">
          <section className="thql-dialog__section" aria-labelledby="thql-visible-filters-title">
            <div className="thql-dialog__section-heading">
              <h3 id="thql-visible-filters-title">{searchText.showBelowSearch}</h3>
              <span>{searchText.selectedFiltersWillAppearNext}</span>
            </div>
            <div className="thql-dialog__filter-list">
              {filters.map((filter) => (
                <div className="thql-dialog__filter-row" key={filter.id}>
                  <label>
                    <input
                      aria-label={searchText.showFilter(filter.name)}
                      checked={!hiddenIds.includes(filter.id)}
                      type="checkbox"
                      onChange={() => toggleHidden(filter.id)}
                    />
                    <span className="thql-dialog__filter-main">
                      <strong>{filter.name}</strong>
                      <small title={filter.query}>{filter.query}</small>
                    </span>
                  </label>
                  <span className={`thql-dialog__scope thql-dialog__scope--${filter.scope}`}>
                    {thqlScopeLabels[filter.scope]}
                  </span>
                  {canDeleteFilter(filter, actorId, allowedScopes) ? (
                    <button
                      disabled={busy}
                      aria-label={searchText.deleteFilter(filter.name)}
                      className="thql-dialog__delete-filter"
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        deleteFilter(filter);
                      }}
                    >
                      <Trash2 aria-hidden="true" size={16} strokeWidth={2.2} />
                    </button>
                  ) : (
                    <span className="thql-dialog__delete-spacer" aria-hidden="true" />
                  )}
                </div>
              ))}
              {filters.length === 0 ? (
                <p className="thql-dialog__empty">{searchText.noSavedFiltersYet}</p>
              ) : null}
            </div>
          </section>
          <section className="thql-dialog__section" aria-labelledby="thql-create-filter-title">
            <div className="thql-dialog__section-heading">
              <h3 id="thql-create-filter-title">{searchText.createFilter}</h3>
              <span>{searchText.saveQueryOneAvailableVisibility}</span>
            </div>
            <div className="thql-dialog__create-filter">
              <label>
                <span>{commonText.title}</span>
                <input
                  aria-label={searchText.thqlFilterName}
                  disabled={busy}
                  placeholder={searchText.exampleMyCheckoutFailures}
                  value={newFilterName}
                  onChange={(event) => setNewFilterName(event.target.value)}
                />
              </label>
              <label>
                <span>{searchText.level}</span>
                <select
                  aria-label={searchText.thqlFilterVisibility}
                  disabled={busy}
                  value={newFilterScope}
                  onChange={(event) => setNewFilterScope(event.target.value as ThqlFilterScope)}
                >
                  {!allowed && (
                    <option disabled value={newFilterScope}>
                      {thqlScopeLabels[newFilterScope]}
                    </option>
                  )}
                  {allowedScopes.map((scope) => (
                    <option key={scope} value={scope}>
                      {thqlScopeLabels[scope]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="thql-dialog__query-field">
                <span>{searchText.thqlQuery}</span>
                <input
                  aria-label={searchText.filterQueryInThql}
                  placeholder='status in ["failed", "broken"]'
                  value={newFilterQuery}
                  disabled={busy}
                  onChange={(event) => setNewFilterQuery(event.target.value)}
                />
              </label>
              <button
                className="thql-dialog__save-filter"
                disabled={
                  busy ||
                  !allowed ||
                  newFilterName.trim().length === 0 ||
                  newFilterQuery.trim().length === 0
                }
                type="button"
                onClick={saveCurrentFilter}
              >
                <Plus aria-hidden="true" size={15} />
                <span>{commonText.save}</span>
              </button>
            </div>
            {(!allowed || notice) && (
              <p role="alert">{allowed ? notice : searchText.scopeUnavailable}</p>
            )}
          </section>
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            {commonText.cancel}
          </button>
          <button className="primary" type="button" onClick={saveVisibility}>
            {commonText.apply}
          </button>
        </footer>
      </section>
    </div>
  );
}

function getFocusableDialogElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    )
  ).filter((element) => element.getAttribute("aria-hidden") !== "true");
}

export function getAllowedThqlFilterScopes(
  account: Pick<NonNullable<ReturnType<typeof useAccount>>, "user" | "ownedProjectId"> | undefined,
  projectId: string
): ThqlFilterScope[] {
  const scopes: ThqlFilterScope[] = ["personal"];
  if (account?.user.status !== "active") return scopes;
  const isAdmin = account.user.role === "admin";
  if (projectId && (isAdmin || account.ownedProjectId === projectId)) {
    scopes.push("project");
  }
  if (isAdmin) {
    scopes.push("global");
  }
  return scopes;
}

function canDeleteFilter(filter: ThqlSavedFilter, actorId: string, scopes: ThqlFilterScope[]) {
  if (isDefaultThqlFilter(filter.id)) {
    return false;
  }
  if (filter.scope === "personal") {
    return filter.ownerId === actorId;
  }
  return scopes.includes(filter.scope);
}

export function splitVisibleThqlFilters(
  filters: ThqlSavedFilter[],
  activeFilterId: string | undefined
) {
  const activeFilter =
    activeFilterId === undefined
      ? undefined
      : filters.find((filter) => filter.id === activeFilterId);
  const activeFilterIndex =
    activeFilter === undefined ? -1 : filters.findIndex((filter) => filter.id === activeFilter.id);
  if (activeFilter === undefined || activeFilterIndex < visibleFilterLimit) {
    return {
      overflowFilters: filters.slice(visibleFilterLimit),
      pinnedFilters: filters.slice(0, visibleFilterLimit)
    };
  }

  const otherFilters = filters.filter((filter) => filter.id !== activeFilter.id);
  return {
    overflowFilters: otherFilters.slice(visibleFilterLimit - 1),
    pinnedFilters: [activeFilter, ...otherFilters.slice(0, visibleFilterLimit - 1)]
  };
}
