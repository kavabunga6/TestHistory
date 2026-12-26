import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import type { CaseRevision, CaseRevisionInfo } from "@testhistory/contracts";
import { GitCompareArrows, History } from "lucide-react";
import { useEffect, useState } from "react";
import { getJson } from "../apiHttp.js";
import {
  automationStatusLabels,
  casePropertyLabels,
  priorityLabels,
  templateLabels
} from "./casePropertyOptions.js";
import "./CaseRevisions.css";

const actions = {
  created: caseText.created,
  initial: caseText.originalRevision,
  archived: caseText.archiving,
  restored: caseText.restored,
  edited: commonText.change
};
const labels: Record<string, string> = {
  name: commonText.title,
  workflowStatus: commonText.status,
  tags: commonText.tags,
  members: caseCommonText.owners,
  links: commonText.links,
  issues: commonText.jobs,
  testKeys: commonText.testKeys,
  relations: caseText.relationships,
  manualSteps: commonText.steps,
  description: commonText.description,
  scenario: caseCommonText.scenario,
  expectedResult: caseCommonText.overallExpectedResult,
  precondition: commonText.preconditions,
  caseFiles: commonText.attachments,
  automationId: caseText.primaryAutomatedTest,
  automationIds: caseText.linkedAutomatedTests,
  layer: commonText.layer,
  fullName: caseText.fullName,
  allureId: "Allure ID",
  ...casePropertyLabels
};
const translations: Record<string, Record<string, string>> = {
  workflowStatus: {
    draft: commonText.draft,
    active: commonText.active,
    archived: commonText.archived,
    deprecated: caseText.deprecated
  },
  priority: priorityLabels,
  template: templateLabels,
  automationStatus: automationStatusLabels
};
function display(key: string, value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map((item) => display(key, item)).join("\n");
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (key === "caseFiles")
      return (
        (typeof obj.stepIndex === "number"
          ? caseText.step + " " + (obj.stepIndex + 1)
          : commonText.testCase) +
        " · " +
        obj.name +
        " (" +
        obj.size +
        (" " + caseText.b + " ") +
        String(obj.id).slice(-8)
      );
    return Object.values(obj).join(" · ");
  }
  return translations[key]?.[String(value)] ?? String(value);
}
function flatten(snapshot: CaseRevision["snapshot"]) {
  const fields = new Map<string, { name: string; text: string }>();
  for (const [key, value] of Object.entries(snapshot)) {
    if (key === "manualSteps" && Array.isArray(value)) {
      value.forEach((s, i) => {
        fields.set("action." + i, {
          name: caseText.step + " " + (i + 1) + (" " + caseText.action),
          text: s.action
        });
        fields.set("expected." + i, {
          name: caseText.step + " " + (i + 1) + (" " + caseText.expectedResult),
          text: s.expected
        });
      });
    } else if (key === "caseProperties" || key === "customFields") {
      for (const [name, field] of Object.entries(value ?? {})) {
        const custom = key === "customFields";
        fields.set(key + "." + name, {
          name: custom ? caseText.field + " " + name : (labels[name] ?? name),
          text: display(custom ? "" : name, field)
        });
      }
    } else if (
      key !== "scenario" ||
      !Array.isArray(snapshot.manualSteps) ||
      !snapshot.manualSteps.length
    ) {
      fields.set(key, { name: labels[key] ?? key, text: display(key, value) });
    }
  }
  return fields;
}
export function compareRevisions(
  before: CaseRevision["snapshot"],
  after: CaseRevision["snapshot"]
) {
  const left = flatten(before),
    right = flatten(after);
  return Array.from(new Set([...left.keys(), ...right.keys()]))
    .map((key) => {
      const oldValue = left.get(key),
        newValue = right.get(key);
      const from = oldValue?.text ?? "",
        to = newValue?.text ?? "";
      return {
        key,
        name: oldValue?.name ?? newValue?.name,
        from,
        to,
        changed: from !== to || Boolean(oldValue) !== Boolean(newValue)
      };
    })
    .filter((row) => row.from || row.to || row.changed);
}

// A linear pass keeps very long descriptions and pasted logs responsive.
function Highlight({ text, other }: { text: string; other: string }) {
  if (!text) return <span className="case-revisions__empty">{commonText.noValue}</span>;
  if (text === other) return <>{text}</>;
  const tokens = (value: string) => value.match(/[\p{L}\p{M}\p{N}]+|\s+|./gu) ?? [];
  const chars = tokens(text),
    compare = tokens(other);
  let head = 0,
    tail = 0;
  while (head < chars.length && chars[head] === compare[head]) head++;
  while (
    tail < Math.min(chars.length, compare.length) - head &&
    chars.at(-tail - 1) === compare.at(-tail - 1)
  )
    tail++;
  const end = chars.length - tail;
  return (
    <>
      {chars.slice(0, head).join("")}
      <mark>{chars.slice(head, end).join("")}</mark>
      {chars.slice(end).join("")}
    </>
  );
}
function option(item: CaseRevisionInfo, index: number) {
  return (
    "№" +
    index +
    " · " +
    new Date(item.createdAt).toLocaleString(locale) +
    " · " +
    (item.actorId === "system" ? caseText.system : item.actorId) +
    " · " +
    actions[item.action]
  );
}

