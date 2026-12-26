import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { useEffect, useState } from "react";
import { UserFacingRequestError, toUserErrorMessage } from "./userFacingErrors.js";

export function useAccountList<T>(load: () => Promise<T[]>, onUnauthorized: () => void) {
  const [items, setItems] = useState<T[]>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void load()
      .then((list) => {
        if (active) setItems(list);
      })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof UserFacingRequestError && cause.status === 401) onUnauthorized();
        else setError(toUserErrorMessage(cause, accountText.cannotLoadList));
      });
    return () => {
      active = false;
    };
  }, [load, onUnauthorized, attempt]);
  const placeholder = error ? (
    <>
      <p role="alert" className="account-error">
        {error}
      </p>
      <div>
        <button
          className="account-button"
          type="button"
          onClick={() => {
            setError("");
            setAttempt(attempt + 1);
          }}
        >
          {commonText.refreshList}
        </button>
      </div>
    </>
  ) : (
    <p role="status" className="account-note">
      {commonText.loadingProgress}
    </p>
  );
  return { items, setItems, placeholder };
}
