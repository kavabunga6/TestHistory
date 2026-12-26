import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { Link2Off, Search, Star } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { getJson } from "../apiHttp.js";
import type { ApiTestCaseListReadModel } from "../m1WorkspaceApiTypes.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import "./AutomationPicker.css";

type AutomationTarget = { id: string; name: string };
const limit = 50;

export function AutomationPicker({
  initialIds,
  initialTargets,
  projectId,
  invalid,
  onChange
}: {
  initialIds: string[];
  initialTargets?: AutomationTarget[] | undefined;
  projectId: string;
  invalid: boolean;
  onChange: () => void;
}) {
  const [selected, setSelected] = useState<AutomationTarget[]>(() =>
    initialIds.map((id) => initialTargets?.find((target) => target.id === id) ?? { id, name: "" })
  );
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<AutomationTarget[]>();
  const [error, setError] = useState<string>();
  const [index, setIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLLIElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const focusOnChange = useRef(false);
  // Older case responses only included an ID. Modern responses include all
  // link names, avoiding one lookup per selection when opening the editor.
  const legacyId = selected.length === 1 && !selected[0]?.name ? selected[0]?.id : undefined;
  const lookup = open ? query : legacyId;

  useEffect(() => {
    if (lookup === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(
      async () => {
        const params = new URLSearchParams({
          projectId,
          view: "automation-targets",
          q: lookup.trim(),
          limit: String(10 + selected.length)
        });
        try {
          const { items } = await getJson<ApiTestCaseListReadModel>(
            `/api/v1/test-cases?${params}`,
            { signal }
          );
          if (signal.aborted) return;
          const targets = items
            .filter((item) => !item.testCase?.manual)
            .map(({ id, name }) => ({ id, name }));
          if (!open) {
            const match = targets.find((item) => item.id === legacyId);
            if (match?.name) setSelected([match]);
          } else {
            const linked = new Set(selected.map((item) => item.id));
            setOptions(targets.filter((item) => !linked.has(item.id)).slice(0, 10));
          }
        } catch (reason) {
          if (!signal.aborted && open)
            setError(toUserErrorMessage(reason, automationText.cannotLoadAutomatedTests));
        }
      },
      open && lookup ? 220 : 0
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [lookup, projectId, selected, legacyId, open]);

  useEffect(() => {
    if (!focusOnChange.current) return;
    focusOnChange.current = false;
    inputRef.current?.focus();
  }, [selected]);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  useEffect(() => {
    if (open) resultsRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  function resetResults() {
    setIndex(-1);
    setError(undefined);
    setOptions(undefined);
  }

  function update(items: AutomationTarget[]) {
    focusOnChange.current = true;
    setSelected(items);
    setOpen(false);
    setQuery("");
    resetResults();
    onChange();
  }

  function select(target: AutomationTarget) {
    if (selected.length >= limit || selected.some((item) => item.id === target.id)) return;
    update([...selected, target]);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && (open || query)) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery("");
      resetResults();
      onChange();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options?.[Math.max(0, index)];
      if (open && option && (index >= 0 || query.trim())) select(option);
      else setOpen(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options?.length) {
        setIndex(
          event.key === "ArrowDown"
            ? (index + 1) % options.length
            : index <= 0
              ? options.length - 1
              : index - 1
        );
      }
    }
  }

  return (
    <div className="case-editor__link">
      <label htmlFor="case-automation">
        {automationText.linkedAutomatedTests}
        {selected.length ? " (" + selected.length + ")" : ""}
      </label>
      <input type="hidden" name="automationId" value={selected[0]?.id ?? ""} />
      {selected.length > 0 && (
        <div className="case-automation-list">
          {selected.map((item, i) => {
            const rest = selected.filter((target) => target.id !== item.id);
            return (
              <div className="case-editor__linked" key={item.id}>
                <input type="hidden" name="automationIds" value={item.id} />
                {i === 0 ? (
                  <span
                    className="case-automation-primary"
                    title={automationText.primaryAutomatedTest}
                    role="img"
                    aria-label={automationText.primaryAutomatedTest}
                  >
                    <Star size={15} fill="currentColor" aria-hidden="true" />
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={automationText.makePrimaryAutomatedTest(item.id)}
                    title={automationText.makePrimary}
                    onClick={() => update([item, ...rest])}
                  >
                    <Star size={15} aria-hidden="true" />
                  </button>
                )}
                <span>
                  {item.name ? <strong title={item.name}>{item.name}</strong> : null}
                  <small title={item.id}>{item.id}</small>
                </span>
                <button
                  type="button"
                  aria-label={automationText.unlink(item.id)}
                  title={commonText.unlink}
                  onClick={() => update(rest)}
                >
                  <Link2Off size={15} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="case-editor__search">
        <Search size={16} aria-hidden="true" />
        <input
          id="case-automation"
          ref={inputRef}
          type="search"
          name="automationQuery"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls={open ? "case-targets" : undefined}
          aria-expanded={open}
          aria-invalid={invalid}
          aria-describedby={invalid ? "case-link-error" : undefined}
          aria-activedescendant={index < 0 ? undefined : `case-target-${index}`}
          value={query}
          disabled={selected.length >= limit}
          placeholder={
            selected.length >= limit
              ? automationText.value50AutomatedTestsSelected
              : automationText.nameOrId
          }
          onKeyDown={handleKey}
          onBlur={() => {
            setOpen(false);
            resetResults();
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            resetResults();
            onChange();
          }}
        />
        {invalid ? (
          <small id="case-link-error" role="alert">
            {automationText.selectAutomatedTestFromList}
          </small>
        ) : null}
        {open ? (
          <div
            ref={resultsRef}
            className="case-editor__results"
            onMouseDown={(event) => event.preventDefault()}
          >
            {error || !options?.length ? (
              <small role="status">
                {error ??
                  (options ? automationText.noAutomatedTestsFound : automationText.searching)}
              </small>
            ) : null}
            <ul id="case-targets" role="listbox" aria-label={automationText.projectAutomatedTests}>
              {options?.map((item, i) => (
                <li
                  id={`case-target-${i}`}
                  key={item.id}
                  ref={i === index ? activeRef : undefined}
                  role="option"
                  aria-selected={i === index}
                  onClick={() => select(item)}
                >
                  <strong>{item.name}</strong>
                  <small>{item.id}</small>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
