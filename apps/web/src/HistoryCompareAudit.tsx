import { uiTerms } from "./i18n/interfaceTerms.js";
import { commonText } from "./i18n/commonText.js";
import { historyAuditText } from "./i18n/historyAuditText.js";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileText,
  GitBranch,
  ShieldCheck
} from "lucide-react";

import type {
  TestCaseHistoryComparePermissionAudit,
  TestCaseHistoryComparePermissionAuditInvariant,
  TestCaseHistoryComparePermissionAuditInvariantItem,
  TestCaseHistoryCompareValue
} from "./m1Workspace.js";
import { formatListCount } from "./workspaceCommon.js";
import { formatAuditDate } from "./workspaceDate.js";
import {
  containsSensitiveHistoryCompareText,
  getCompareDisplayValue,
  safeHistoryText
} from "./historyCompareValues.js";

export function HistoryComparePermissionAuditPanel({
  audit,
  denied = false
}: {
  audit: TestCaseHistoryComparePermissionAudit | undefined;
  denied?: boolean;
}) {
  if (!audit) return null;
  const restricted = denied || audit.state === "denied";
  const state = restricted ? "denied" : audit.state;

  const replayItems = [
    [historyAuditText.auditEvents, audit.replay.eventCount],
    [historyAuditText.accepted, audit.replay.acceptedCount],
    [historyAuditText.denied, audit.replay.deniedCount],
    [historyAuditText.partial, audit.replay.partialCount],
    [historyAuditText.duplicates, audit.replay.duplicateCount],
    [historyAuditText.ignored, audit.replay.ignoredCount]
  ] as const;
  const auditRecords = restricted ? [] : (audit.records ?? []);
  const auditPage = audit.page ?? {
    hasMore: false,
    limit: auditRecords.length,
    offset: 0,
    returned: auditRecords.length,
    total: auditRecords.length
  };

  return (
    <div
      className={`history-compare-audit state-${state}`}
      aria-label={historyAuditText.auditHistoryComparisonPermissions}
    >
      <div className="history-compare-audit-heading">
        <ShieldCheck size={16} />
        <span>
          <strong>{historyAuditText.permissionsAudit}</strong>
          <small>{historyCompareAuditHeadingCopy(state)}</small>
        </span>
        <code>{formatCompareAuditState(state)}</code>
      </div>
      <div className="history-compare-audit-grid">
        <article>
          <span>{historyAuditText.auditActor}</span>
          <strong>
            {restricted
              ? commonText.hiddenByPermissions
              : formatCompareAuditVisibleValue(audit.actor, commonText.hiddenByPermissions)}
          </strong>
        </article>
        <article>
          <span>{historyAuditText.auditedProject}</span>
          <strong>
            {restricted
              ? commonText.hiddenByPermissions
              : formatCompareAuditVisibleValue(audit.project, historyAuditText.projectHidden)}
          </strong>
        </article>
        <article>
          <span>{commonText.verified}</span>
          <strong>
            {restricted
              ? commonText.hiddenByPermissions
              : safeHistoryText(formatAuditDate(audit.evaluatedAt))}
          </strong>
        </article>
        <article>
          <span>{historyAuditText.reasonForAccess}</span>
          <strong className="redacted">
            {restricted ? commonText.hiddenByPermissions : formatCompareAuditReason(audit.reason)}
          </strong>
        </article>
        <article>
          <span>{historyAuditText.dataSource}</span>
          <strong>
            {restricted ? commonText.hiddenByPermissions : formatCompareAuditSource(audit.source)}
          </strong>
        </article>
        <article>
          <span>{historyAuditText.accessScope}</span>
          <strong>
            {restricted ? commonText.hiddenByPermissions : formatCompareAuditAccess(audit.access)}
          </strong>
        </article>
      </div>
      <div className="history-compare-audit-replay" aria-label={historyAuditText.auditEvents}>
        {replayItems.map(([label, value]) => (
          <span key={label}>
            {label} <strong>{formatListCount(value)}</strong>
          </span>
        ))}
      </div>
      <div className="history-compare-audit-digest" aria-label={historyAuditText.auditChecksums}>
        <article>
          <span>{historyAuditText.projectionDigest}</span>
          <code>
            {restricted
              ? commonText.hiddenByPermissions
              : safeHistoryText(audit.digest.projectionDigest)}
          </code>
        </article>
        <article>
          <span>{historyAuditText.sourceDigest}</span>
          <code>
            {restricted
              ? commonText.hiddenByPermissions
              : safeHistoryText(audit.digest.rawHistoryDigest)}
          </code>
        </article>
        <article>
          <span>{historyAuditText.sourceDataExposure}</span>
          <strong>
            {audit.digest.rawHistoryExposed
              ? uiTerms.redacted
              : historyAuditText.sensitiveSourceDataHidden}
          </strong>
        </article>
        <article>
          <span>{historyAuditText.redactedFields}</span>
          <strong>
            {restricted
              ? commonText.hiddenByPermissions
              : formatCompareAuditRedactedFields(audit.redactedFields)}
          </strong>
        </article>
      </div>
      {!restricted && (
        <div className="history-compare-audit-records" aria-label={historyAuditText.auditRecords}>
          <div>
            <strong>{historyAuditText.auditRecords}</strong>
            <small>
              {formatCompareAuditRecordPage(auditPage)}
              {historyAuditText.allSensitiveComparisonInputsAre}
            </small>
          </div>
          {auditRecords.length === 0 ? (
            <span className="redacted">{historyAuditText.noAuditRecordsAreVisible}</span>
          ) : (
            auditRecords.map((record) => (
              <article className={`state-${record.decision}`} key={record.compareId}>
                <span>
                  <strong>{formatCompareAuditDecision(record.decision)}</strong>
                  <small>
                    {record.decision === "denied"
                      ? commonText.hiddenByPermissions
                      : safeHistoryText(record.compareId)}
                  </small>
                </span>
                <code>
                  {record.decision === "denied"
                    ? commonText.hiddenByPermissions
                    : formatCompareAuditVisibleValue(record.actor, commonText.hiddenByPermissions)}
                </code>
                <code>
                  {formatListCount(record.eventCount)} {historyAuditText.events}
                </code>
                <code>
                  {record.decision !== "denied" && record.rawHistoryDigest !== undefined
                    ? safeHistoryText(record.rawHistoryDigest, "sha256:redacted")
                    : historyAuditText.sourceDigestUnavailable}
                </code>
                <em>
                  {formatListCount(record.rawHistoryItemCount)}{" "}
                  {historyAuditText.sourceItemsPreserved}
                </em>
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function HistoryComparePermissionAuditInvariantPanel({
  invariant,
  loading = false
}: {
  invariant: TestCaseHistoryComparePermissionAuditInvariant | undefined;
  loading?: boolean;
}) {
  if (invariant === undefined) {
    if (!loading) return null;
    return (
      <div
        className="history-compare-invariants is-empty"
        aria-label={historyAuditText.auditInvariantsHistoryComparisonPermissions}
      >
        <Clock3 size={16} />
        <span>
          <strong>{historyAuditText.loadingPermissionsAuditInvariants}</strong>
          <small>{historyAuditText.waitingSavedCheckResultsSelected}</small>
        </span>
      </div>
    );
  }

  if (invariant.state === "denied" || invariant.state === "empty") {
    return (
      <div
        className={`history-compare-invariants state-${invariant.state}`}
        aria-label={historyAuditText.auditInvariantsHistoryComparisonPermissions}
      >
        <HistoryCompareInvariantHeading invariant={invariant} />
        <div
          className="history-compare-invariant-guard"
          aria-label={historyAuditText.auditInvariantAvailability}
        >
          {invariant.state === "denied" ? <ShieldCheck size={16} /> : <CheckCircle2 size={16} />}
          <span>
            <strong>
              {invariant.state === "denied"
                ? historyAuditText.invariantEvidenceHidden
                : historyAuditText.noSavedInvariantEvents}
            </strong>
            <small>
              {invariant.state === "denied"
                ? historyAuditText.projectActorAreHiddenComparison
                : historyAuditText.noInvariantCheckEventsAre}
            </small>
          </span>
        </div>
      </div>
    );
  }

  const invariantItems = invariant.items ?? [];
  const signals = [
    [historyAuditText.determinism, invariant.invariant.deterministic],
    [historyAuditText.recomputation, invariant.invariant.recomputable],
    [historyAuditText.projectScope, invariant.invariant.projectScoped],
    [historyAuditText.actorScope, invariant.invariant.actorScoped],
    [historyAuditText.eventUniqueness, invariant.appendOnly.uniqueProjectedEventIds],
    [historyAuditText.sourceDataPreserved, invariant.rawCompareInputs.preserved],
    [commonText.redaction, invariant.redaction.passed],
    [historyAuditText.noMutations, invariant.access?.mutation === false]
  ] as const;

  return (
    <div
      className={`history-compare-invariants state-${invariant.state}`}
      aria-label={historyAuditText.auditInvariantsHistoryComparisonPermissions}
    >
      <HistoryCompareInvariantHeading invariant={invariant} />
      <div className="history-compare-invariant-scope">
        <article>
          <span>{historyAuditText.invariantActor}</span>
          <strong>
            {formatCompareAuditVisibleValue(invariant.actor, commonText.hiddenByPermissions)}
          </strong>
        </article>
        <article>
          <span>{historyAuditText.invariantProject}</span>
          <strong>
            {formatCompareAuditVisibleValue(invariant.project, historyAuditText.projectHidden)}
          </strong>
        </article>
        <article>
          <span>{commonText.access}</span>
          <strong>{formatCompareAuditAccess(invariant.access)}</strong>
        </article>
        <article>
          <span>{historyAuditText.checkMode}</span>
          <strong>
            {invariant.access?.mutation === false ? commonText.readOnly : commonText.unspecified}
          </strong>
        </article>
      </div>
      <div className="history-compare-invariant-signals" aria-label={historyAuditText.checkResults}>
        {signals.map(([label, passed]) => (
          <article className={passed ? "ready" : "blocked"} key={label}>
            {passed ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            <span>{label}</span>
            <strong>{passed ? historyAuditText.passed : commonText.blocked}</strong>
          </article>
        ))}
      </div>
      <div
        className="history-compare-invariant-digests"
        aria-label={historyAuditText.invariantChecksums}
      >
        <article>
          <span>{historyAuditText.projectionDigest}</span>
          <code>{safeHistoryText(invariant.invariant.projectionDigest)}</code>
        </article>
        <article>
          <span>{historyAuditText.recomputedDigest}</span>
          <code>{safeHistoryText(invariant.invariant.recomputedDigest)}</code>
        </article>
        <article>
          <span>{historyAuditText.comparisonInputs}</span>
          <strong>{formatRawCompareInputBoundary(invariant)}</strong>
        </article>
        <article>
          <span>{historyAuditText.redactionPolicy}</span>
          <strong>
            {invariant.redaction.passed
              ? historyAuditText.sourceDataHidden
              : historyAuditText.checkFailed}
          </strong>
        </article>
      </div>
      <div
        className="history-compare-invariant-events"
        aria-label={historyAuditText.invariantEvents}
      >
        <div>
          <strong>{historyAuditText.invariantEvents}</strong>
          <small>
            {formatCompareAuditInvariantPage(invariant)}
            {historyAuditText.allComparisonInputsAreHidden}
          </small>
        </div>
        {invariantItems.length === 0 ? (
          <span className="redacted">{historyAuditText.noInvariantEventsAreVisible}</span>
        ) : (
          invariantItems.map((item) => (
            <HistoryCompareInvariantEventItem item={item} key={`${item.ordinal}-${item.eventId}`} />
          ))
        )}
      </div>
      <div className="history-compare-invariant-actions">
        <span className="readonly-action">
          <Activity size={16} />
          {historyAuditText.readOnlyInvariants}
        </span>
        <span className="readonly-action">
          <GitBranch size={16} />
          {historyAuditText.recalculationVerifiedByDigest}
        </span>
        <span className="readonly-action">
          <FileText size={16} />
          {historyAuditText.auditOpenOnPage}
        </span>
      </div>
    </div>
  );
}

function HistoryCompareInvariantHeading({
  invariant
}: {
  invariant: TestCaseHistoryComparePermissionAuditInvariant;
}) {
  return (
    <div className="history-compare-invariant-heading">
      <ShieldCheck size={16} />
      <span>
        <strong>{historyAuditText.permissionsAuditInvariants}</strong>
        <small>
          {historyAuditText.savedCheckResults} {historyCompareInvariantHeadingCopy(invariant)}
        </small>
      </span>
      <code>{formatCompareAuditInvariantState(invariant.state)}</code>
    </div>
  );
}

function HistoryCompareInvariantEventItem({
  item
}: {
  item: TestCaseHistoryComparePermissionAuditInvariantItem;
}) {
  return (
    <article>
      <span>
        <strong>
          {commonText.event} {formatListCount(item.ordinal + 1)}
        </strong>
        <small>
          {item.redacted ? historyAuditText.eventMetadataHidden : historyAuditText.eventMetadata}
        </small>
      </span>
      <code>{safeHistoryText(item.eventId, historyAuditText.eventHidden)}</code>
    </article>
  );
}

function historyCompareInvariantHeadingCopy(
  invariant: TestCaseHistoryComparePermissionAuditInvariant
): string {
  if (invariant.state === "empty") {
    return historyAuditText.noInvariantCheckEventsYet;
  }
  if (invariant.state === "denied") {
    return historyAuditText.actorOrProjectPermissionsPrevent;
  }
  if (invariant.state === "partial") {
    return historyAuditText.onlySomeChecksAreAvailable;
  }

  return historyAuditText.checksRepeatabilityProjectPermissionsActor;
}

function formatCompareAuditInvariantState(
  state: TestCaseHistoryComparePermissionAuditInvariant["state"]
): string {
  if (state === "denied") {
    return historyAuditText.invariantsUnavailable;
  }
  if (state === "partial") {
    return historyAuditText.invariantsPartiallyAvailable;
  }
  if (state === "empty") {
    return historyAuditText.noInvariants;
  }

  return historyAuditText.invariantsReady;
}

function formatRawCompareInputBoundary(
  invariant: TestCaseHistoryComparePermissionAuditInvariant
): string {
  if (invariant.rawCompareInputs.included) {
    return historyAuditText.comparisonInputsHidden;
  }

  return historyAuditText.sourceItemsPreservedDigestsSource(
    formatListCount(invariant.rawCompareInputs.itemCount),
    formatListCount(invariant.rawCompareInputs.digestCount)
  );
}

function formatCompareAuditInvariantPage(
  invariant: TestCaseHistoryComparePermissionAuditInvariant
): string {
  const page = invariant.page ?? {
    hasMore: false,
    limit: invariant.items?.length ?? 0,
    offset: 0,
    returned: invariant.items?.length ?? 0,
    total: invariant.items?.length ?? 0
  };
  const start = page.returned === 0 ? 0 : page.offset + 1;
  const end = page.offset + page.returned;
  return historyAuditText.ofEvents(
    formatListCount(start),
    formatListCount(end),
    formatListCount(page.total),
    page.hasMore ? historyAuditText.moreAvailable : ""
  );
}

function historyCompareAuditHeadingCopy(
  state: TestCaseHistoryComparePermissionAudit["state"]
): string {
  if (state === "empty") {
    return historyAuditText.noPermissionsAuditRecordsYet;
  }

  return historyAuditText.sensitiveInputsPermissionCheckAre;
}

function formatCompareAuditState(state: TestCaseHistoryComparePermissionAudit["state"]): string {
  if (state === "denied") {
    return historyAuditText.auditUnavailable;
  }

  if (state === "partial") {
    return historyAuditText.auditPartiallyAvailable;
  }

  if (state === "empty") {
    return historyAuditText.noAuditData;
  }

  return historyAuditText.auditReady;
}

function formatCompareAuditSource(
  source: TestCaseHistoryComparePermissionAudit["source"] | undefined
): string {
  if (source === "rest-permission-audit") {
    return historyAuditText.permissionsAuditViaRest;
  }
  if (source === "mcp-permission-audit") {
    return historyAuditText.permissionsAuditViaMcp;
  }

  return historyAuditText.selectedTestCaseData;
}

function formatCompareAuditAccess(
  access: TestCaseHistoryComparePermissionAudit["access"] | undefined
): string {
  if (access === undefined) {
    return historyAuditText.testCasesReadReadOnly;
  }

  const scope = safeHistoryText(access.scope, "test-cases:read");
  const actorScope = access.actorScoped
    ? historyAuditText.actorScopeLowercase
    : historyAuditText.allActors;
  const projectScope = access.projectScoped
    ? historyAuditText.projectScopeLowercase
    : historyAuditText.workspaceScope;
  const mutation = access.mutation
    ? historyAuditText.mutationsEnabled
    : commonText.readOnlyLowercase;
  return `${scope} / ${projectScope} / ${actorScope} / ${mutation}`;
}

function formatCompareAuditRecordPage(
  page: NonNullable<TestCaseHistoryComparePermissionAudit["page"]>
): string {
  const start = page.returned === 0 ? 0 : page.offset + 1;
  const end = page.offset + page.returned;
  return historyAuditText.ofRecords(
    formatListCount(start),
    formatListCount(end),
    formatListCount(page.total),
    page.hasMore ? historyAuditText.moreAvailable : ""
  );
}

function formatCompareAuditDecision(
  decision: NonNullable<TestCaseHistoryComparePermissionAudit["records"]>[number]["decision"]
): string {
  if (decision === "denied") {
    return historyAuditText.accessAuditRecordDenied;
  }
  if (decision === "partial") {
    return historyAuditText.partialAuditRecord;
  }

  return historyAuditText.auditRecordReady;
}

function formatCompareAuditVisibleValue(
  value: TestCaseHistoryCompareValue,
  fallback: string
): string {
  if (typeof value !== "string") {
    return getCompareDisplayValue(value).text;
  }

  return safeHistoryText(value, fallback);
}

function formatCompareAuditReason(value: TestCaseHistoryCompareValue | undefined): string {
  if (value !== undefined && typeof value !== "string" && value.state === "denied") {
    return commonText.hiddenByPermissions;
  }

  return uiTerms.redacted;
}

function formatCompareAuditRedactedFields(fields: string[]): string {
  const safeFields = fields.filter((field) => !containsSensitiveHistoryCompareText(field));

  if (safeFields.length === 0) {
    return commonText.hiddenValues;
  }

  return safeFields.join(", ");
}
