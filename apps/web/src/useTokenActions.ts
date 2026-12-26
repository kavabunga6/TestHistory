import { accountText } from "./i18n/accountText.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { toUserErrorMessage, UserFacingRequestError } from "./userFacingErrors.js";

type Token = { id: string; status: string };
type IssuedSecret = { id: string; value: string };
type TokenMutation<T> =
  | { kind: "create"; submit: () => Promise<{ token: T; secret: string }> }
  | { kind: "revoke"; id: string; submit: () => Promise<T> };

export function updateToken<T extends Token>(items: T[], token: T): T[] {
  return items.some((item) => item.id === token.id)
    ? items.map((item) => (item.id === token.id ? token : item))
    : [token, ...items];
}

// The lock is synchronous. React may not have rendered disabled controls yet.
// A dismissed view must never display a secret from a late POST response.
export function useTokenActions<T extends Token>({
  enabled,
  onChanged,
  onUnconfirmed,
  onBusyChange,
  onUnauthorized
}: {
  enabled: boolean;
  onChanged: (token: T) => void;
  onUnconfirmed: (message: string) => void;
  onBusyChange?: ((busy: boolean) => void) | undefined;
  onUnauthorized?: (() => void) | undefined;
}) {
  const locked = useRef(false);
  const view = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState<IssuedSecret>();

  const dismiss = useCallback(() => {
    view.current++;
    setSecret(undefined);
  }, []);
  useEffect(
    () => () => {
      view.current++;
    },
    []
  );

  async function mutate(action: TokenMutation<T>) {
    if (locked.current || !enabled) return false;
    locked.current = true;
    const generation = view.current;
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    if (action.kind === "create" || secret?.id === action.id) setSecret(undefined);
    try {
      if (action.kind === "create") {
        const { token, secret: value } = await action.submit();
        if (!token?.id || token.status !== "active" || !value) {
          throw new UserFacingRequestError("invalid-response");
        }
        onChanged(token);
        if (view.current === generation) setSecret({ id: token.id, value });
      } else {
        const token = await action.submit();
        if (token?.id !== action.id || token.status !== "revoked") {
          throw new UserFacingRequestError("invalid-response");
        }
        onChanged(token);
      }
      return true;
    } catch (cause) {
      if (cause instanceof UserFacingRequestError && cause.status === 401 && onUnauthorized) {
        onUnauthorized();
      } else if (
        !(cause instanceof UserFacingRequestError) ||
        cause.kind !== "http" ||
        (cause.status ?? 0) >= 500
      ) {
        dismiss();
        onUnconfirmed(
          action.kind === "create"
            ? accountText.serverDidntConfirmOperationRefresh
            : accountText.serverDidntConfirmTokenRevocation
        );
      } else {
        setError(toUserErrorMessage(cause, accountText.couldntUpdateTokenList));
      }
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return { busy, error, setError, secret, dismiss, mutate };
}
