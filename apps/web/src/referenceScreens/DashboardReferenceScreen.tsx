import {
  ArrowUpRight,
  BarChart3,
  Bot,
  ChartNoAxesCombined,
  CircleAlert,
  LayoutGrid,
  Plus,
  Trash2,
  X
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { LaunchListItem, TestResult } from "../m1Workspace.js";
import { type DashboardTab, getHashFromRoute } from "../workspaceRouting.js";

import "./DashboardReferenceScreen.css";
import "./DashboardReferenceWidgets.css";
import "./DashboardReferenceDialogs.css";
import "./DashboardReferenceResponsive.css";

import { metricLabel } from "./DashboardReferenceVisuals.js";
import { DashboardDialogShell } from "./DashboardDialogShell.js";
import { useDashboardStorage } from "./useDashboardPreferences.js";
import { WidgetSettingsProvider } from "./WidgetSettings.js";
import { DashboardLaunchSummary } from "./DashboardLaunchSummary.js";
import { ProjectQuality } from "./ProjectQuality.js";
import { AutomationCoverage } from "./AutomationCoverage.js";
import { useFailureWidgets, useLaunchSummary } from "./launchWidgetQueries.js";
import { FailureDashboard } from "./FailureDashboard.js";
import type {
  SavedDashboardWidget,
  WidgetDraft,
  WidgetKind,
  WidgetTypeOption
} from "./DashboardReferenceModel.js";
import { defaultDashboardWidgets, emptyDraft, widgetTypes } from "./DashboardReferenceModel.js";
import { updateWidgetDraft, widgetUnavailableReason } from "./DashboardReferenceQuery.js";
import {
  loadSelectedDashboardLaunch,
  saveSelectedDashboardLaunch
} from "./DashboardReferenceStorage.js";
import { DashboardWidgetGrid } from "./DashboardReferenceWidgets.js";
import { loadLaunchDashboardAggregate } from "./DashboardReferenceAggregateData.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import { useDashboardAggregate } from "./useDashboardAggregate.js";
import { useDashboardLaunchCatalog } from "./useDashboardLaunchCatalog.js";
import "./Dashboards.css";

type DashboardProps = {
  tab?: DashboardTab | undefined;
  launchItems?: LaunchListItem[];
  results?: TestResult[];
  onOpenResult?: ((id: string, launchId: string) => void) | undefined;
  projectId?: string | undefined;
  storageScope?: string | undefined;
  currentUserId?: string | undefined;
};
const tabs = [
  { id: "quality", title: "Качество проекта", Icon: ChartNoAxesCombined },
  { id: "automation", title: "Покрытие АТ", Icon: Bot },
  { id: "failures", title: "Разбор сбоев", Icon: CircleAlert },
  { id: "widgets", title: "Мои виджеты", Icon: LayoutGrid }
] as const;

export function DashboardReferenceScreen(props: DashboardProps = {}) {
  const tab = props.tab ?? (props.projectId ? "quality" : "widgets");
  return (
    <main className="dashboard-reference-screen" aria-label="Дашборды">
      <section className="dashboard-reference-frame" aria-labelledby="dashboard-reference-title">
        <header className="dashboard-reference-head">
          <h1 id="dashboard-reference-title">Дашборды</h1>
          <nav className="boards-nav" aria-label="Дашборды">
            {tabs.map(({ id, title, Icon }) => (
              <a
                key={id}
                href={getHashFromRoute({ mode: "dashboard", dashboardTab: id })}
                aria-current={tab === id ? "page" : undefined}
              >
                <Icon aria-hidden size={16} />
                {title}
              </a>
            ))}
          </nav>
          <a
            className="dashboard-reference-project-link"
            href={getHashFromRoute({ mode: "analytics" })}
          >
            Аналитика <ArrowUpRight aria-hidden="true" size={16} />
          </a>
        </header>
        {props.currentUserId && !props.projectId ? (
          <div className="dashboard-reference-data-state" role="status">
            Выберите проект, чтобы открыть дашборды.
          </div>
        ) : (
          <WidgetSettingsProvider
            key={JSON.stringify([props.projectId, props.currentUserId, props.storageScope, tab])}
            currentUserId={props.currentUserId}
            projectId={props.projectId}
            scope={props.storageScope ?? props.projectId}
          >
            {tab === "automation" && props.projectId ? (
              <AutomationCoverage
                key={props.storageScope ?? props.projectId}
                projectId={props.projectId}
                scope={props.storageScope ?? props.projectId}
              />
            ) : tab === "quality" && props.projectId ? (
              <ProjectQuality projectId={props.projectId} />
            ) : (
              <LaunchDashboard key={tab} {...props} />
            )}
          </WidgetSettingsProvider>
        )}
      </section>
    </main>
  );
}

function LaunchDashboard({
  launchItems = [],
  onOpenResult,
  projectId,
  storageScope,
  tab
}: DashboardProps) {
  const failures = tab === "failures";
  const [composer, setComposer] = useState<{ id: string; editing: boolean } | null>(null);
  const [selectedWidgetKind, setSelectedWidgetKind] = useState<WidgetKind | null>(null);
  const [draft, setDraft] = useState<WidgetDraft>(emptyDraft);
  const [widgetPendingDelete, setWidgetPendingDelete] = useState<SavedDashboardWidget | null>(null);
  const storage = useDashboardStorage();
  const savedWidgets = storage.data?.widgets ?? defaultDashboardWidgets;
  const launchCatalog = useDashboardLaunchCatalog(projectId, launchItems);
  const selectionScope = storageScope ?? projectId;
  const [selectedLaunchId, setSelectedLaunchId] = useState<string | undefined>(() =>
    loadSelectedDashboardLaunch(selectionScope)
  );
  const selectedLaunch =
    launchCatalog.items.find((launch) => launch.id === selectedLaunchId) ?? launchCatalog.items[0];
  const triage = useFailureWidgets(selectedLaunch?.id);
  const { request: summaryRequest } = useLaunchSummary(selectedLaunch?.id);
  const { state: dataState, retry: retryDataLoad } = useDashboardAggregate(
    selectedLaunch?.id,
    failures
      ? triage.requests
      : summaryRequest && savedWidgets.length
        ? [...savedWidgets, summaryRequest]
        : savedWidgets
  );

  const selectedWidgetType = useMemo(
    () => widgetTypes.find((type) => type.id === selectedWidgetKind) ?? null,
    [selectedWidgetKind]
  );

  useEffect(() => {
    setSelectedLaunchId(loadSelectedDashboardLaunch(selectionScope));
  }, [selectionScope]);

  const selectLaunch = (launchId: string) => {
    setSelectedLaunchId(launchId);
    saveSelectedDashboardLaunch(launchId, selectionScope);
  };

  const openComposer = () => {
    setDraft(emptyDraft);
    // Keep the same ID when a write succeeds but its acknowledgement is lost.
    const id = "dashboard-widget-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
    setComposer({ id, editing: false });
    setSelectedWidgetKind(null);
  };

  const openEditor = (widget: SavedDashboardWidget) => {
    setDraft(
      updateWidgetDraft(
        {
          entity: widget.entity,
          groupBy: widget.groupBy,
          metric: widget.metric,
          thql: widget.thql,
          title: widget.title
        },
        {}
      )
    );
    setComposer({ id: widget.id, editing: true });
    setSelectedWidgetKind(widget.kind);
  };

  const closeComposer = () => {
    setComposer(null);
    setSelectedWidgetKind(null);
  };

  const selectWidgetType = (type: WidgetTypeOption) => {
    setSelectedWidgetKind(type.id);
    setDraft((current) => ({
      ...current,
      groupBy: emptyDraft.groupBy,
      metric: metricLabel(type.defaultMetric),
      title: type.title,
      thql: type.thqlTemplate
    }));
  };

  const saveWidget = async () => {
    if (!composer || !selectedWidgetType) {
      return;
    }

    const title = draft.title.trim();
    const thql = draft.thql.trim();

    if (
      title.length === 0 ||
      thql.length === 0 ||
      widgetUnavailableReason({ ...draft, kind: selectedWidgetType.id })
    ) {
      return;
    }

    const widget: SavedDashboardWidget = {
      ...draft,
      id: composer.id,
      kind: selectedWidgetType.id,
      title,
      thql
    };

    if (await storage.commit({ kind: "personal", id: widget.id, value: widget })) closeComposer();
  };

  const deleteWidget = (widgetId: string) => {
    const widget = savedWidgets.find((item) => item.id === widgetId);
    if (!widget) {
      return;
    }
    setWidgetPendingDelete(widget);
  };

  const cancelWidgetDelete = () => {
    setWidgetPendingDelete(null);
  };

  const confirmWidgetDelete = async () => {
    if (!widgetPendingDelete) {
      return;
    }
    if (await storage.commit({ kind: "personal", id: widgetPendingDelete.id, value: undefined }))
      setWidgetPendingDelete(null);
  };

  return (
    <>
      <div className="dashboard-reference-head-actions">
        <h2>
          {failures ? "Сбои запуска" : "Мои виджеты"}{" "}
          <span className="dashboard-reference-scope">Один запуск</span>
        </h2>
        <div className="dashboard-reference-launch-control">
          <label className="dashboard-reference-launch-picker">
            <span>Выбранный запуск</span>
            <select
              disabled={launchCatalog.items.length === 0}
              onChange={(event) => selectLaunch(event.target.value)}
              title={selectedLaunch?.name}
              value={selectedLaunch?.id ?? ""}
            >
              {launchCatalog.items.length === 0 ? (
                <option value="">
                  {launchCatalog.status === "loading"
                    ? "Загружаем запуски…"
                    : launchCatalog.status === "error"
                      ? "Список недоступен"
                      : "Нет запусков"}
                </option>
              ) : null}
              {launchCatalog.items.map((launch) => (
                <option key={launch.id} value={launch.id}>
                  {launch.name}
                </option>
              ))}
            </select>
          </label>
          {launchCatalog.status !== "ready" || launchCatalog.hasMore ? (
            <div
              className={`dashboard-reference-launch-catalog${launchCatalog.status === "error" ? " is-error" : ""}`}
              role={launchCatalog.status === "error" ? "alert" : "status"}
            >
              <span>
                {launchCatalog.status === "loading"
                  ? "Загружаем список запусков…"
                  : launchCatalog.status === "loading-more"
                    ? "Загружаем более ранние запуски…"
                    : launchCatalog.status === "error"
                      ? launchCatalog.items.length > 0
                        ? "Остальные запуски не загрузились"
                        : "Список запусков не загрузился"
                      : `${Math.min(launchCatalog.items.length, launchCatalog.total ?? launchCatalog.items.length)} из ${launchCatalog.total ?? launchCatalog.items.length} запусков`}
              </span>
              {launchCatalog.status === "error" ? (
                <button onClick={launchCatalog.retry} type="button">
                  Повторить
                </button>
              ) : launchCatalog.hasMore ? (
                <button
                  disabled={launchCatalog.status === "loading-more"}
                  onClick={() => void launchCatalog.loadMore()}
                  type="button"
                >
                  Показать более ранние
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {!failures && (
          <button
            className="dashboard-reference-primary-button"
            onClick={openComposer}
            type="button"
          >
            <Plus aria-hidden="true" size={17} />
            Добавить виджет
          </button>
        )}
      </div>
      {failures || savedWidgets.length > 0 ? (
        <DashboardDataContent
          triage={failures ? triage : undefined}
          catalogStatus={launchCatalog.status}
          dataState={dataState}
          launch={selectedLaunch}
          onRetryCatalog={launchCatalog.retry}
          onRetry={retryDataLoad}
          onDelete={deleteWidget}
          onEdit={openEditor}
          onOpenResult={onOpenResult}
          widgets={failures ? triage.requests : savedWidgets}
        />
      ) : (
        <section className="dashboard-reference-empty-state" aria-label="Пустой дашборд">
          <div className="dashboard-reference-empty-icon">
            <BarChart3 aria-hidden="true" size={36} />
          </div>
          <h2>Виджетов пока нет</h2>
          <p>Добавьте показатели по результатам выбранного запуска.</p>
          <button
            className="dashboard-reference-secondary-button"
            onClick={openComposer}
            type="button"
          >
            <Plus aria-hidden="true" size={16} />
            Добавить первый виджет
          </button>
        </section>
      )}
      {composer ? (
        <DashboardWidgetComposerDialog
          launchId={selectedLaunch?.id}
          draft={draft}
          isEditing={composer.editing}
          onBack={() => setSelectedWidgetKind(null)}
          onClose={closeComposer}
          onDraftChange={setDraft}
          onSave={saveWidget}
          onSelect={selectWidgetType}
          selectedWidgetType={selectedWidgetType}
        />
      ) : null}

      {widgetPendingDelete ? (
        <DashboardDeleteWidgetDialog
          onCancel={cancelWidgetDelete}
          onConfirm={confirmWidgetDelete}
          widget={widgetPendingDelete}
        />
      ) : null}
    </>
  );
}

function DashboardDataContent({
  triage,
  catalogStatus,
  dataState,
  launch,
  onRetry,
  onRetryCatalog,
  onDelete,
  onEdit,
  onOpenResult,
  widgets
}: {
  triage: ReturnType<typeof useFailureWidgets> | undefined;
  catalogStatus: ReturnType<typeof useDashboardLaunchCatalog>["status"];
  dataState: ReturnType<typeof useDashboardAggregate>["state"];
  launch?: LaunchListItem | undefined;
  onRetry: () => void;
  onRetryCatalog: () => void;
  onDelete: (widgetId: string) => void;
  onEdit: (widget: SavedDashboardWidget) => void;
  onOpenResult?: ((id: string, launchId: string) => void) | undefined;
  widgets: SavedDashboardWidget[];
}) {
  if (dataState.status === "empty") {
    if (catalogStatus === "loading") {
      return (
        <div className="dashboard-reference-data-state" role="status">
          <strong>Загружаем список запусков</strong>
          <span>Виджеты появятся после выбора доступного запуска.</span>
        </div>
      );
    }
    if (catalogStatus === "error") {
      return (
        <div className="dashboard-reference-data-state is-error" role="alert">
          <strong>Не удалось загрузить запуски</strong>
          <span>Повторите загрузку, чтобы выбрать запуск для виджетов.</span>
          <button
            className="dashboard-reference-secondary-button"
            onClick={onRetryCatalog}
            type="button"
          >
            Повторить загрузку
          </button>
        </div>
      );
    }
    return (
      <div className="dashboard-reference-data-state" role="status">
        <strong>Пока нет запусков</strong>
        <span>После создания запуска здесь можно будет выбрать его и посмотреть показатели.</span>
      </div>
    );
  }

  if (dataState.status === "loading") {
    return (
      <>
        <div aria-live="polite" className="dashboard-reference-data-state" role="status">
          <strong>Расчёт показателей запуска</strong>
          <span>Собираем данные для виджетов по всем результатам…</span>
        </div>
        <section className="dashboard-reference-widget-grid" aria-label="Загрузка виджетов">
          {widgets.map((widget) => (
            <article className="dashboard-reference-widget-card is-loading" key={widget.id}>
              <header>
                <div>
                  <strong>{widget.title}</strong>
                  <small>THQL · ожидание данных</small>
                </div>
              </header>
              <span className="dashboard-reference-widget-placeholder" aria-hidden="true" />
            </article>
          ))}
        </section>
      </>
    );
  }

  if (dataState.status === "error") {
    return (
      <div className="dashboard-reference-data-state is-error" role="alert">
        <strong>Не удалось рассчитать показатели запуска</strong>
        {triage && (
          <div className="board-recover">
            {triage.settings.map((c, i) => (
              <span key={i}>
                {c.title}
                {c.settings}
              </span>
            ))}
          </div>
        )}
        <span>Проверьте доступность сервера и повторите запрос.</span>
        <button className="dashboard-reference-secondary-button" onClick={onRetry} type="button">
          Повторить загрузку
        </button>
      </div>
    );
  }

  const { aggregate } = dataState;
  if (triage)
    return (
      <FailureDashboard
        configs={triage.settings}
        aggregate={aggregate}
        launch={launch}
        onRefresh={onRetry}
      />
    );
  return (
    <>
      <DashboardLaunchSummary aggregate={aggregate} launch={launch} onRefresh={onRetry} />
      {aggregate.totalResults === 0 ? (
        <div className="dashboard-reference-zero-results" role="status">
          <strong>В этом запуске пока нет результатов</strong>
          <span>
            После загрузки результатов виджеты покажут показатели. Их можно настроить уже сейчас.
          </span>
        </div>
      ) : null}
      <div className="dashboard-reference-widgets-heading">
        <h2>Виджеты</h2>
        <span>{widgets.length}</span>
      </div>
      <DashboardWidgetGrid
        aggregate={aggregate}
        onDelete={onDelete}
        onEdit={onEdit}
        onOpenResult={onOpenResult}
        widgets={widgets}
      />
    </>
  );
}

function DashboardWidgetComposerDialog({
  launchId,
  draft,
  isEditing,
  onBack,
  onClose,
  onDraftChange,
  onSave,
  onSelect,
  selectedWidgetType
}: {
  draft: WidgetDraft;
  launchId?: string | undefined;
  isEditing: boolean;
  onBack: () => void;
  onClose: () => void;
  onDraftChange: (draft: WidgetDraft) => void;
  onSave: () => void;
  onSelect: (type: WidgetTypeOption) => void;
  selectedWidgetType: WidgetTypeOption | null;
}) {
  const eyebrow = isEditing ? "Редактирование" : selectedWidgetType ? "Шаг 2 из 2" : "Шаг 1 из 2";
  const title = isEditing
    ? "Редактировать виджет"
    : selectedWidgetType
      ? "Настроить виджет"
      : "Выберите тип виджета";

  return (
    <DashboardDialogShell labelledBy="dashboard-reference-composer-title" onClose={onClose}>
      <header className="dashboard-reference-modal-head">
        <div>
          <span>{eyebrow}</span>
          <h2 id="dashboard-reference-composer-title">{title}</h2>
        </div>
        <button aria-label="Закрыть диалог виджета" onClick={onClose} type="button">
          <X aria-hidden="true" size={18} />
        </button>
      </header>

      {selectedWidgetType ? (
        <WidgetThqlForm
          launchId={launchId}
          draft={draft}
          isEditing={isEditing}
          onBack={onBack}
          onCancel={onClose}
          onDraftChange={onDraftChange}
          onSave={onSave}
          selectedWidgetType={selectedWidgetType}
        />
      ) : (
        <>
          <div className="dashboard-reference-modal-body dashboard-reference-picker-body">
            <WidgetTypePicker onSelect={onSelect} />
          </div>
          <footer className="dashboard-reference-modal-footer">
            <button
              className="dashboard-reference-secondary-button"
              onClick={onClose}
              type="button"
            >
              Отмена
            </button>
          </footer>
        </>
      )}
    </DashboardDialogShell>
  );
}

function DashboardDeleteWidgetDialog({
  onCancel,
  onConfirm,
  widget
}: {
  onCancel: () => void;
  onConfirm: () => void;
  widget: SavedDashboardWidget;
}) {
  return (
    <DashboardDialogShell
      className="dashboard-reference-delete-dialog"
      describedBy="dashboard-reference-delete-description"
      labelledBy="dashboard-reference-delete-title"
      onClose={onCancel}
    >
      <header className="dashboard-reference-modal-head">
        <div>
          <span>Подтверждение</span>
          <h2 id="dashboard-reference-delete-title">Удалить виджет</h2>
        </div>
        <button aria-label="Закрыть диалог удаления виджета" onClick={onCancel} type="button">
          <X aria-hidden="true" size={18} />
        </button>
      </header>
      <div className="dashboard-reference-modal-body dashboard-reference-delete-body">
        <strong>{widget.title}</strong>
        <p id="dashboard-reference-delete-description">
          Виджет будет убран с дашборда. Данные результатов и настройки проекта не изменятся.
        </p>
      </div>
      <footer className="dashboard-reference-modal-footer">
        <button
          className="dashboard-reference-secondary-button"
          data-dialog-initial-focus="true"
          onClick={onCancel}
          type="button"
        >
          Отмена
        </button>
        <button className="dashboard-reference-danger-button" onClick={onConfirm} type="button">
          <Trash2 aria-hidden="true" size={15} />
          Удалить
        </button>
      </footer>
    </DashboardDialogShell>
  );
}

function WidgetTypePicker({ onSelect }: { onSelect: (type: WidgetTypeOption) => void }) {
  return (
    <div className="dashboard-reference-type-grid" aria-label="Типы виджетов">
      {widgetTypes
        .filter((type) => type.id !== "line")
        .map((type) => {
          const Icon = type.icon;

          return (
            <button
              className="dashboard-reference-type-card"
              data-dialog-initial-focus={type === widgetTypes[0] ? "true" : undefined}
              key={type.id}
              onClick={() => onSelect(type)}
              type="button"
            >
              <span>
                <Icon aria-hidden="true" size={22} />
              </span>
              <strong>{type.title}</strong>
              <small>{type.description}</small>
            </button>
          );
        })}
    </div>
  );
}

function WidgetThqlForm({
  launchId,
  draft,
  isEditing,
  onBack,
  onCancel,
  onDraftChange,
  onSave,
  selectedWidgetType
}: {
  draft: WidgetDraft;
  launchId?: string | undefined;
  isEditing: boolean;
  onBack: () => void;
  onCancel: () => void;
  onDraftChange: (draft: WidgetDraft) => void;
  onSave: () => void;
  selectedWidgetType: WidgetTypeOption;
}) {
  const Icon = selectedWidgetType.icon;
  const storage = useDashboardStorage();
  const queryError = widgetUnavailableReason({ ...draft, kind: selectedWidgetType.id });
  const [check, setCheck] = useState<{ status: "pending" | "ok" | "error"; message: string }>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const pending = check?.status === "pending";
  const validQuery = draft.thql.trim().length > 0 && draft.thql.length <= 2000 && !queryError;
  const canSave = draft.title.trim().length > 0 && validQuery && !pending;
  const validate = async (save: boolean) => {
    if (!validQuery || pending || (save && !canSave) || !storage.checkSession()) return;
    if (save && (!launchId || check?.status === "ok")) {
      onSave();
      return;
    }
    if (!launchId) return;
    const controller = new AbortController();
    request.current = controller;
    setCheck({ status: "pending", message: "Проверяем запрос…" });
    try {
      const result = await loadLaunchDashboardAggregate(
        launchId,
        [{ ...draft, id: "widget-preview", kind: selectedWidgetType.id }],
        controller.signal
      );
      if (controller.signal.aborted) return;
      const preview = result.widgets[0];
      if (preview?.status !== "ready") {
        setCheck({ status: "error", message: preview?.reason ?? "Проверьте синтаксис THQL." });
        return;
      }
      setCheck({
        status: "ok",
        message: "Результатов по запросу · " + preview.filteredCount.toLocaleString("ru-RU")
      });
      if (save) onSave();
    } catch (error) {
      if (!controller.signal.aborted)
        setCheck({
          status: "error",
          message: toUserErrorMessage(error, "Не удалось проверить запрос.")
        });
    }
  };
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [selectedWidgetType.id]);

  const updateDraft = (patch: Partial<WidgetDraft>) => {
    request.current?.abort();
    setCheck(undefined);
    onDraftChange(updateWidgetDraft(draft, patch));
  };

  return (
    <form
      className="dashboard-reference-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void validate(true);
      }}
    >
      <div className="dashboard-reference-modal-body dashboard-reference-composer-grid">
        <aside className="dashboard-reference-selected-type">
          <span>
            <Icon aria-hidden="true" size={24} />
          </span>
          <strong>{selectedWidgetType.title}</strong>
          <p>{selectedWidgetType.description}</p>
        </aside>

        <div className="dashboard-reference-form">
          <label className="dashboard-reference-field">
            <span>Название</span>
            <input
              data-dialog-initial-focus="true"
              onChange={(event) => updateDraft({ title: event.target.value })}
              maxLength={200}
              placeholder="Например: Падения по компонентам"
              ref={titleInputRef}
              type="text"
              value={draft.title}
            />
          </label>

          <div className="dashboard-reference-form-row">
            <label className="dashboard-reference-field">
              <span>Сущность</span>
              <select
                onChange={(event) => updateDraft({ entity: event.target.value })}
                value={draft.entity}
              >
                <option>Результаты тестов</option>
                {draft.entity !== "Результаты тестов" ? (
                  <option disabled>{draft.entity}</option>
                ) : null}
              </select>
            </label>

            {selectedWidgetType.id === "metric" ? (
              <label className="dashboard-reference-field">
                <span>Метрика</span>
                <select
                  onChange={(event) => updateDraft({ metric: event.target.value })}
                  value={draft.metric}
                >
                  <option>Количество</option>
                  <option>Доля успешных</option>
                  <option>Средняя длительность</option>
                  {draft.metric === "Количество ретраев" ? (
                    <option disabled>Количество ретраев</option>
                  ) : null}
                </select>
              </label>
            ) : selectedWidgetType.id === "bar" || selectedWidgetType.id === "donut" ? (
              <label className="dashboard-reference-field">
                <span>Группировка</span>
                <input
                  onChange={(event) => updateDraft({ groupBy: event.target.value })}
                  maxLength={120}
                  placeholder="status, tag, owner, custom.Priority"
                  list="dashboard-group-fields"
                  type="text"
                  value={draft.groupBy}
                />
                <datalist id="dashboard-group-fields">
                  {["status", "tag", "owner", "severity", "layer", "suite"].map((field) => (
                    <option key={field} value={field} />
                  ))}
                </datalist>
              </label>
            ) : (
              <label className="dashboard-reference-field">
                <span>Область данных</span>
                <input aria-readonly="true" readOnly type="text" value="Весь выбранный запуск" />
              </label>
            )}
          </div>

          <label className="dashboard-reference-field dashboard-reference-field--thql">
            <span>THQL</span>
            <textarea
              maxLength={2000}
              onChange={(event) => updateDraft({ thql: event.target.value })}
              spellCheck={false}
              value={draft.thql}
            />
          </label>
          {launchId && (
            <div className="board-edit-actions">
              <button
                type="button"
                className="dashboard-reference-secondary-button"
                disabled={!validQuery || pending}
                onClick={() => void validate(false)}
              >
                Проверить запрос
              </button>
              {check && (
                <span role={check.status === "error" ? "alert" : "status"}>{check.message}</span>
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="dashboard-reference-modal-footer dashboard-reference-composer-footer">
        <button className="dashboard-reference-secondary-button" onClick={onBack} type="button">
          Назад к типам
        </button>
        <span
          className="dashboard-reference-form-hint"
          id="dashboard-reference-form-hint"
          role="status"
        >
          {queryError ??
            (draft.thql.length > 2000
              ? "Запрос длиннее 2 000 символов"
              : canSave || pending
                ? ""
                : "Заполните название и THQL")}
        </span>
        <div className="dashboard-reference-footer-actions">
          <button className="dashboard-reference-secondary-button" onClick={onCancel} type="button">
            Отмена
          </button>
          <button
            aria-describedby="dashboard-reference-form-hint"
            className="dashboard-reference-primary-button"
            disabled={!canSave}
            type="submit"
          >
            {isEditing ? "Сохранить изменения" : "Сохранить виджет"}
          </button>
        </div>
      </footer>
    </form>
  );
}
