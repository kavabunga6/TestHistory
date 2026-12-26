import { storedDefaultTitles } from "./dashboardStorageValues.js";
import type { DashboardPreferencesUpdate, DashboardWidgetSettings } from "@testhistory/contracts";
import type { SavedDashboardWidget } from "./DashboardReferenceModel.js";
import {
  dashboardWidgetStorageKey,
  defaultDashboardWidgets,
  widgetTypes
} from "./DashboardReferenceModel.js";

function widgetStorageKey(scope?: string): string {
  return scope === undefined
    ? dashboardWidgetStorageKey
    : `${dashboardWidgetStorageKey}:${encodeURIComponent(scope)}`;
}

const selectedLaunchKey = "testhistory.dashboard.selectedLaunch";

export function loadSelectedDashboardLaunch(scope?: string): string | undefined {
  if (scope === undefined || typeof window === "undefined") return undefined;
  try {
    return (
      window.sessionStorage.getItem(`${selectedLaunchKey}:${encodeURIComponent(scope)}`) ??
      undefined
    );
  } catch {
    return undefined;
  }
}

export function saveSelectedDashboardLaunch(launchId: string, scope?: string) {
  if (scope === undefined || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${selectedLaunchKey}:${encodeURIComponent(scope)}`, launchId);
  } catch {
    // Selection still works in the current view when storage is disabled.
  }
}

export function loadSavedDashboardWidgets(scope?: string): SavedDashboardWidget[] {
  if (typeof window === "undefined") {
    return defaultDashboardWidgets;
  }

  try {
    const storageKey = widgetStorageKey(scope);
    let rawWidgets = window.localStorage.getItem(storageKey);
    if (rawWidgets === null && scope !== undefined) {
      rawWidgets = window.localStorage.getItem(dashboardWidgetStorageKey);
      if (rawWidgets !== null) {
        window.localStorage.setItem(storageKey, rawWidgets);
        window.localStorage.removeItem(dashboardWidgetStorageKey);
      }
    }
    if (rawWidgets === null) {
      return defaultDashboardWidgets;
    }
    const parsedWidgets: unknown = rawWidgets ? JSON.parse(rawWidgets) : [];

    if (!Array.isArray(parsedWidgets)) {
      return defaultDashboardWidgets;
    }

    return parsedWidgets.filter(isSavedDashboardWidget).map(migrateWidgetTitle);
  } catch {
    return defaultDashboardWidgets;
  }
}

function migrateWidgetTitle(widget: SavedDashboardWidget): SavedDashboardWidget {
  if (
    widget.id === "dashboard-default-pass-rate" &&
    widget.title === storedDefaultTitles.previousPassRate
  )
    return { ...widget, title: storedDefaultTitles.passRate };
  if (
    widget.id === "dashboard-default-slow-tests" &&
    widget.title === storedDefaultTitles.previousSlowTests
  )
    return { ...widget, title: storedDefaultTitles.slowTests };
  return widget;
}

export function saveDashboardWidgets(widgets: SavedDashboardWidget[], scope?: string) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(widgetStorageKey(scope), JSON.stringify(widgets));
  } catch {
    // Widget edits remain usable for this session when storage is disabled.
  }
}

export function isSavedDashboardWidget(value: unknown): value is SavedDashboardWidget {
  if (!value || typeof value !== "object") {
    return false;
  }

  const widget = value as Partial<Record<keyof SavedDashboardWidget, unknown>>;

  return (
    typeof widget.id === "string" &&
    typeof widget.title === "string" &&
    typeof widget.entity === "string" &&
    typeof widget.metric === "string" &&
    typeof widget.groupBy === "string" &&
    typeof widget.thql === "string" &&
    typeof widget.kind === "string" &&
    widgetTypes.some((type) => type.id === widget.kind)
  );
}

export function settingsStorageKey(projectId?: string, scope?: string) {
  return "testhistory.dashboard.settings.v1:" + JSON.stringify([projectId, scope]);
}

export function loadSettings(key: string): DashboardPreferencesUpdate["settings"] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function strings(value: unknown): value is Record<string, string> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

export function isWidgetSettings(value: DashboardWidgetSettings): boolean {
  return (
    !!value &&
    typeof value.title === "string" &&
    typeof value.thql === "string" &&
    Array.isArray(value.columns) &&
    value.columns.every((column) => typeof column === "string") &&
    strings(value.options)
  );
}

// Only the keys belonging to this authenticated user and project can be imported.
// The older unscoped key may have been written by another account on this computer.
export function readLegacyDashboard(
  projectId: string,
  userId: string
): DashboardPreferencesUpdate | undefined {
  const scope = userId + ":" + projectId;
  const settings = Object.fromEntries(
    Object.entries(loadSettings(settingsStorageKey(projectId, scope))).filter(([, v]) =>
      isWidgetSettings(v)
    )
  );
  let widgets: SavedDashboardWidget[] | null = null;
  try {
    const raw = window.localStorage.getItem(widgetStorageKey(scope));
    const data: unknown = raw === null ? null : JSON.parse(raw);
    if (Array.isArray(data) && data.every(isSavedDashboardWidget)) {
      const saved = data.map(migrateWidgetTitle);
      // The former dashboard also wrote the unchanged defaults on first visit.
      if (JSON.stringify(saved) !== JSON.stringify(defaultDashboardWidgets)) widgets = saved;
    }
  } catch {
    // A corrupt local copy must not prevent opening a server dashboard.
  }
  return widgets !== null || Object.keys(settings).length
    ? { revision: 0, settings, widgets }
    : undefined;
}

export function clearMigratedDashboard(projectId: string, userId: string) {
  const scope = userId + ":" + projectId;
  try {
    localStorage.removeItem(settingsStorageKey(projectId, scope));
    localStorage.removeItem(widgetStorageKey(scope));
  } catch {
    // The server revision will prevent repeat migration even if local storage is read-only.
  }
}
