import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, requestJson } from "../apiHttp.js";
import { backupText } from "../i18n/backupText.js";
import { operationsText } from "../i18n/operationsText.js";
import { serverText } from "../i18n/serverText.js";
import { toUserErrorMessage } from "../userFacingErrors.js";

export const operationsBase = "/api/v1/operations/";
export const projectApi = (id: string) => "/api/v1/projects/" + encodeURIComponent(id) + "/";

type View<T> = { url: string; data?: T; error?: string; loading: boolean };

// Poll only after the previous read has settled. A project/filter change must never
// expose an old response or keep a request alive in a hidden workspace.
export function useOperationsRead<T>(
  url: string,
  interval = 0,
  paused = false,
  changeKey?: string
) {
  const [view, setView] = useState<View<T>>();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    if (paused) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active: AbortController | undefined;
    function stop() {
      clearTimeout(timer);
      active?.abort();
      active = undefined;
    }
    function sync() {
      stop();
      if (!document.hidden) void read();
    }
    async function read() {
      const controller = new AbortController();
      active = controller;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
      setView((old) => (old?.url === url ? { ...old, loading: true } : { url, loading: true }));
      try {
        const data = await getJson<T>(url, { signal, cache: "no-store" });
        if (active === controller) setView({ url, data, loading: false });
      } catch (error) {
        if (active === controller)
          setView({
            url,
            error: toUserErrorMessage(error, operationsText.unavailable),
            loading: false
          });
      } finally {
        if (active === controller) {
          active = undefined;
          if (interval) timer = setTimeout(sync, interval);
        }
      }
    }
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [url, interval, revision, paused, changeKey]);
  return { ...(view?.url === url ? view : ({ url, loading: true } as View<T>)), refresh };
}

class OperationConflict extends Error {}
const conflicts: Record<string, string> = {
  backup_required: serverText.backupRequired,
  plan_changed: serverText.planChanged,
  connection_required: operationsText.connectRail,
  backup_unavailable: serverText.setup,
  schedule_changed: backupText.conflict,
  backup_missing: backupText.missing,
  operation_busy: backupText.busy
};
async function handleConflict(response: Response, selected: boolean) {
  if (response.status !== 409) return;
  const body: unknown = await response.json().catch(() => null);
  const code =
    body && typeof body === "object"
      ? "error" in body
        ? body.error
        : "reason" in body
          ? body.reason
          : undefined
      : undefined;
  if (selected && code === "backup_unavailable") throw new OperationConflict(backupText.cannotRead);
  const message =
    typeof code === "string" && Object.hasOwn(conflicts, code)
      ? conflicts[code]
      : operationsText.stale;
  throw new OperationConflict(message);
}

// Never retry a mutation automatically, including after a lost response.
export function useOperationAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    []
  );
  const submit = async <T>(
    url: string,
    body: object,
    onSuccess: (data: T) => void,
    method: "POST" | "PUT" | "DELETE" = "POST"
  ) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setBusy(true);
    try {
      const data = await requestJson<T>(
        url,
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(300000)])
        },
        async (response) => {
          if (url === operationsBase + "backups/schedule") {
            if (response.status === 400) throw new OperationConflict(backupText.invalid);
            if (response.status === 503) throw new OperationConflict(backupText.saveFailed);
          }
          const backupPath = operationsBase + "backups/";
          const selected =
            url.startsWith(backupPath) &&
            (method === "DELETE" || url.slice(backupPath.length).includes("/"));
          await handleConflict(response, selected);
        }
      );
      if (!controller.signal.aborted) onSuccess(data);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof OperationConflict
            ? cause.message
            : method === "DELETE"
              ? backupText.deleteFailed
              : url.startsWith(operationsBase + "retention/apply")
                ? serverText.cleanupUnknown
                : toUserErrorMessage(cause, operationsText.writeFailed)
        );
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  };
  return { busy, error, submit, clear: () => setError("") };
}
