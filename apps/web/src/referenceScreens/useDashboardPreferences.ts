import type { DashboardPreferencesUpdate } from "@testhistory/contracts";
import { useCallback, createContext, useContext, useEffect, useRef, useState } from "react";
import { toUserErrorMessage, UserFacingRequestError } from "../userFacingErrors.js";
import {
  applyChange,
  preferencesClient,
  type PreferenceChange
} from "./dashboardPreferencesApi.js";
import {
  loadSavedDashboardWidgets,
  loadSettings,
  saveDashboardWidgets,
  settingsStorageKey
} from "./DashboardReferenceStorage.js";

export function useDashboardPreferences(projectId?: string, userId?: string, scope?: string) {
  // The provider is keyed by account and project. Only standalone views lack a signed-in user.
  const [client] = useState(() =>
    projectId && userId ? preferencesClient(projectId, userId) : undefined
  );
  const key = settingsStorageKey(projectId, scope);
  const [data, setData] = useState<
    (DashboardPreferencesUpdate & { migrationRejected?: boolean }) | undefined
  >(() =>
    client
      ? undefined
      : {
          revision: 0,
          settings: loadSettings(key),
          widgets: loadSavedDashboardWidgets(scope)
        }
  );
  const [attempt, retry] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const modalOpen = useRef(false);
  const registerDialog = useCallback(() => {
    modalOpen.current = true;
    return () => {
      modalOpen.current = false;
      setSaveError("");
    };
  }, []);
  const [saving, setSaving] = useState(false);
  const write = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoadError("");
    queueMicrotask(() => {
      if (signal.aborted) return;
      void client
        .load(signal)
        .then((response) => {
          if (!signal.aborted) setData(response);
        })
        .catch((error: unknown) => {
          if (!signal.aborted)
            setLoadError(toUserErrorMessage(error, "Не удалось загрузить настройки."));
        });
    });
    return () => {
      controller.abort();
      write.current?.abort();
    };
  }, [client, attempt]);
  useEffect(() => {
    if (!client || !data) return;
    const controller = new AbortController();
    const { signal } = controller;
    const changedAccount = () => {
      if (client.sameSession()) return;
      controller.abort();
      write.current?.abort();
      setLoadError("Сеанс изменился. Обновите страницу для входа в аккаунт.");
      setData(undefined);
    };
    const refresh = async () => {
      if (document.visibilityState !== "visible" || modalOpen.current || write.current) return;
      changedAccount();
      if (signal.aborted) return;
      try {
        const latest = await client.load(signal, false);
        if (
          !signal.aborted &&
          !modalOpen.current &&
          !write.current &&
          latest.revision > data.revision
        )
          setData(latest);
      } catch {
        // Keep the last confirmed layout while offline. Writes still require its revision.
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("storage", changedAccount);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("storage", changedAccount);
    };
  }, [client, data]);
  function checkSession() {
    if (!client || client.sameSession()) return true;
    setSaveError("Сеанс изменился. Обновите страницу и войдите в свой аккаунт.");
    return false;
  }
  async function commit(change: PreferenceChange) {
    if (!data || write.current) return false;
    const controller = new AbortController();
    write.current = controller;
    setSaveError("");
    setSaving(true);
    try {
      if (!client) {
        const next = applyChange(data, change);
        if (change.kind === "setting") localStorage.setItem(key, JSON.stringify(next.settings));
        else if (next.widgets) saveDashboardWidgets(next.widgets, scope);
        setData(next);
        return true;
      }
      const result = await client.save(data, change, controller.signal);
      if (controller.signal.aborted) return false;
      setData(result.data);
      if (result.conflict) {
        setSaveError(
          "Этот виджет изменён на другом устройстве. Повторите действие, чтобы применить свою версию, или нажмите «Отмена», чтобы оставить серверную."
        );
        return false;
      }
      return true;
    } catch (error) {
      if (!controller.signal.aborted)
        setSaveError(
          error instanceof UserFacingRequestError && error.status === 400
            ? "Сервер отклонил настройки виджета. Проверьте параметры и количество виджетов."
            : toUserErrorMessage(error, "Не удалось сохранить настройки. Повторите попытку.")
        );
      return false;
    } finally {
      write.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  return {
    data,
    loadError,
    retry: () => {
      if (client && !client.sameSession()) window.location.reload();
      else retry((value) => value + 1);
    },
    commit,
    saving,
    saveError,
    registerDialog,
    checkSession
  };
}

export const DashboardStorage = createContext<ReturnType<typeof useDashboardPreferences> | null>(
  null
);
export function useDashboardStorage() {
  const storage = useContext(DashboardStorage);
  if (!storage) throw new Error("Missing dashboard storage");
  return storage;
}
