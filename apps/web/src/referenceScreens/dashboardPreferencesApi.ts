import type {
  DashboardPreferences,
  DashboardPreferencesUpdate,
  DashboardWidgetSettings,
  PersonalDashboardWidget
} from "@testhistory/contracts";
import { requestJson } from "../apiHttp.js";
import { getStoredSessionToken } from "../auth.js";
import { UserFacingRequestError } from "../userFacingErrors.js";
import { defaultDashboardWidgets } from "./DashboardReferenceModel.js";
import {
  clearMigratedDashboard,
  isSavedDashboardWidget,
  isWidgetSettings,
  readLegacyDashboard
} from "./DashboardReferenceStorage.js";

export type PreferenceChange =
  | { kind: "setting"; id: string; value: DashboardWidgetSettings | undefined }
  | { kind: "personal"; id: string; value: PersonalDashboardWidget | undefined };

export function applyChange(
  current: DashboardPreferencesUpdate,
  change: PreferenceChange
): DashboardPreferencesUpdate {
  const { revision, settings, widgets } = current;
  if (change.kind === "setting") {
    const next = { ...settings };
    if (change.value) next[change.id] = change.value;
    else delete next[change.id];
    return { revision, settings: next, widgets };
  }
  const next = [...(widgets ?? defaultDashboardWidgets)];
  const index = next.findIndex((item) => item.id === change.id);
  if (change.value) next[index < 0 ? next.length : index] = change.value;
  else if (index >= 0) next.splice(index, 1);
  return { revision, settings, widgets: next };
}

function target(data: DashboardPreferencesUpdate, change: PreferenceChange) {
  return change.kind === "setting"
    ? data.settings[change.id]
    : (data.widgets ?? defaultDashboardWidgets).find((w) => w.id === change.id);
}

function equal(a: unknown, b: unknown): boolean {
  // PostgreSQL jsonb can reorder keys. Column and widget arrays retain their order.
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([key, value]) => Object.hasOwn(b, key) && equal(value, (b as Record<string, unknown>)[key])
    )
  );
}

function conflict(error: unknown) {
  return error instanceof UserFacingRequestError && error.status === 409;
}

export function preferencesClient(projectId: string, userId: string) {
  const url = "/api/v1/projects/" + encodeURIComponent(projectId) + "/dashboard-preferences";
  const session = getStoredSessionToken();
  async function send(signal: AbortSignal, body?: DashboardPreferencesUpdate) {
    signal.throwIfAborted();
    if (getStoredSessionToken() !== session) throw new UserFacingRequestError("http", 401);
    const data = await requestJson<DashboardPreferences>(url, {
      method: body ? "PUT" : "GET",
      signal,
      cache: "no-store",
      ...(body
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        : {})
    });
    signal.throwIfAborted();
    if (
      getStoredSessionToken() !== session ||
      data?.userId !== userId ||
      data.projectId !== projectId ||
      !Number.isSafeInteger(data.revision) ||
      data.revision < 0 ||
      (body && data.revision !== body.revision + 1) ||
      !data.settings ||
      typeof data.settings !== "object" ||
      Array.isArray(data.settings) ||
      !Object.values(data.settings).every(isWidgetSettings) ||
      !(
        data.widgets === null ||
        (Array.isArray(data.widgets) && data.widgets.every(isSavedDashboardWidget))
      )
    ) {
      throw new UserFacingRequestError("invalid-response");
    }
    const { revision, settings, widgets } = data;
    return { revision, settings, widgets };
  }
  async function load(signal: AbortSignal, migrate = true) {
    const data = await send(signal);
    if (data.revision !== 0 || !migrate) return data;
    const legacy = readLegacyDashboard(projectId, userId);
    if (!legacy) return data;
    try {
      const result = await send(signal, legacy);
      clearMigratedDashboard(projectId, userId);
      return result;
    } catch (error) {
      // The first browser that successfully migrates wins.
      if (conflict(error)) return send(signal);
      if (error instanceof UserFacingRequestError && (error.status === 400 || error.status === 413))
        return { ...data, migrationRejected: true };
      throw error;
    }
  }
  async function save(
    current: DashboardPreferencesUpdate,
    change: PreferenceChange,
    signal: AbortSignal
  ) {
    try {
      return { data: await send(signal, applyChange(current, change)), conflict: false };
    } catch (error) {
      if (!conflict(error)) throw error;
      const latest = await send(signal);
      const remote = target(latest, change);
      if (equal(remote, change.value)) return { data: latest, conflict: false };
      if (!equal(remote, target(current, change))) return { data: latest, conflict: true };
      // A different card changed on another device. Preserve its new value.
      return { data: await send(signal, applyChange(latest, change)), conflict: false };
    }
  }
  return { load, save, sameSession: () => session === getStoredSessionToken() };
}
