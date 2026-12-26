import { commonText } from "../../i18n/commonText.js";
import { runsText } from "../../i18n/runsText.js";
import { useState, useEffect } from "react";
import { Check } from "lucide-react";
import { toUserErrorMessage } from "../../userFacingErrors.js";
import { previewCases, type Preview, type Selector } from "./runApi.js";

export function useRunCaseSelection(
  projectId: string,
  selector: Selector,
  valid: boolean,
  fixed: boolean
) {
  const [preview, setPreview] = useState<{ key: string; data?: Preview; error?: string }>();
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const key = JSON.stringify(selector);

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void previewCases(projectId, JSON.parse(key) as Selector, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setPreview({ key, data });
        })
        .catch((e) => {
          if (!controller.signal.aborted)
            setPreview({
              key,
              error: toUserErrorMessage(e, runsText.cannotEvaluateConditionsCheckThql)
            });
        });
    }, 260);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, key, valid]);

  const current = valid && preview?.key === key ? preview : undefined;
  const items = current?.data?.items ?? [];
  const selected = fixed ? items.filter((x) => !excluded.has(x.id)) : items;
  return { valid, fixed, current, items, selected, excluded, setExcluded };
}

export function RunCasePreview({
  selection,
  tooLong,
  requiredItems,
  renameOnly,
  originalCount
}: {
  selection: ReturnType<typeof useRunCaseSelection>;
  tooLong: boolean;
  requiredItems: boolean;
  renameOnly: boolean;
  originalCount: number | undefined;
}) {
  const { valid, fixed, current, items, selected, excluded, setExcluded } = selection;
  const [find, setFind] = useState("");
  const [size, setSize] = useState(50);
  const visible = items.filter((x) =>
    (x.name + " " + x.id).toLowerCase().includes(find.trim().toLowerCase())
  );
  return (
    <>
      <div className="runs-preview-tools">
        <h3 aria-live="polite">
          {!valid
            ? tooLong
              ? runsText.thqlQueriesAreLimited4
              : runsText.enterFilterConditions
            : current?.data
              ? fixed
                ? runsText.selected +
                  " " +
                  selected.length +
                  (" " + commonText.of + " ") +
                  items.length
                : runsText.matchingTestCases + items.length + ")"
              : current?.error
                ? runsText.filterError
                : runsText.findingTestCases}
        </h3>
        <input
          type="search"
          aria-label={runsText.searchWithinSelection}
          placeholder={runsText.search}
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
        {fixed && (
          <button
            type="button"
            disabled={!items.length}
            onClick={() =>
              setExcluded(
                selected.length === items.length ? new Set(items.map((x) => x.id)) : new Set()
              )
            }
          >
            {items.length && selected.length === items.length
              ? commonText.deselect
              : runsText.selectAll}
          </button>
        )}
      </div>
      <div className="runs-preview-region" aria-busy={valid && !current}>
        {current?.error && (
          <p role="alert" className="runs-error">
            {current.error}
          </p>
        )}
        {requiredItems && selected.length > 10000 && (
          <p className="runs-error">{runsText.refineFilterMatchNoMore}</p>
        )}
        {current?.data && !items.length && <p>{runsText.noMatchesCheckConditionsTest}</p>}
        {current?.data && originalCount !== undefined && originalCount > items.length && (
          <p>
            {runsText.unavailableOrArchived} {originalCount - items.length}.{" "}
            {renameOnly ? runsText.renamingPlanWillPreserveTest : runsText.onlyActiveTestCasesAre}
          </p>
        )}
        {items.length > 0 && (
          <div className="runs-preview">
            {visible.slice(0, size).map((item) => (
              <label key={item.id} className="runs-check">
                {fixed ? (
                  <input
                    type="checkbox"
                    checked={!excluded.has(item.id)}
                    onChange={() =>
                      setExcluded((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        return next;
                      })
                    }
                  />
                ) : (
                  <Check size={16} />
                )}
                <span>
                  {item.name}
                  <small>{item.id}</small>
                </span>
              </label>
            ))}
            {!visible.length && <p>{runsText.noSuchTestCaseSelection}</p>}
            {visible.length > size && (
              <button type="button" onClick={() => setSize((s) => s + 50)}>
                {commonText.showMore}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
