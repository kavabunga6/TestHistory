import { uiTerms } from "../i18n/interfaceTerms.js";
import { statusText } from "../i18n/statusText.js";
import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { resultText } from "../i18n/resultText.js";
import { formatStatus } from "../resultStatus.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import type { TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { isExternalUrl, uniqueStrings } from "../resultFormatters.js";
import { formatSeverity } from "./LaunchesReferenceFormatters.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { getResultDefectReferences } from "./ResultDefectReferences.js";
import { getQuarantineMeta, getQuarantineTitle } from "./LaunchesReferenceModel.js";
export function ResultQuarantineTab({ result }: { result: TestResult }) {
  const quarantineTitle = getQuarantineTitle(result);
  const quarantineMeta = getQuarantineMeta(result);

  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>{statusText.quarantine.label}</h4>
        {isResultQuarantined(result) ? (
          <div className="launches-reference-quarantine">
            <strong>{quarantineTitle}</strong>
            <span>{quarantineMeta}</span>
          </div>
        ) : (
          <p className="launches-reference-muted">{commonText.noQuarantineRulesApply}</p>
        )}
      </section>
    </div>
  );
}

export function ResultFieldsTab({
  integrationProviders = [],
  result
}: {
  integrationProviders?: IntegrationLinkProvider[] | undefined;
  result: TestResult;
}) {
  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>{commonText.fieldsAndLinks}</h4>
        <ResultAttributes integrationProviders={integrationProviders} result={result} />
      </section>
    </div>
  );
}

function ResultAttributes({
  integrationProviders,
  result
}: {
  integrationProviders: IntegrationLinkProvider[];
  result: TestResult;
}) {
  const parameters = result.parameters ?? [];
  const tags = uniqueStrings(result.tags);
  const testKeys = uniqueStrings(result.testKeys);
  const links = result.linkDetails?.length
    ? result.linkDetails.map((link) =>
        isExternalUrl(link.url) ? { label: link.label, href: link.url, external: true } : link.label
      )
    : uniqueStrings(result.links);
  const references = getResultDefectReferences(result, integrationProviders);
  const internalDefects = references.filter((reference) => reference.kind === "internal");
  const issues = references.filter((reference) => reference.kind === "issue");
  const archivedDefects = (result.defectHistory ?? []).map((defect) =>
    launchCommonText.history(defect.id)
  );
  const hasValues =
    parameters.length > 0 ||
    tags.length > 0 ||
    testKeys.length > 0 ||
    links.length > 0 ||
    references.length > 0 ||
    archivedDefects.length > 0;

  return (
    <div className="launches-reference-attributes">
      <div className="launches-reference-fields-group">
        <h5>{resultText.resultDetails}</h5>
        <dl>
          <div>
            <dt>{resultText.resultId}</dt>
            <dd>{result.id}</dd>
          </div>
          {result.allureId && result.allureId !== result.id ? (
            <div>
              <dt>{uiTerms.allureId}</dt>
              <dd>{result.allureId}</dd>
            </div>
          ) : null}
          <div>
            <dt>{commonText.status}</dt>
            <dd>{formatStatus(result.status)}</dd>
          </div>
          <div>
            <dt>{commonText.duration}</dt>
            <dd>{formatResultDuration(result.duration)}</dd>
          </div>
          <div>
            <dt>{commonText.layer}</dt>
            <dd>{result.layer}</dd>
          </div>
          <div>
            <dt>{resultText.severity}</dt>
            <dd>{formatSeverity(result.severity)}</dd>
          </div>
          <div>
            <dt>{commonText.owner}</dt>
            <dd>{result.owner === "Unassigned" ? commonText.unassigned : result.owner}</dd>
          </div>
        </dl>
      </div>
      {!hasValues ? (
        <p className="launches-reference-muted">{resultText.noAdditionalFieldsOrLinks}</p>
      ) : null}
      {parameters.length > 0 ? (
        <div className="launches-reference-fields-group">
          <h5>{commonText.parameters}</h5>
          <dl>
            {parameters.map((parameter) => (
              <div key={parameter.name}>
                <dt>{parameter.name}</dt>
                <dd>{parameter.masked ? uiTerms.redacted : parameter.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      <ResultAttributeValues title={commonText.labels} values={tags} />
      <ResultAttributeValues title={commonText.testKeys} values={testKeys} />
      <ResultAttributeValues title={commonText.links} values={links} links />
      <ResultAttributeValues
        title={resultText.internalDefects}
        values={internalDefects.map(toAttributeValue)}
      />
      <ResultAttributeValues
        title={resultText.issuesFromBugTracker}
        values={issues.map(toAttributeValue)}
      />
      <ResultAttributeValues title={resultText.linkHistory} values={archivedDefects} />
    </div>
  );
}

function ResultAttributeValues({
  links = false,
  title,
  values
}: {
  links?: boolean;
  title: string;
  values: Array<string | { label: string; href?: string; external?: boolean }>;
}) {
  if (values.length === 0) {
    return null;
  }

  return (
    <div className="launches-reference-fields-group">
      <h5>{title}</h5>
      <div className="launches-reference-fields-values">
        {values.map((value) => {
          const label = typeof value === "string" ? value : value.label;
          const href =
            typeof value === "string"
              ? links && isExternalUrl(value)
                ? value
                : undefined
              : value.href;
          const external = typeof value === "string" ? true : value.external === true;
          return href !== undefined ? (
            <a
              href={href}
              key={label}
              rel={external ? "noreferrer" : undefined}
              target={external ? "_blank" : undefined}
            >
              {label}
            </a>
          ) : (
            <span key={label}>{label}</span>
          );
        })}
      </div>
    </div>
  );
}

function toAttributeValue(reference: ReturnType<typeof getResultDefectReferences>[number]) {
  return {
    label: reference.id,
    ...(reference.href !== undefined ? { href: reference.href } : {}),
    external: reference.kind === "issue"
  };
}
