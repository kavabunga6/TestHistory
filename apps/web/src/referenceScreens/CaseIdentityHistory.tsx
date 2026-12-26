import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import { AlertTriangle, CircleDot, Clock3, GitBranch, ShieldCheck } from "lucide-react";
import type { TestCaseIdentityAudit } from "../m1WorkspaceTypes.js";
import { safeHistoryText } from "../historyCompareValues.js";
import { formatAuditDate } from "../workspaceDate.js";

const states = {
  corrected: caseText.identityCorrected,
  split: caseText.historySplit,
  merged: caseText.historyMerged,
  uncertain: caseText.uncertainMatch
} satisfies Record<TestCaseIdentityAudit["state"], string>;

// A test name can end in a credential type (e.g. Class#method:username-password).
// There is no credential value after that suffix.
function historyIdentifier(value: string) {
  const name = value.replace(/-password$/i, "");
  return safeHistoryText(name) === name ? value : "[redacted]";
}

export function CaseIdentityHistory({ identity }: { identity: TestCaseIdentityAudit }) {
  return (
    <details className="case-history-evidence">
      <summary>{caseText.identityHistory}</summary>
      <section className="detail-section identity-history">
        <div className="identity-history-title">
          <h3>{caseText.allureIdMapping}</h3>
          <span className="identity-badges" aria-label={caseText.identityStatus}>
            <span className={`identity-badge ${identity.state}`}>{states[identity.state]}</span>
            <span className="identity-badge confidence">
              {caseText.confidence} {Math.round(identity.confidence * 100)}%
            </span>
          </span>
        </div>
        <div className="identity-history-grid">
          <article>
            <GitBranch size={16} />
            <span>{caseText.historyId}</span>
            <strong>{historyIdentifier(identity.historyId)}</strong>
          </article>
          <article>
            <CircleDot size={16} />
            <span>{caseText.canonicalTestCase}</span>
            <strong>{safeHistoryText(identity.canonicalTestCaseId)}</strong>
          </article>
          <article>
            <Clock3 size={16} />
            <span>{caseText.modified}</span>
            <strong>{safeHistoryText(formatAuditDate(identity.changedAt))}</strong>
          </article>
          <article>
            <ShieldCheck size={16} />
            <span>{commonText.author}</span>
            <strong>{safeHistoryText(identity.actor)}</strong>
          </article>
          <article className="wide">
            <AlertTriangle size={16} />
            <span>{commonText.reason}</span>
            <strong>{safeHistoryText(identity.reason)}</strong>
          </article>
          <IdentityValueList
            label={caseText.previousHistoryIds}
            values={identity.previousHistoryIds ?? []}
          />
          <IdentityValueList
            label={caseText.relatedTestCases}
            values={identity.relatedTestCaseIds ?? []}
          />
        </div>
      </section>
    </details>
  );
}

function IdentityValueList({ label, values }: { label: string; values: string[] }) {
  if (!values.length) return null;
  return (
    <article className="wide identity-value-list">
      <span>{label}</span>
      <div>
        {values.map((value) => (
          <code key={value}>{historyIdentifier(value)}</code>
        ))}
      </div>
    </article>
  );
}
