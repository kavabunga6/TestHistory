import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import type { TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { CasePropertiesSummary } from "./CasePropertiesSummary.js";
import { getResultDefectReferences } from "./ResultDefectReferences.js";
import { isExternalUrl } from "../resultFormatters.js";

export function TestCaseMetadataSections({
  compact = false,
  integrationProviders,
  onFilterByTag,
  result
}: {
  compact?: boolean;
  integrationProviders: IntegrationLinkProvider[];
  onFilterByTag: (tag: string) => void;
  result: TestResult;
}) {
  const references = getResultDefectReferences(result, integrationProviders).map((reference) =>
    reference.href === undefined ? reference.id : { label: reference.id, url: reference.href }
  );
  const links = result.linkDetails?.length ? result.linkDetails : result.links;

  return (
    <>
      <CasePropertiesSummary
        key={result.id}
        properties={result.caseProperties}
        expanded={compact}
      />
      {!compact || result.tags.length > 0 ? (
        <div className="tc-detail-reference-rail-card" role="group" aria-label={commonText.tags}>
          <RailSection
            title={commonText.tags}
            values={result.tags}
            variant="chips"
            onSelectValue={onFilterByTag}
          />
        </div>
      ) : null}
      {!compact || result.customFields.length > 0 ? (
        <div
          className="tc-detail-reference-rail-card"
          role="group"
          aria-label={caseText.customFields}
        >
          <CustomFieldsRail result={result} />
        </div>
      ) : null}
      {!compact || result.testKeys.length > 0 ? (
        <div
          className="tc-detail-reference-rail-card"
          role="group"
          aria-label={commonText.testKeys}
        >
          <RailSection title={commonText.testKeys} values={result.testKeys} variant="chips" />
        </div>
      ) : null}
      {!compact || links.length > 0 ? (
        <div className="tc-detail-reference-rail-card" role="group" aria-label={commonText.links}>
          <RailSection title={commonText.links} values={links} />
        </div>
      ) : null}
      {!compact || references.length > 0 ? (
        <div
          className="tc-detail-reference-rail-card"
          role="group"
          aria-label={caseText.defectsAndIssues}
        >
          <RailSection title={caseText.defectsAndIssues} values={references} variant="chips" />
        </div>
      ) : null}
    </>
  );
}

function RailSection({
  onSelectValue,
  title,
  values,
  variant = "rows"
}: {
  title: string;
  values: Array<string | { label: string; url: string }>;
  onSelectValue?: ((value: string) => void) | undefined;
  variant?: "chips" | "rows";
}) {
  const hasValues = values.length > 0;

  return (
    <section
      className={`tc-detail-reference-rail-section rail-section--${variant} ${hasValues ? "" : "is-empty"}`}
    >
      <h3>{title}</h3>
      {hasValues ? (
        <div className="tc-detail-reference-value-list">
          {values.map((value) => {
            const label = typeof value === "string" ? value : value.label;
            const url = typeof value === "string" ? value : value.url;
            const external = isExternalUrl(url);

            if (external || url.startsWith("#defects/")) {
              return (
                <a
                  href={url}
                  key={`${label}-${url}`}
                  rel={external ? "noreferrer" : undefined}
                  target={external ? "_blank" : undefined}
                >
                  {label}
                </a>
              );
            }

            if (onSelectValue !== undefined) {
              return (
                <button key={label} type="button" onClick={() => onSelectValue(label)}>
                  {label}
                </button>
              );
            }

            return <span key={label}>{label}</span>;
          })}
        </div>
      ) : null}
    </section>
  );
}

function CustomFieldsRail({ result }: { result: TestResult }) {
  const fields = result.customFields;
  const ids = new Map(result.testRailAuthoring?.fields.map(({ key, fieldId }) => [key, fieldId]));
  const hasFields = fields.length > 0;

  return (
    <section
      className={`tc-detail-reference-rail-section rail-section--fields ${hasFields ? "" : "is-empty"}`}
    >
      <h3>{caseText.customFields}</h3>
      {hasFields ? (
        <dl className="tc-detail-reference-field-list">
          {fields.map((field) => (
            <div key={`${field.label}-${field.value}`}>
              <dt>
                {field.label}
                {ids.has(field.label) && " · TestRail #" + ids.get(field.label)}
              </dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
