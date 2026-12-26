import { commonText } from "../../i18n/commonText.js";
import { runsText } from "../../i18n/runsText.js";
import { useEffect, useState } from "react";
import { getJson } from "../../apiHttp.js";

export type FrozenCase = {
  id: string;
  description?: string;
  precondition?: string;
  scenario?: string;
  expectedResult?: string;
  manualSteps?: { action: string; expected: string }[];
};

export function useFrozenCases(
  projectId: string,
  id?: string
): { error?: boolean; cases?: Map<string, FrozenCase> } {
  const url = id
    ? "/api/v1/projects/" +
      encodeURIComponent(projectId) +
      "/suite-baselines/" +
      encodeURIComponent(id)
    : undefined;
  const [snapshot, setSnapshot] = useState<{
    url: string;
    error?: boolean;
    cases?: Map<string, FrozenCase>;
  }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void getJson<{ cases: FrozenCase[] }>(url, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setSnapshot({ url, cases: new Map(data.cases.map((item) => [item.id, item])) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshot({ url, error: true });
      });
    return () => controller.abort();
  }, [url]);
  return snapshot && snapshot.url === url ? snapshot : {};
}
export function FrozenScenario({ item }: { item: FrozenCase }) {
  const steps = item.manualSteps ?? [];
  return (
    <details className="runs-log">
      <summary>{runsText.baselineScenario}</summary>
      {item.description && <p>{item.description}</p>}
      {item.precondition && (
        <p>
          <b>{commonText.preconditions}</b> · {item.precondition}
        </p>
      )}
      {steps.length ? (
        <ol>
          {steps.map((step, i) => (
            <li key={i}>
              <p>{step.action}</p>
              {step.expected && (
                <p>
                  <b>{commonText.expectedResult}</b> · {step.expected}
                </p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <>
          <p>{item.scenario || runsText.noStepsDefined}</p>
          {item.expectedResult && (
            <p>
              <b>{commonText.expectedResult}</b> · {item.expectedResult}
            </p>
          )}
        </>
      )}
    </details>
  );
}
