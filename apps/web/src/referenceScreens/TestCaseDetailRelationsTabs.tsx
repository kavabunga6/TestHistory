import { statusText } from "../i18n/statusText.js";
import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import { AlertCircle } from "lucide-react";

import type { TestResult } from "../m1Workspace.js";
import type { IntegrationLinkProvider } from "../projectSettingsTypes.js";
import { getResultDefectReferences } from "./ResultDefectReferences.js";
import { formatHistoryDate } from "../resultFormatters.js";

export function TestCaseQuarantineTab({ result }: { result: TestResult }) {
  return (
    <div className="tc-detail-reference-tab-panel">
      <section>
        <h3>{statusText.quarantine.label}</h3>
        {isResultQuarantined(result) ? (
          <div className="tc-detail-reference-quarantine">
            <strong>{caseText.latestResultInQuarantine}</strong>
            {result.latestAutomationId &&
            (result.automations?.length ?? result.automationIds?.length ?? 0) > 1 ? (
              <span>
                {caseText.automatedTest} {result.latestAutomationId}
              </span>
            ) : null}
            <span>{result.defectMute?.reason ?? caseText.reasonWillBeLoadedFrom}</span>
          </div>
        ) : (
          <p className="muted">{commonText.noQuarantineRulesApply}</p>
        )}
      </section>
    </div>
  );
}

export function TestCaseDefectsTab({
  integrationProviders,
  result
}: {
  integrationProviders: IntegrationLinkProvider[];
  result: TestResult;
}) {
  const defects = getResultDefectReferences(result, integrationProviders);
  const archivedDefects = result.defectHistory ?? [];

  return (
    <div className="tc-detail-reference-tab-panel">
      <section>
        <h3>{commonText.defectsIssuesFromIssueTracker}</h3>
        {defects.length === 0 ? (
          <p className="muted">{caseText.noDefectsAreLinkedTest}</p>
        ) : (
          <div className="tc-detail-reference-defects">
            {defects.map((defect) => (
              <article key={defect.id}>
                <AlertCircle size={16} />
                <div className="tc-detail-reference-defect-copy">
                  {defect.href !== undefined ? (
                    <a
                      href={defect.href}
                      rel={defect.kind === "issue" ? "noreferrer" : undefined}
                      target={defect.kind === "issue" ? "_blank" : undefined}
                    >
                      {defect.id}
                    </a>
                  ) : (
                    <strong>{defect.id}</strong>
                  )}
                  <span>
                    {defect.kind === "internal"
                      ? commonText.internalDefect
                      : commonText.issueFromIssueTracker}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
        {archivedDefects.length > 0 ? (
          <div className="tc-detail-reference-defect-history">
            <h4>{caseText.defectHistory}</h4>
            {archivedDefects.map((defect) => (
              <span key={`${defect.id}-${defect.removedAt}`}>
                {defect.id} {caseText.removedFromActiveLinks} {formatHistoryDate(defect.removedAt)}
              </span>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
