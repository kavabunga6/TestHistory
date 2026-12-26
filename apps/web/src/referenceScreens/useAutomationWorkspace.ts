import { automationText } from "../i18n/automationText.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadAutomationWorkspace, type AutomationWorkspaceData } from "../automationApi.js";
import { toUserErrorMessage } from "../userFacingErrors.js";

export function useAutomationWorkspace(projectId: string | undefined) {
  const [data, setData] = useState<AutomationWorkspaceData>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = requestSequence.current + 1;
    requestSequence.current = sequence;
    setLoading(true);
    setError(undefined);
    setData((current) => (current?.projectId === projectId ? current : undefined));
    if (projectId === undefined) {
      setError(automationText.selectProjectOpenAutomation);
      setLoading(false);
      return;
    }
    try {
      const loaded = await loadAutomationWorkspace(projectId);
      if (sequence === requestSequence.current) {
        setData(loaded);
      }
    } catch (nextError) {
      if (sequence === requestSequence.current) {
        setError(toUserErrorMessage(nextError, automationText.cannotLoadAutomation));
      }
    } finally {
      if (sequence === requestSequence.current) {
        setLoading(false);
      }
    }
  }, [projectId]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
  }, [refresh]);

  return { data, loading, error, refresh };
}