export function CaseRevisions({ projectId, caseId }: { projectId: string; caseId: string }) {
  const url =
    "/api/v1/projects/" +
    encodeURIComponent(projectId) +
    "/test-cases/" +
    encodeURIComponent(caseId) +
    "/revisions";
  const [list, setList] = useState<CaseRevisionInfo[]>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [pair, setPair] = useState<{ left?: CaseRevision | undefined; right: CaseRevision }>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setError(false);
    getJson<{ items: CaseRevisionInfo[] }>(url, { signal }).then(
      ({ items }) => {
        if (signal.aborted) return;
        setList(items);
        setFrom(items[1]?.id ?? "");
        setTo(items[0]?.id ?? "");
      },
      () => {
        if (!signal.aborted) setError(true);
      }
    );
    return () => controller.abort();
  }, [url, retry]);
  useEffect(() => {
    if (!to) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const get = (id: string) =>
      getJson<CaseRevision>(url + "/" + encodeURIComponent(id), { signal });
    setError(false);
    setPair(undefined);
    Promise.all([from ? get(from) : undefined, get(to)]).then(
      ([left, right]) => {
        if (!signal.aborted) setPair({ left, right });
      },
      () => {
        if (!signal.aborted) setError(true);
      }
    );
    return () => controller.abort();
  }, [url, from, to, retry]);
  const rows = pair ? compareRevisions(pair.left?.snapshot ?? {}, pair.right.snapshot) : [];
  const count = rows.filter((row) => row.changed).length;
  const options = list?.map((item, i) => (
    <option key={item.id} value={item.id}>
      {option(item, list.length - i)}
    </option>
  ));
  return (
    <div className="tc-detail-reference-tab-panel case-revisions">
      <div className="case-revisions__heading">
        <History size={19} />
        <h3>{caseText.revisionHistory}</h3>
        {list && <span>{list.length}</span>}
      </div>
      {list && list.length > 1 && (
        <div className="case-revisions__selectors">
          <label>
            {caseText.before}
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              {options}
            </select>
          </label>
          <button
            type="button"
            aria-label={caseText.swapRevisions}
            title={caseText.swapRevisions}
            onClick={() => {
              setTo(from);
              setFrom(to);
            }}
          >
            <GitCompareArrows size={18} />
          </button>
          <label>
            {caseText.after}
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              {options}
            </select>
          </label>
        </div>
      )}
      {error ? (
        <div role="alert">
          {caseText.cannotLoadRevisions}{" "}
          <button type="button" onClick={() => setRetry(retry + 1)}>
            {commonText.retry}
          </button>
        </div>
      ) : list?.length === 0 ? (
        <p>{caseText.afterFirstEditYouCan}</p>
      ) : !pair ? (
        <p role="status">{caseText.loadingRevisions}</p>
      ) : (
        <>
          {pair.left ? (
            <div className="case-revisions__summary">
              <strong>
                {count ? caseText.changedFields + " " + count : caseText.revisionsAreIdentical}
              </strong>
              <label>
                <input
                  type="checkbox"
                  checked={showAll}
                  onChange={(e) => setShowAll(e.target.checked)}
                />
                {caseText.showAllFields}
              </label>
            </div>
          ) : (
            <p>
              {option(pair.right, 1)}
              {caseText.compareRevisionsAfterNextEdit}
            </p>
          )}
          {rows
            .filter((r) => showAll || r.changed)
            .map((row) => (
              <article
                key={row.key}
                className="case-revisions__row"
                data-changed={row.changed && Boolean(pair.left)}
              >
                <h4>{row.name}</h4>
                {pair.left && (
                  <div className="case-revisions__before">
                    <b>{caseText.before}</b>
                    <Highlight text={row.from} other={row.to} />
                  </div>
                )}
                <div className="case-revisions__after">
                  {pair.left ? (
                    <>
                      <b>{caseText.after}</b>
                      <Highlight text={row.to} other={row.from} />
                    </>
                  ) : (
                    row.to
                  )}
                </div>
              </article>
            ))}
        </>
      )}
    </div>
  );
}
