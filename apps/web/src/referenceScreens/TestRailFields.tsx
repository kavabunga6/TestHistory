import { analyzerText } from "../i18n/analyzerText.js";
import { commonText } from "../i18n/commonText.js";
import type { TestRailField } from "@testhistory/contracts";
import { useEffect, useState } from "react";
import { getJson } from "../apiHttp.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import "./TestRailFields.css";

type Props = {
  projectId: string;
  onAdd?: (key: string, value: string) => void;
  full?: boolean;
};

const types: Record<number, string> = {
  1: analyzerText.string,
  2: analyzerText.integer,
  3: commonText.text,
  4: commonText.link,
  5: analyzerText.checkbox,
  6: analyzerText.dropdown,
  7: commonText.user,
  8: analyzerText.date,
  9: commonText.milestone,
  10: commonText.steps,
  12: analyzerText.multiSelect,
  13: analyzerText.bddScenario,
  15: "AI Automation"
};
const pageSize = 25;

function FieldList({ projectId, onAdd, full }: Props) {
  const [fields, setFields] = useState<TestRailField[]>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const url =
      "/api/v1/projects/" + encodeURIComponent(projectId) + "/integrations/testrail/fields";
    void getJson<{ items: TestRailField[] }>(url, { signal: controller.signal })
      .then(({ items }) => {
        if (!controller.signal.aborted) setFields(items);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(toUserErrorMessage(cause, analyzerText.couldntLoadTestrailFieldsClose));
      });
    return () => controller.abort();
  }, [projectId]);

  if (error) return <p role="alert">{error}</p>;
  if (!fields) return <p role="status">{analyzerText.loadingDirectory}</p>;
  const available = onAdd ? fields.filter((field) => field.key) : fields;
  if (!available.length) return <p>{analyzerText.noTestrailFieldsAvailableCheck}</p>;
  const term = query.trim().toLowerCase();
  const matches = term
    ? available.filter((field) =>
        [field.key, field.label, field.systemName, "#" + field.fieldId]
          .join(" ")
          .toLowerCase()
          .includes(term)
      )
    : available;
  const buttonClass = onAdd ? undefined : "project-settings__button";
  return (
    <div className="rail-fields__body">
      <label>
        {analyzerText.searchByFieldNameOr}
        <input
          type="search"
          value={query}
          onInput={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOffset(0);
          }}
        />
      </label>
      {matches.length ? (
        <ul key={offset}>
          {matches.slice(offset, offset + pageSize).map((field) => {
            const key = field.key;
            return (
              <li key={field.id}>
                <div>
                  <strong>{field.label}</strong> · #{field.fieldId} ·{" "}
                  {types[field.typeId] ?? analyzerText.typeNumber + field.typeId}
                  {field.required && " " + analyzerText.requiredInTestrail}
                  <p>
                    {analyzerText.project}
                    {field.sourceProjectId} · {field.systemName}
                  </p>
                  {key && key !== field.label && (
                    <p>
                      {analyzerText.inTheTestCase} {key}
                    </p>
                  )}
                  {field.description && <p>{field.description}</p>}
                  {field.defaultValue && (
                    <p>
                      {analyzerText.default} {field.defaultValue}
                    </p>
                  )}
                  {!!field.options?.length && (
                    <p>
                      {analyzerText.options} {field.options.map(({ label }) => label).join(", ")}
                    </p>
                  )}
                  {!!field.templateIds?.length && (
                    <p>
                      {analyzerText.templates}
                      {field.templateIds.join(", #")}
                    </p>
                  )}
                </div>
                {onAdd && key && (
                  <button
                    type="button"
                    disabled={full}
                    aria-label={analyzerText.add + key + "»"}
                    onClick={() => onAdd(key, field.defaultValue ?? "")}
                  >
                    {commonText.add}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="status">{analyzerText.noMatches}</p>
      )}
      {matches.length > pageSize && (
        <div className="rail-fields__pages">
          <button
            type="button"
            className={buttonClass}
            disabled={!offset}
            onClick={() => setOffset(offset - pageSize)}
          >
            {commonText.previous}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={offset + pageSize >= matches.length}
            onClick={() => setOffset(offset + pageSize)}
          >
            {commonText.next}
          </button>
          <span role="status">
            {offset + 1}–{Math.min(offset + pageSize, matches.length)} {commonText.of}{" "}
            {matches.length}
          </span>
        </div>
      )}
    </div>
  );
}

export function TestRailFields(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details className="rail-fields" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{analyzerText.testrailFieldDirectory}</summary>
      {open && <FieldList key={props.projectId} {...props} />}
    </details>
  );
}
