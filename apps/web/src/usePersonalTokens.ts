import { accountText } from "./i18n/accountText.js";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createPersonalToken,
  loadPersonalTokens,
  personalTokenStatus,
  revokePersonalToken,
  type PersonalApiToken
} from "./auth.js";
import { toUserErrorMessage, UserFacingRequestError } from "./userFacingErrors.js";
import { updateToken, useTokenActions } from "./useTokenActions.js";

const changed = "testhistory-personal-tokens-changed";

export function usePersonalTokens({
  onBusyChange,
  onUnauthorized
}: {
  onBusyChange?: ((busy: boolean) => void) | undefined;
  onUnauthorized?: (() => void) | undefined;
} = {}) {
  const [items, setItems] = useState<PersonalApiToken[]>();
  const [loadError, setLoadError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  const sender = useRef(Symbol());
  const pending = useRef(false);
  const refreshAfterWrite = useRef(false);

  const reload = useCallback(() => {
    if (pending.current) {
      refreshAfterWrite.current = true;
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoadError("");
    void loadPersonalTokens(undefined, controller.signal)
      .then((tokens) => {
        if (!controller.signal.aborted) setItems(tokens);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setItems(undefined);
        if (cause instanceof UserFacingRequestError && cause.status === 401 && onUnauthorized) {
          onUnauthorized();
        } else {
          setLoadError(toUserErrorMessage(cause, accountText.couldntLoadTokenList));
        }
      });
  }, [onUnauthorized]);

  function notify() {
    window.dispatchEvent(new CustomEvent(changed, { detail: sender.current }));
  }

  const actions = useTokenActions<PersonalApiToken>({
    enabled: items !== undefined && !loadError,
    onUnauthorized,
    onBusyChange(busy) {
      pending.current = busy;
      if (busy) request.current?.abort();
      onBusyChange?.(busy);
      if (!busy && refreshAfterWrite.current) {
        refreshAfterWrite.current = false;
        reload();
      }
    },
    onChanged(token) {
      setItems((current) => updateToken(current ?? [], token));
      notify();
    },
    onUnconfirmed(message) {
      refreshAfterWrite.current = false;
      setItems(undefined);
      setLoadError(message);
      notify();
    }
  });

  const { dismiss } = actions;
  useEffect(() => {
    if (!actions.secret) return;
    const issued = items?.find((item) => item.id === actions.secret?.id);
    if (!issued || personalTokenStatus(issued) !== "active") dismiss();
  }, [actions.secret, dismiss, items]);
  useEffect(() => {
    function refresh(event: Event) {
      if (event instanceof CustomEvent && event.detail === sender.current) return;
      if (!pending.current) dismiss();
      reload();
    }
    reload();
    window.addEventListener(changed, refresh);
    return () => {
      refreshAfterWrite.current = false;
      request.current?.abort();
      window.removeEventListener(changed, refresh);
    };
  }, [dismiss, reload]);

  function create(input: Parameters<typeof createPersonalToken>[0]) {
    return actions.mutate({ kind: "create", submit: () => createPersonalToken(input) });
  }

  function revoke(id: string) {
    const token = items?.find((item) => item.id === id);
    if (!token || personalTokenStatus(token) !== "active") return Promise.resolve(false);
    return actions.mutate({ kind: "revoke", id, submit: () => revokePersonalToken(id) });
  }

  return {
    items,
    busy: actions.busy,
    error: actions.error,
    setError: actions.setError,
    secret: actions.secret,
    dismiss,
    loadError,
    reload,
    create,
    revoke
  };
}
