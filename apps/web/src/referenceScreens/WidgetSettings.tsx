import type { DashboardWidgetSettings } from "@testhistory/contracts";
import { DashboardStorage, useDashboardPreferences } from "./useDashboardPreferences.js";
import { SlidersHorizontal } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { WidgetSettingsDialog } from "./WidgetSettingsDialog.js";
import "./WidgetSettings.css";

export type BoardWidget = {
  id: string;
  title: string;
  source: "results" | "cases" | "launch";
  launchId?: string | undefined;
  defaultThql?: string;
  includeMutedByDefault?: boolean;
  customTitle?: (draft: WidgetDraft) => string;
  options?: Array<{ key: string; label: string; choices: [string, string][]; initial: string }>;
  columns?: Array<{ key: string; label: string }>;
};
export type WidgetDraft = DashboardWidgetSettings;
export type BoardWidgetConfig = {
  title: string;
  thql: string;
  value: (key: string) => string;
  shown: (key: string) => boolean;
  settings: ReactNode;
};

type Preferences = Record<string, WidgetDraft>;
const Settings = createContext<{ values: Preferences; open: (spec: BoardWidget) => void }>({
  values: {},
  open: () => {}
});

export function widgetDraft(spec: BoardWidget, saved?: WidgetDraft): WidgetDraft {
  const columns = spec.columns?.map(({ key }) => key) ?? [];
  const enabled = columns.filter(
    (key) => Array.isArray(saved?.columns) && saved.columns.includes(key)
  );
  return {
    title:
      typeof saved?.title === "string" && saved.title.trim()
        ? saved.title.trim().slice(0, 120)
        : spec.title,
    thql: typeof saved?.thql === "string" ? saved.thql : (spec.defaultThql ?? ""),
    options: Object.fromEntries(
      (spec.options ?? []).map((option) => {
        const stored = saved?.options?.[option.key];
        return [
          option.key,
          option.choices.find(([value]) => value === stored)?.[0] ?? option.initial
        ];
      })
    ),
    columns: enabled.length ? enabled : columns
  };
}

export function WidgetSettingsProvider({
  projectId,
  currentUserId,
  scope,
  children
}: {
  projectId?: string | undefined;
  currentUserId?: string | undefined;
  scope?: string | undefined;
  children: ReactNode;
}) {
  const storage = useDashboardPreferences(projectId, currentUserId, scope);
  const [editing, open] = useState<BoardWidget>();
  if (!storage.data) {
    return storage.loadError ? (
      <div role="alert" className="dashboard-reference-data-state is-error">
        <span>Не удалось загрузить настройки дашборда. {storage.loadError}</span>
        <button
          type="button"
          className="dashboard-reference-secondary-button"
          onClick={storage.retry}
        >
          Повторить
        </button>
      </div>
    ) : (
      <div role="status" className="dashboard-reference-data-state">
        Загружаем настройки дашборда…
      </div>
    );
  }
  const values = storage.data.settings;
  async function save(draft: WidgetDraft) {
    if (!editing) return;
    const normalized = widgetDraft(editing, draft);
    const reset = JSON.stringify(normalized) === JSON.stringify(widgetDraft(editing));
    if (
      await storage.commit({
        kind: "setting",
        id: editing.id,
        value: reset ? undefined : normalized
      })
    )
      open(undefined);
  }
  return (
    <DashboardStorage.Provider value={storage}>
      <Settings.Provider value={{ values, open }}>
        {storage.data.migrationRejected && (
          <div className="dashboard-sync-error" role="alert">
            Не удалось перенести старые настройки. Копия осталась в браузере. Можно настроить
            виджеты заново.
          </div>
        )}
        {children}
        {editing && (
          <WidgetSettingsDialog
            spec={editing}
            projectId={projectId}
            initial={widgetDraft(editing, values[editing.id])}
            defaults={widgetDraft(editing)}
            onSave={save}
            onClose={() => open(undefined)}
          />
        )}
      </Settings.Provider>
    </DashboardStorage.Provider>
  );
}

export function useBoardWidgets(specs: BoardWidget[]): BoardWidgetConfig[] {
  const { values, open } = useContext(Settings);
  return specs.map((spec) => {
    const draft = widgetDraft(spec, values[spec.id]);
    const changed = !!values[spec.id];
    return {
      title: draft.title,
      thql: draft.thql,
      value: (key) => draft.options[key] ?? "",
      shown: (key) => draft.columns.includes(key),
      settings: (
        <button
          type="button"
          className="board-widget-settings"
          data-custom={changed}
          aria-label={"Настроить виджет «" + draft.title + "»"}
          title={
            changed
              ? "Изменить настройки · " + (draft.thql || draft.title)
              : "Настроить виджет и запрос"
          }
          onClick={() => open(spec)}
        >
          <SlidersHorizontal size={15} aria-hidden />
        </button>
      )
    };
  });
}
export function useBoardWidget(spec: BoardWidget) {
  return useBoardWidgets([spec])[0]!;
}
