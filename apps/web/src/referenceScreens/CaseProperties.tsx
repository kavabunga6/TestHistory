import { caseFieldsText } from "../i18n/caseFieldsText.js";
import { commonText } from "../i18n/commonText.js";
import { ChevronDown, Plus, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { CaseProperties, TestResult } from "../m1WorkspaceTypes.js";
import {
  automationStatusLabels,
  casePropertyLabels as labels,
  priorityLabels,
  templateLabels
} from "./casePropertyOptions.js";
import "./CaseProperties.css";

export type CaseTemplate = NonNullable<CaseProperties["template"]>;
export type PropertyError = { field: "section" | "reference"; index: number; message: string };
type SelectProperty = "template" | "type" | "priority" | "automationType" | "automationStatus";

const testTypes = [
  caseFieldsText.functional,
  "Smoke",
  caseFieldsText.regression,
  caseFieldsText.integration,
  caseFieldsText.acceptance,
  caseFieldsText.load,
  caseFieldsText.security,
  caseFieldsText.usability,
  caseFieldsText.other
];
const automationTypes = [
  commonText.no,
  "UI",
  "API",
  "E2E",
  "Unit",
  caseFieldsText.integration,
  caseFieldsText.other
];

export const defaultCaseProperties = {
  section: caseFieldsText.general,
  template: "steps",
  type: caseFieldsText.functional,
  priority: "medium",
  automationType: commonText.no,
  automationStatus: "evaluate"
} satisfies CaseProperties;

function splitReferences(text: string) {
  return text
    .split(/\r?\n|,\s+|,(?=[A-Za-zА-Яа-я]+-\d)/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function readCaseProperties(
  form: FormData,
  initial: CaseProperties | undefined,
  newCase: boolean
): { caseProperties?: CaseProperties } | PropertyError {
  const section = String(form.get("section") ?? "").trim();
  if (!section)
    return { field: "section", index: 0, message: caseFieldsText.enterSectionOrSelectGeneral };
  const references = [
    ...new Set([
      ...form.getAll("savedReference").map(String),
      ...splitReferences(String(form.get("reference") ?? ""))
    ])
  ];
  if (references.length > 50 || references.some((item) => item.length > 1000)) {
    return {
      field: "reference",
      index: 0,
      message: caseFieldsText.addUp50LinksOr
    };
  }
  const value = (key: keyof CaseProperties) => String(form.get(key) ?? "").trim();
  const next: CaseProperties = {
    section,
    template: value("template") as CaseTemplate,
    type: value("type"),
    priority: value("priority") as NonNullable<CaseProperties["priority"]>,
    automationType: value("automationType"),
    automationStatus: value("automationStatus") as NonNullable<CaseProperties["automationStatus"]>,
    ...(value("assignee") ? { assignee: value("assignee") } : {}),
    ...(value("estimate") ? { estimate: value("estimate") } : {}),
    ...(references.length ? { references } : {})
  };
  if (!newCase) {
    // Older cases can have no properties or only some of them. Preserve these on unrelated edits.
    const original = { ...defaultCaseProperties, ...initial };
    const keys = Object.keys(labels) as Array<keyof CaseProperties>;
    if (keys.every((key) => JSON.stringify(next[key]) === JSON.stringify(original[key]))) {
      return initial ? { caseProperties: initial } : {};
    }
  }
  return { caseProperties: next };
}

function SelectField({
  property,
  choices,
  initial,
  template,
  onTemplate
}: {
  property: SelectProperty;
  choices: Record<string, string> | string[];
  initial: CaseProperties | undefined;
  template?: CaseTemplate;
  onTemplate?: (value: CaseTemplate) => void;
}) {
  const options = Array.isArray(choices)
    ? choices.map((value) => [value, value] as const)
    : Object.entries(choices);
  const selected = initial?.[property] ?? defaultCaseProperties[property];
  return (
    <label>
      <span>
        {labels[property]} <span aria-hidden="true">*</span>
      </span>
      <span className="case-properties__select">
        <select
          name={property}
          required
          {...(onTemplate
            ? {
                value: template,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
                  onTemplate(event.target.value as CaseTemplate)
              }
            : { defaultValue: selected })}
        >
          {!options.some(([value]) => value === selected) && (
            <option value={selected}>{selected}</option>
          )}
          {options.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </span>
    </label>
  );
}

export function AutomationProperties({ initial }: { initial: CaseProperties | undefined }) {
  return (
    <div className="case-properties__automation">
      <SelectField initial={initial} property="automationType" choices={automationTypes} />
      <SelectField initial={initial} property="automationStatus" choices={automationStatusLabels} />
    </div>
  );
}

function References({
  initial,
  error,
  onChange
}: {
  initial: string[] | undefined;
  error: PropertyError | undefined;
  onChange: () => void;
}) {
  const [values, setValues] = useState(initial ?? []);
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const problem = message || (error?.field === "reference" ? error.message : "");
  function add(text: string) {
    const next = [...new Set([...values, ...splitReferences(text)])];
    if (next.length > 50 || next.some((item) => item.length > 1000)) {
      setMessage(caseFieldsText.addUp50LinksOr);
      input.current?.focus();
      return;
    }
    setValues(next);
    setMessage("");
    onChange();
    if (input.current) {
      input.current.value = "";
      input.current.focus();
    }
  }
  return (
    <div className="case-references">
      <label htmlFor="case-reference">{labels.references}</label>
      <div className="case-references__entry">
        <input
          id="case-reference"
          ref={input}
          name="reference"
          placeholder={caseFieldsText.qa123OrUrl}
          autoComplete="off"
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? "case-reference-error" : undefined}
          onInput={() => {
            setMessage("");
            onChange();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add(event.currentTarget.value);
            }
          }}
          onPaste={(event) => {
            const text = event.clipboardData.getData("text/plain");
            if (!text.includes("\n") || event.clipboardData.files?.length) return;
            event.preventDefault();
            const field = event.currentTarget;
            add(
              field.value.slice(0, field.selectionStart ?? 0) +
                text +
                field.value.slice(field.selectionEnd ?? 0)
            );
          }}
        />
        <button
          type="button"
          aria-label={caseFieldsText.addLinkOrIssue}
          title={caseFieldsText.addLinkOrIssueEnter}
          onClick={() => add(input.current?.value ?? "")}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
      {problem && (
        <small id="case-reference-error" role="alert">
          {problem}
        </small>
      )}
      {values.length > 0 && (
        <div className="case-references__items">
          {values.map((value) => (
            <span key={value}>
              <input type="hidden" name="savedReference" value={value} />
              <span title={value}>{value}</span>
              <button
                type="button"
                aria-label={caseFieldsText.remove + " " + value}
                onClick={() => {
                  setValues(values.filter((item) => item !== value));
                  setMessage("");
                  onChange();
                  input.current?.focus();
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function CaseBasicFields({
  initial,
  currentUserName,
  cases,
  template,
  onTemplate,
  error,
  onChange
}: {
  initial: CaseProperties | undefined;
  currentUserName: string | undefined;
  cases: TestResult[];
  template: CaseTemplate;
  onTemplate: (value: CaseTemplate) => void;
  error: PropertyError | undefined;
  onChange: () => void;
}) {
  const assignee = useRef<HTMLInputElement>(null);
  const suggestions = useMemo(() => {
    const people = new Set<string>();
    const sections = new Set<string>([caseFieldsText.general]);
    if (currentUserName) people.add(currentUserName);
    for (const result of cases) {
      for (const name of result.members) people.add(name);
      const properties = result.caseProperties;
      if (properties?.section) sections.add(properties.section);
      if (properties?.assignee) people.add(properties.assignee);
    }
    return { people: [...people], sections: [...sections] };
  }, [cases, currentUserName]);
  const invalid = error?.field === "section";
  return (
    <section className="case-properties" aria-label={caseFieldsText.basicFields}>
      <label>
        <span>
          {labels.section} <span aria-hidden="true">*</span>
        </span>
        <input
          list="case-sections"
          name="section"
          required
          maxLength={200}
          placeholder={caseFieldsText.selectOrEnterSection}
          defaultValue={initial?.section ?? defaultCaseProperties.section}
          onFocus={(event) => event.currentTarget.select()}
          autoComplete="off"
          onChange={onChange}
          aria-invalid={invalid}
          aria-describedby={invalid ? "case-section-error" : undefined}
        />
        <datalist id="case-sections">
          {suggestions.sections.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
        {invalid && (
          <small role="alert" id="case-section-error">
            {error.message}
          </small>
        )}
      </label>
      <SelectField
        initial={initial}
        property="template"
        choices={templateLabels}
        template={template}
        onTemplate={onTemplate}
      />
      <SelectField initial={initial} property="type" choices={testTypes} />
      <SelectField initial={initial} property="priority" choices={priorityLabels} />
      <div className="case-assignee">
        <div>
          <label htmlFor="case-assignee">{labels.assignee}</label>
          {currentUserName && (
            <button
              type="button"
              onClick={() => {
                if (!assignee.current) return;
                assignee.current.value = currentUserName;
                assignee.current.focus();
              }}
            >
              {caseFieldsText.assignToMe}
            </button>
          )}
        </div>
        <input
          ref={assignee}
          id="case-assignee"
          name="assignee"
          list="case-people"
          autoComplete="off"
          defaultValue={initial?.assignee}
          maxLength={200}
          placeholder={commonText.unassigned}
        />
        <datalist id="case-people">
          {suggestions.people.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      </div>
      <label>
        {labels.estimate}
        <input
          name="estimate"
          defaultValue={initial?.estimate}
          placeholder={caseFieldsText.value30s15mOr1h30m}
          maxLength={60}
        />
      </label>
      <References initial={initial?.references} error={error} onChange={onChange} />
    </section>
  );
}
