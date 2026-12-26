import { caseFieldsText } from "../i18n/caseFieldsText.js";
import { commonText } from "../i18n/commonText.js";
import { Plus, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { TestRailFields } from "./TestRailFields.js";

import "./CaseCustomFields.css";

type Fields = Record<string, string>;
type Row = { id: number; label: string; value: string };
export type FieldError = { field: "customKey" | "customValue"; index: number; message: string };

export function readCustomFields(
  form: FormData,
  initial?: Fields
): { customFields?: Fields } | FieldError {
  const values = form.getAll("customValue");
  const rows = form
    .getAll("customKey")
    .map((label, index) => ({
      label: String(label),
      value: String(values[index] ?? ""),
      index
    }))
    .filter(({ label, value }) => label.trim() || value.trim());

  // Don't rewrite imported attributes when only the scenario changed.
  const existing = Object.entries(initial ?? {});
  if (
    rows.length === existing.length &&
    rows.every(
      ({ label, value }, i) =>
        label === existing[i]?.[0] && value === existing[i]?.[1].replace(/\r\n?/g, "\n")
    )
  ) {
    return initial ? { customFields: initial } : {};
  }
  const names = new Set<string>();
  const entries: [string, string][] = [];
  for (const { label, value, index } of rows) {
    const name = label.trim();
    const key = name.normalize().toLowerCase();
    if (!name) return { field: "customKey", index, message: caseFieldsText.enterAFieldName };
    if (names.has(key))
      return {
        field: "customKey",
        index,
        message: caseFieldsText.fieldNameAlreadyExistsEnter
      };
    if (
      name.length > 120 ||
      /[\p{Cc}\p{Cs}]/u.test(name) ||
      ["__proto__", "prototype", "constructor"].includes(name)
    ) {
      return { field: "customKey", index, message: caseFieldsText.chooseDifferentNameUp120 };
    }
    if (value.length > 5000 || /\0|\p{Cs}/u.test(value)) {
      return {
        field: "customValue",
        index,
        message: caseFieldsText.checkValueLimit5000
      };
    }
    names.add(key);
    entries.push([name, value]);
  }
  return { customFields: Object.fromEntries(entries) };
}

export function CaseCustomFields({
  projectId,
  initial,
  initialRows,
  error,
  onChange
}: {
  projectId?: string;
  initial: Fields | undefined;
  initialRows?: [string, string][] | undefined;
  error: FieldError | undefined;
  onChange: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    (initialRows ?? Object.entries(initial ?? {})).map(([label, value], id) => ({
      id,
      label,
      value
    }))
  );
  const [removed, setRemoved] = useState<{ row: Row; index: number }[]>([]);
  const nextId = useRef(rows.length);
  const target = useRef<number | null>(null);
  const group = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const last = removed.at(-1);
  const full = rows.length >= 100;

  useEffect(() => {
    if (target.current === null) return;
    const inputs = group.current?.querySelectorAll<HTMLInputElement>('[name="customKey"]');
    (inputs?.[target.current] ?? addButton.current)?.focus();
    target.current = null;
  }, [rows]);

  function insert(item?: typeof last, label = "", value = "") {
    if (full) return;
    const index = item?.index ?? rows.length;
    target.current = index;
    const row = item?.row ?? { id: nextId.current++, label, value };
    if (item) setRemoved(removed.slice(0, -1));
    setRows([...rows.slice(0, index), row, ...rows.slice(index)]);
    onChange();
  }

  function addFromDirectory(label: string, value: string) {
    const inputs = group.current?.querySelectorAll<HTMLInputElement>('[name="customKey"]');
    const existing = Array.from(inputs ?? []).find(
      (input) =>
        input.value.trim().normalize().toLowerCase() === label.trim().normalize().toLowerCase()
    );
    if (existing) {
      existing.parentElement?.querySelector("textarea")?.focus();
      return;
    }
    insert(undefined, label, value);
  }

  return (
    <section
      className="case-fields"
      ref={group}
      aria-labelledby="case-fields-heading"
      onInput={onChange}
    >
      <div className="case-fields__tools">
        <h3 id="case-fields-heading">{caseFieldsText.customFields}</h3>
        {last && (
          <button type="button" disabled={full} onClick={() => insert(last)}>
            <Undo2 size={16} aria-hidden="true" />
            {caseFieldsText.restoreField}
          </button>
        )}
        <button
          ref={addButton}
          type="button"
          className="case-fields__add"
          disabled={full}
          onClick={() => insert()}
        >
          <Plus size={16} aria-hidden="true" />
          {caseFieldsText.addField}
        </button>
      </div>
      {full && <small role="status">{caseFieldsText.maximumOf100Fields}</small>}
      {projectId && <TestRailFields projectId={projectId} onAdd={addFromDirectory} full={full} />}
      {rows.length > 0 && (
        <datalist id="case-field-names">
          {[
            caseFieldsText.environment,
            caseFieldsText.testData,
            caseFieldsText.platform,
            commonText.version,
            caseFieldsText.component
          ].map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
      {rows.map(({ id, label, value }, index) => {
        const problem = index === error?.index ? error : undefined;
        const number = index + 1;
        const message = "case-field-error-" + id;
        return (
          <div
            key={id}
            role="group"
            aria-label={commonText.field + " " + number}
            className="case-fields__row"
          >
            <input
              aria-label={commonText.fieldName + " " + number}
              name="customKey"
              maxLength={120}
              list="case-field-names"
              aria-invalid={problem?.field === "customKey"}
              aria-describedby={problem?.field === "customKey" ? message : undefined}
              autoComplete="off"
              defaultValue={label}
              placeholder={commonText.fieldName}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.parentElement?.querySelector("textarea")?.focus();
                }
              }}
            />
            <textarea
              name="customValue"
              rows={1}
              aria-label={caseFieldsText.fieldValue + " " + number}
              defaultValue={value}
              placeholder={commonText.value}
              maxLength={5000}
              aria-invalid={problem?.field === "customValue"}
              aria-describedby={problem?.field === "customValue" ? message : undefined}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  if (!event.repeat) insert();
                }
              }}
            />
            <button
              type="button"
              aria-label={caseFieldsText.deleteField + " " + number}
              title={caseFieldsText.deleteField}
              onClick={(event) => {
                const parent = event.currentTarget.parentElement;
                const row = {
                  id,
                  label: parent?.querySelector("input")?.value ?? label,
                  value: parent?.querySelector("textarea")?.value ?? value
                };
                setRemoved([...removed, { index, row }]);
                target.current = Math.min(index, rows.length - 2);
                setRows(rows.filter((item) => item.id !== id));
                onChange();
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
            {problem && (
              <small id={message} role="alert">
                {problem.message}
              </small>
            )}
          </div>
        );
      })}
    </section>
  );
}
