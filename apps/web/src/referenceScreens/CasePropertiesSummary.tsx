import { caseFieldsText } from "../i18n/caseFieldsText.js";
import { commonText } from "../i18n/commonText.js";
import { noun } from "../i18n/language.js";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import type { CaseProperties } from "../m1WorkspaceTypes.js";
import {
  automationStatusLabels,
  casePropertyLabels,
  priorityLabels,
  templateLabels
} from "./casePropertyOptions.js";
import { isExternalUrl } from "../resultFormatters.js";
import "./CasePropertiesSummary.css";

function webAddress(text: string) {
  if (!isExternalUrl(text) || /[\s\\\p{Cc}]/u.test(text)) return;
  try {
    const url = new URL(text);
    if (!url.username && !url.password) return url.href;
  } catch {
    // Invalid URLs still carry context as plain text, like issue keys.
  }
}

function referenceChips(values: string[] = []) {
  const unique = new Map<string, { text: string; href: string | undefined }>();
  for (const raw of values) {
    const text = raw.trim();
    if (!text) continue;
    const href = webAddress(text);
    const key = href ?? text.normalize();
    if (!unique.has(key)) unique.set(key, { text, href });
  }
  if (!unique.size) return null;
  return (
    <div className="case-properties-summary__references">
      {Array.from(unique, ([key, { href, text }]) =>
        href ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer">
            <bdi>{text}</bdi>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        ) : (
          <bdi key={key}>{text}</bdi>
        )
      )}
    </div>
  );
}

export function CasePropertiesSummary({
  properties,
  expanded = false
}: {
  properties?: CaseProperties | undefined;
  expanded?: boolean;
}) {
  if (!properties) return null;

  const { priority, template, automationStatus } = properties;
  const values = {
    priority: priority && priorityLabels[priority],
    assignee: properties.assignee?.trim(),
    estimate: properties.estimate?.trim(),
    section: properties.section?.trim(),
    type: properties.type?.trim(),
    template: template && templateLabels[template],
    automationType: properties.automationType?.trim(),
    automationStatus: automationStatus && automationStatusLabels[automationStatus],
    references: referenceChips(properties.references)
  } satisfies Record<keyof CaseProperties, unknown>;
  const keys = (Object.keys(values) as (keyof CaseProperties)[]).filter((key) => values[key]);
  if (!keys.length) return null;

  function fields(keys: (keyof CaseProperties)[]) {
    return (
      <dl className="case-properties-summary__fields">
        {keys.map((key) => (
          <div key={key} data-property={key}>
            <dt className="typography-role-meta">{casePropertyLabels[key]}</dt>
            <dd>
              {key === "priority" ? (
                <span data-priority={priority}>{values[key]}</span>
              ) : (
                values[key]
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  const visible = expanded || keys.length <= 4 ? keys.length : 3;
  const extra = keys.length - visible;
  return (
    <div
      className="case-properties-summary tc-detail-reference-rail-card"
      role="group"
      aria-label={caseFieldsText.testCaseProperties}
    >
      <section className="tc-detail-reference-rail-section">
        <h3>{caseFieldsText.testCaseProperties}</h3>
        {fields(keys.slice(0, visible))}
        {extra > 0 && (
          <details>
            <summary>
              <span>
                {commonText.more} {extra}{" "}
                {noun(
                  extra,
                  caseFieldsText.propertyOne,
                  caseFieldsText.propertyFew,
                  caseFieldsText.propertyMany
                )}
              </span>
              <span>{commonText.collapse}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            {fields(keys.slice(visible))}
          </details>
        )}
      </section>
    </div>
  );
}
