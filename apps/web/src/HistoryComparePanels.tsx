import { uiTerms } from "./i18n/interfaceTerms.js";
import { commonText } from "./i18n/commonText.js";
import { historyText } from "./i18n/historyText.js";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  GitBranch,
  ShieldCheck
} from "lucide-react";
import type { ApiState } from "./api.js";
import type {
  TestCaseHistoryCompareAvailability,
  TestCaseHistoryCompareChange,
  TestCaseHistoryComparePage,
  TestCaseHistoryCompareScope
} from "./m1WorkspaceTypes.js";
import { EmptyState, formatListCount, StatusBadge } from "./workspaceCommon.js";
import { formatAuditDate } from "./workspaceDate.js";
import {
  HistoryComparePermissionAuditInvariantPanel,
  HistoryComparePermissionAuditPanel
} from "./HistoryCompareAudit.js";
import {
  containsSensitiveHistoryCompareText,
  getCompareDisplayValue,
  hiddenHistoryFields,
  historyCompareDenied,
  safeHistoryText
} from "./historyCompareValues.js";

export function TestCaseHistoryCompare({
  apiState,
  compare
}: {
  apiState: ApiState;
  compare: TestCaseHistoryComparePage;
}) {
  if (apiState.denied) return null;
  const state = historyCompareDenied(compare)
    ? "denied"
    : apiState.loading
      ? "loading"
      : apiState.error !== undefined
        ? "error"
        : (compare.availability?.state ?? "ready");
  const unavailable = state === "denied" || state === "loading" || state === "error";
  const hidden = unavailable ? new Set<string>() : hiddenHistoryFields(compare);
  const changes = unavailable ? [] : compare.changes.slice(0, Math.max(0, compare.limit));

  return (
    <section
      className="detail-section history-compare"
      aria-label={historyText.historyComparisonSelectedTestCase}
    >
      <div className="history-compare-title">
        <div>
          <h3>{historyText.changesBetweenLaunches}</h3>
          <p>{historyText.showingComparisonPageSelectedTest}</p>
        </div>
        <span className="readonly-action">
          <GitBranch size={16} />
          {historyText.readOnlyComparison}
        </span>
      </div>
      <HistoryCompareStateNotice state={state} apiError={apiState.error} />
      {unavailable ? (
        <div className="history-compare-unavailable">
          {state === "denied" && (
            <>
              <HistoryCompareScopePanel scope={compare.scope} denied />
              <HistoryComparePermissionAuditPanel audit={compare.permissionAudit} denied />
              {compare.availability?.reason === "insufficient_scope" && (
                <small>{historyText.insufficientPermissionsToCompare}</small>
              )}
            </>
          )}
          {state === "loading" && !compare.permissionAuditInvariant && (
            <HistoryComparePermissionAuditInvariantPanel loading invariant={undefined} />
          )}
        </div>
      ) : (
        <>
          <HistoryComparePoints compare={compare} hidden={hidden} />
          {compare.scope && <HistoryCompareScopePanel scope={compare.scope} hidden={hidden} />}
          <HistoryComparePermissionAuditPanel audit={compare.permissionAudit} />
          <HistoryComparePermissionAuditInvariantPanel
            invariant={compare.permissionAuditInvariant}
          />
          {state === "partial" && (
            <HistoryComparePartialPanel availability={compare.availability} scope={compare.scope} />
          )}
          {changes.length === 0 ? (
            <EmptyState
              title={historyText.noChangesBetweenSelectedLaunches}
              copy={historyText.statusDurationRetriesFlakinessParameters}
            />
          ) : (
            <div className="history-compare-list">
              {changes.map((change) => (
                <HistoryCompareChangeRow
                  change={change}
                  key={change.id}
                  masked={hidden.has(change.field)}
                />
              ))}
            </div>
          )}
          <div className="history-compare-footer">
            <span>{formatComparePageRange(compare, changes.length)}</span>
            {compare.hasMore && (
              <span className="readonly-action">
                <ChevronDown size={16} />
                {historyText.anotherPageComparisonResultsAvailable}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function HistoryCompareStateNotice({
  state,
  apiError
}: {
  state: TestCaseHistoryCompareAvailability["state"];
  apiError: string | undefined;
}) {
  if (state === "denied") {
    return (
      <section className="surface-state denied" aria-label={historyText.noPermissionToCompare}>
        <ShieldCheck size={17} />
        <span>
          <strong>{historyText.accessHistoryComparisonDenied}</strong>
          <small>{historyText.userOrProjectPermissionsPrevent}</small>
        </span>
      </section>
    );
  }
  if (state === "loading") {
    return (
      <section className="surface-state loading" role="status">
        <Clock3 size={17} />
        <strong>{historyText.loadingHistoryComparison}</strong>
      </section>
    );
  }
  if (state === "error") {
    return (
      <section className="surface-state offline" role="alert">
        <AlertTriangle size={17} />
        <span>
          <strong>
            {apiError === undefined
              ? historyText.historyComparisonUnavailable
              : apiError.toLowerCase().includes("fetch")
                ? commonText.apiUnavailable
                : commonText.apiError}
          </strong>
          <small>{historyText.comparisonRowsAreUnavailableTry}</small>
        </span>
      </section>
    );
  }
  if (state === "partial") {
    return (
      <section className="surface-state partial" aria-label={historyText.partialComparison}>
        <AlertTriangle size={17} />
        <strong>{historyText.historyComparisonPartiallyAvailable}</strong>
      </section>
    );
  }
  return (
    <section className="surface-state ready" aria-label={historyText.comparisonStatus}>
      <CheckCircle2 size={17} />
      <strong>{historyText.historyComparisonReady}</strong>
    </section>
  );
}

function HistoryComparePartialPanel({
  availability,
  scope
}: {
  availability: TestCaseHistoryCompareAvailability | undefined;
  scope: TestCaseHistoryCompareScope | undefined;
}) {
  const fields = new Set(
    [
      ...(availability?.unavailable ?? []),
      ...(scope?.redactionApplied ? scope.redactedFields : [])
    ].filter((field) => !containsSensitiveHistoryCompareText(field))
  );
  return (
    <div className="history-compare-partial" aria-label={historyText.unavailableComparisonFields}>
      <AlertTriangle size={16} />
      <span>
        <strong>{historyText.someDataIsUnavailable}</strong>
        <small>{historyText.someComparisonFieldsAreUnavailable}</small>
      </span>
      <div>
        {Array.from(fields, (field) => (
          <code className="redacted" key={field}>
            {field}
          </code>
        ))}
      </div>
    </div>
  );
}

function formatComparePageRange(
  compare: TestCaseHistoryComparePage,
  renderedChanges: number
): string {
  if (compare.total === 0 || renderedChanges === 0) {
    return historyText.noChangesOnPage;
  }

  return historyText.changesOf(
    formatListCount(compare.offset + 1),
    formatListCount(compare.offset + renderedChanges),
    formatListCount(compare.total)
  );
}

function HistoryComparePoints({
  compare,
  hidden
}: {
  compare: TestCaseHistoryComparePage;
  hidden: Set<string>;
}) {
  return (
    <div className="history-compare-points" aria-label={historyText.launchesBeingCompared}>
      <HistoryComparePoint label={historyText.previous} point={compare.from} hidden={hidden} />
      <HistoryComparePoint label={historyText.current} point={compare.to} hidden={hidden} />
    </div>
  );
}

function HistoryComparePoint({
  label,
  hidden,
  point
}: {
  label: string;
  hidden: Set<string>;
  point: TestCaseHistoryComparePage["from"];
}) {
  return (
    <article>
      <span>{label}</span>
      <strong>
        {hidden.has("launchName") ? uiTerms.redacted : safeHistoryText(point.launchName)}
      </strong>
      {!hidden.has("startedAt") && (
        <small>{safeHistoryText(formatAuditDate(point.startedAt))}</small>
      )}
      <div>
        {!hidden.has("status") && <StatusBadge status={point.status} />}
        {!hidden.has("duration") && <span>{safeHistoryText(point.duration)}</span>}
        {!hidden.has("retry") && (
          <span>
            {point.retry} {historyText.retries}
          </span>
        )}
        {!hidden.has("flaky") && <span>{point.flaky ? commonText.flaky : historyText.stable}</span>}
        {(["branch", "build", "executor"] as const).map((field) => {
          const value = point[field];
          return value !== undefined && !hidden.has(field) ? (
            <span key={field}>{safeHistoryText(value)}</span>
          ) : null;
        })}
      </div>
    </article>
  );
}

function HistoryCompareScopePanel({
  scope,
  hidden,
  denied = false
}: {
  scope: TestCaseHistoryCompareScope | undefined;
  hidden?: Set<string>;
  denied?: boolean;
}) {
  const permissionText = denied
    ? historyText.accessDenied
    : scope?.permission === "redacted"
      ? historyText.readAccessGrantedRedactions
      : historyText.readAccessGranted;
  const redactionText = denied
    ? commonText.hiddenByPermissions
    : scope?.redactionApplied === true
      ? historyText.redactedFields(
          scope.redactedFields
            .filter((field) => !containsSensitiveHistoryCompareText(field))
            .join(", ") || commonText.hiddenValues
        )
      : historyText.noRedactionsApplied;

  return (
    <div className="history-compare-scope" aria-label={historyText.historyComparisonPermissions}>
      <article>
        <span>{historyText.comparisonActor}</span>
        <strong>
          {denied
            ? commonText.hiddenByPermissions
            : getCompareDisplayValue(scope?.actor ?? commonText.unspecified, hidden?.has("actor"))
                .text}
        </strong>
      </article>
      <article>
        <span>{commonText.project}</span>
        <strong>
          {denied
            ? commonText.hiddenByPermissions
            : getCompareDisplayValue(
                scope?.project ?? commonText.currentProject,
                hidden?.has("project")
              ).text}
        </strong>
      </article>
      <article>
        <span>{commonText.accessPermissions}</span>
        <strong>{permissionText}</strong>
      </article>
      <article>
        <span>{commonText.redaction}</span>
        <strong>{redactionText}</strong>
      </article>
    </div>
  );
}

function HistoryCompareChangeRow({
  change,
  masked
}: {
  change: TestCaseHistoryCompareChange;
  masked: boolean;
}) {
  const before = getCompareDisplayValue(change.before, masked);
  const after = getCompareDisplayValue(change.after, masked);

  return (
    <article className={`impact-${change.impact}`}>
      <AlertTriangle size={16} />
      <span>
        <strong>{formatCompareChangeLabel(change.field)}</strong>
        <small>{formatCompareField(change.field)}</small>
      </span>
      <code className={before.className}>{before.text}</code>
      <ChevronRight size={15} />
      <code className={after.className}>{after.text}</code>
      <em>{formatCompareImpact(change.impact)}</em>
    </article>
  );
}

function formatCompareImpact(impact: TestCaseHistoryCompareChange["impact"]): string {
  if (impact === "high") {
    return historyText.highImpact;
  }
  if (impact === "medium") {
    return historyText.mediumImpact;
  }

  return historyText.lowImpact;
}

function formatCompareChangeLabel(field: TestCaseHistoryCompareChange["field"]): string {
  const labels: Record<TestCaseHistoryCompareChange["field"], string> = {
    branchBuild: historyText.branchAndBuildChanged,
    defectSignature: historyText.defectSignatureChanged,
    duration: historyText.durationChanged,
    executor: historyText.executorChanged,
    flaky: historyText.flakinessFlagChanged,
    labels: historyText.labelsChanged,
    parameters: historyText.parametersChanged,
    retry: historyText.retryPolicyChanged,
    status: historyText.statusChanged,
    statusDetails: historyText.statusDetailsChanged
  };
  return labels[field];
}

function formatCompareField(field: TestCaseHistoryCompareChange["field"]): string {
  const labels: Record<TestCaseHistoryCompareChange["field"], string> = {
    branchBuild: historyText.branchAndBuild,
    defectSignature: historyText.defectSignature,
    duration: commonText.duration,
    executor: commonText.assignee,
    flaky: historyText.flakinessFlag,
    labels: commonText.labels,
    parameters: commonText.parameters,
    retry: historyText.retryPolicy,
    status: commonText.status,
    statusDetails: historyText.statusDetails
  };

  return labels[field];
}
