import { automationText } from "../i18n/automationText.js";
import { useRef, useState } from "react";
import { toUserErrorMessage } from "../userFacingErrors.js";

export function useAutomationFormSubmit() {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (action: () => Promise<void>) => {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (nextError) {
      setError(toUserErrorMessage(nextError, automationText.cannotSaveChangesTryAgain));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return { busy, error, submit };
}
