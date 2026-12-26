import { attachmentsText } from "./i18n/attachmentsText.js";
import { commonText } from "./i18n/commonText.js";
import {
  Activity,
  AlertTriangle,
  Clock3,
  FileJson,
  ShieldCheck,
  SlidersHorizontal
} from "lucide-react";

import type {
  ApiState,
  AttachmentPreviewRetentionApiState,
  AttachmentPreviewRetentionDryRunScheduleApiState,
  AttachmentPreviewRetentionDryRunScheduleBatch,
  AttachmentPreviewRetentionDryRunScheduleDiagnostic,
  AttachmentPreviewRetentionDryRunScheduleRead,
  AttachmentPreviewRetentionItem,
  AttachmentPreviewRetentionPreviewRead,
  RuntimeUiState
} from "./api.js";
import {
  EmptyState,
  formatBytes,
  ProjectionStateMessage,
  ReadOnlyAction
} from "./workspaceCommon.js";
import { getSafeDeniedMessage } from "./apiPermissions.js";
import { sanitizeSafeText } from "./workspaceSanitizers.js";
export function AttachmentPreviewRetentionPanel({
  apiState,
  compact = false,
  showSchedule = false,
  context
}: {
  apiState: ApiState;
  compact?: boolean;
  showSchedule?: boolean;
  context: string;
}) {
  const state = getAttachmentPreviewRetentionState(apiState);

  return (
    <section
      className={`attachment-retention-panel ${state.state} ${compact ? "compact" : ""}`}
      aria-label={attachmentsText.attachmentPreviewRetentionFor(context)}
    >
      <div className="section-heading compact">
        <div>
          <span className="eyebrow">{attachmentsText.attachmentPreviewRetention}</span>
          <h3>{attachmentRetentionTitle(state)}</h3>
        </div>
        <span className={`runtime-state ${attachmentRetentionRuntimeState(state.state)}`}>
          {state.state}
        </span>
      </div>

      {state.state === "ready" || state.state === "empty" ? (
        <AttachmentPreviewRetentionReadout data={state.data} />
      ) : state.state === "loading" ? (
        <ProjectionStateMessage
          icon={<Clock3 size={17} />}
          title={attachmentsText.loadingRetention}
          copy={attachmentsText.descriptorReadinessCountsWillAppear}
        />
      ) : state.state === "denied" ? (
        <ProjectionStateMessage
          icon={<ShieldCheck size={17} />}
          title={attachmentsText.accessRetentionPreviewDenied}
          copy={attachmentsText.attachmentNamesObjectReferencesProvider(
            sanitizeSafeText(state.message)
          )}
        />
      ) : state.state === "error" ? (
        <ProjectionStateMessage
          icon={<AlertTriangle size={17} />}
          title={attachmentsText.retentionPreviewUnavailable}
          copy={attachmentsText.existingLaunchDataAttachmentsRemain(
            sanitizeSafeText(state.message)
          )}
        />
      ) : null}

      {showSchedule ? (
        <AttachmentPreviewRetentionDryRunSchedulePanel apiState={apiState} compact={compact} />
      ) : null}

      <div
        className="retention-actions"
        aria-label={attachmentsText.retentionPreviewActions(context)}
      >
        <ReadOnlyAction
          icon={<Activity size={16} />}
          label={attachmentsText.retentionPreviewFromApi}
        />
        <ReadOnlyAction
          icon={<SlidersHorizontal size={16} />}
          label={attachmentsText.workerEnforcesPolicy}
        />
        <ReadOnlyAction
          icon={<FileJson size={16} />}
          label={attachmentsText.reportDataAlreadyRedacted}
        />
      </div>
    </section>
  );
}

function AttachmentPreviewRetentionDryRunSchedulePanel({
  apiState,
  compact = false
}: {
  apiState: ApiState;
  compact?: boolean;
}) {
  const state = getAttachmentPreviewRetentionDryRunScheduleState(apiState);

  if (state === undefined) {
    return null;
  }

  return (
    <section
      className={`retention-schedule-panel ${state.state} ${compact ? "compact" : ""}`}
      aria-label={attachmentsText.dryRunScheduleEvidenceAttachment}
    >
      <div className="retention-schedule-heading">
        <div>
          <span className="eyebrow">{attachmentsText.dryRunScheduleEvidence}</span>
          <h4>{attachmentRetentionScheduleTitle(state)}</h4>
        </div>
        <span className={`runtime-state ${attachmentRetentionScheduleRuntimeState(state.state)}`}>
          {state.state}
        </span>
      </div>

      {state.state === "ready" || state.state === "partial" || state.state === "empty" ? (
        <AttachmentPreviewRetentionDryRunScheduleReadout data={state.data} />
      ) : state.state === "loading" ? (
        <ProjectionStateMessage
          icon={<Clock3 size={17} />}
          title={attachmentsText.loadingSchedule}
          copy={attachmentsText.descriptorBatchMetadataWillAppear}
        />
      ) : state.state === "denied" ? (
        <ProjectionStateMessage
          icon={<ShieldCheck size={17} />}
          title={attachmentsText.accessDryRunScheduleDenied}
          copy={attachmentsText.scheduleScopeDescriptorReferencesRemain(
            sanitizeSafeText(state.message)
          )}
        />
      ) : state.state === "error" ? (
        <ProjectionStateMessage
          icon={<AlertTriangle size={17} />}
          title={attachmentsText.dryRunScheduleUnavailable}
          copy={attachmentsText.retentionSettingsRemainDisabledDeletion(
            sanitizeSafeText(state.message)
          )}
        />
      ) : null}
    </section>
  );
}

function AttachmentPreviewRetentionDryRunScheduleReadout({
  data
}: {
  data: AttachmentPreviewRetentionDryRunScheduleRead;
}) {
  const visibleBatches = data.batches.slice(
    0,
    Math.max(0, Math.min(data.page.limit, data.page.returned || data.batches.length, 3))
  );
  const visibleDiagnostics = data.diagnostics.slice(0, 3);
  const visibleDescriptorSteps = getSafeRetentionScheduleDescriptorSteps(
    data.summary.plannedOperations
  );

  return (
    <>
      <div className="retention-schedule-grid" aria-label={attachmentsText.dryRunScheduleContract}>
        <RetentionFact
          label={attachmentsText.scope}
          value={sanitizeRetentionScheduleValue(data.boundary.scope)}
        />
        <RetentionFact
          label={commonText.launch}
          value={sanitizeRetentionScheduleValue(data.scope.launchId)}
        />
        <RetentionFact
          label={attachmentsText.batches}
          value={attachmentsText.of(data.page.returned, data.page.total)}
        />
        <RetentionFact
          label={attachmentsText.scheduled}
          value={data.summary.scheduledDescriptorCount ?? 0}
        />
        <RetentionFact
          label={commonText.rawData}
          value={
            data.boundary.rawMaterialReturned ? attachmentsText.blocked : attachmentsText.hidden
          }
        />
        <RetentionFact
          label={commonText.readMode}
          value={
            data.execution.readOnly && data.execution.dryRun
              ? attachmentsText.readOnlyDryRun
              : attachmentsText.blocked
          }
        />
        <RetentionFact
          label={attachmentsText.deletion}
          value={
            data.execution.workerExecutionAllowed ? commonText.blocked : commonText.noLowercase
          }
        />
        <RetentionFact
          label={attachmentsText.providerChanges}
          value={
            data.execution.providerActions
              ? attachmentsText.blockedLowercase
              : commonText.noLowercase
          }
        />
      </div>

      <div className="retention-schedule-copy">{attachmentsText.dryRunMetadataCoversOnly}</div>

      {visibleDescriptorSteps.length > 0 ? (
        <div
          className="retention-schedule-steps"
          aria-label={attachmentsText.dryRunDescriptorSteps}
        >
          {visibleDescriptorSteps.map((step) => (
            <span key={step}>{step}</span>
          ))}
        </div>
      ) : null}

      <div
        className="retention-schedule-batches"
        aria-label={attachmentsText.dryRunScheduleBatches}
      >
        {visibleBatches.map((batch) => (
          <AttachmentPreviewRetentionDryRunBatchRow batch={batch} key={batch.batchDigest} />
        ))}
        {visibleBatches.length === 0 ? (
          <EmptyState
            title={attachmentsText.noBatchesDryRunSchedule}
            copy={attachmentsText.descriptorOnlyDryRunSchedule}
          />
        ) : null}
      </div>

      {visibleDiagnostics.length > 0 ? (
        <div
          className="retention-schedule-diagnostics"
          aria-label={attachmentsText.dryRunScheduleDiagnostics}
        >
          {visibleDiagnostics.map((diagnostic, index) => (
            <AttachmentPreviewRetentionDryRunDiagnosticRow
              diagnostic={diagnostic}
              key={`${diagnostic.code}-${index}`}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function AttachmentPreviewRetentionDryRunBatchRow({
  batch
}: {
  batch: AttachmentPreviewRetentionDryRunScheduleBatch;
}) {
  const visibleRefs = (batch.descriptorRefs ?? [])
    .map((ref) => sanitizeRetentionScheduleValue(ref))
    .filter((ref) => ref !== "[redacted]")
    .slice(0, 2);

  return (
    <article className="retention-schedule-batch">
      <Clock3 size={17} />
      <span>
        <strong>
          {attachmentsText.batch} {batch.index + 1}
        </strong>
        <small>
          {batch.descriptorCount} {attachmentsText.descriptorsDelay}{" "}
          {batch.scheduledAfterMinutes ?? 0} {attachmentsText.minLimit}{" "}
          {batch.maxCount ?? attachmentsText.capped}
        </small>
        <small>
          {visibleRefs.length > 0
            ? visibleRefs.join(", ")
            : attachmentsText.referencesHidden(batch.omittedDescriptorRefCount ?? 0)}
        </small>
      </span>
      <em>{sanitizeRetentionScheduleValue(batch.batchDigest)}</em>
    </article>
  );
}

function AttachmentPreviewRetentionDryRunDiagnosticRow({
  diagnostic
}: {
  diagnostic: AttachmentPreviewRetentionDryRunScheduleDiagnostic;
}) {
  return (
    <article className={diagnostic.severity === "error" ? "blocked" : "waiting"}>
      {diagnostic.severity === "error" ? <AlertTriangle size={17} /> : <ShieldCheck size={17} />}
      <span>
        <strong>{sanitizeRetentionScheduleValue(diagnostic.code)}</strong>
        <small>
          {sanitizeRetentionScheduleValue(
            diagnostic.message ?? attachmentsText.diagnosticDetailsRedacted
          )}
        </small>
      </span>
      <em>{diagnostic.retryable ? attachmentsText.retryable : attachmentsText.stable}</em>
    </article>
  );
}

function AttachmentPreviewRetentionReadout({
  data
}: {
  data: AttachmentPreviewRetentionPreviewRead;
}) {
  const visibleItems = data.items.slice(0, 3);

  return (
    <>
      <div
        className="retention-summary-grid"
        aria-label={attachmentsText.attachmentPreviewRetentionCounts}
      >
        <RetentionFact label={attachmentsText.descriptors} value={data.summary.descriptorCount} />
        <RetentionFact
          label={attachmentsText.eligibleForCleanup}
          value={data.summary.cleanupEligibleDescriptorCount}
        />
        <RetentionFact
          label={attachmentsText.retained}
          value={data.summary.retainedDescriptorCount}
        />
        <RetentionFact
          label={attachmentsText.protected}
          value={data.summary.preservedDescriptorCount}
        />
        <RetentionFact
          label={attachmentsText.evidencePreserved}
          value={data.summary.evidenceDescriptorCount}
        />
        <RetentionFact
          label={attachmentsText.invalidDescriptors}
          value={data.summary.invalidDescriptorCount}
        />
      </div>

      <div
        className="retention-contract-grid"
        aria-label={attachmentsText.retentionPreviewReadContract}
      >
        <RetentionFact label={attachmentsText.scope} value={data.boundary.scope} />
        <RetentionFact
          label={attachmentsText.launchStatus}
          value={data.boundary.eligibleLaunchStatus}
        />
        <RetentionFact label={attachmentsText.readAccess} value={data.access.scope} />
        <RetentionFact
          label={attachmentsText.changes}
          value={data.access.mutation ? attachmentsText.enabled : attachmentsText.disabled}
        />
        <RetentionFact
          label={attachmentsText.cleanupStarted}
          value={data.execution.deletionStarted ? commonText.yesLowercase : commonText.noLowercase}
        />
        <RetentionFact
          label={attachmentsText.providerActions}
          value={data.execution.providerActions ? commonText.yesLowercase : commonText.noLowercase}
        />
      </div>

      <div className="retention-copy">{attachmentsText.retentionPreviewClosedLaunchesShows}</div>

      <div
        className="retention-item-list"
        aria-label={attachmentsText.attachmentPreviewRetentionReadiness}
      >
        {visibleItems.map((item) => (
          <AttachmentPreviewRetentionItemRow item={item} key={item.id} />
        ))}
        {visibleItems.length === 0 ? (
          <EmptyState
            title={attachmentsText.noRetentionCandidates}
            copy={attachmentsText.previewClosedLaunchReturnedNo}
          />
        ) : null}
      </div>
    </>
  );
}

function RetentionFact({ label, value }: { label: string; value: number | string }) {
  return (
    <article>
      <span>{label}</span>
      <strong>{sanitizeSafeText(String(value))}</strong>
    </article>
  );
}

function AttachmentPreviewRetentionItemRow({ item }: { item: AttachmentPreviewRetentionItem }) {
  return (
    <article className={item.status}>
      {item.status === "cleanup_eligible" ? (
        <AlertTriangle size={17} />
      ) : item.status === "preserved" ? (
        <ShieldCheck size={17} />
      ) : (
        <Clock3 size={17} />
      )}
      <span>
        <strong>{formatAttachmentRetentionStatus(item.status)}</strong>
        <small>
          {sanitizeSafeText(item.previewDescriptorId)} /{" "}
          {sanitizeSafeText(item.retention.policyClass)}
        </small>
        <small>
          {item.retention.cleanupEligibility.eligible
            ? attachmentsText.eligible
            : attachmentsText.retainedLowercase}{" "}
          {attachmentsText.dueTo} {sanitizeSafeText(item.retention.cleanupEligibility.reason)}
          {attachmentsText.cleanup} {item.cleanupEligibleAt ?? attachmentsText.notScheduled}
        </small>
      </span>
      <em>
        {formatBytes(item.descriptor.previewBytes)} {attachmentsText.previewPrefix}{" "}
        {formatBytes(item.descriptor.originalBytes)} {attachmentsText.original}
      </em>
    </article>
  );
}

function getAttachmentPreviewRetentionState(
  apiState: ApiState
): AttachmentPreviewRetentionApiState {
  if (apiState.attachmentPreviewRetention !== undefined) {
    return apiState.attachmentPreviewRetention;
  }
  if (apiState.loading) {
    return { state: "loading" };
  }
  if (apiState.denied !== undefined) {
    return {
      message: getSafeDeniedMessage(apiState.denied),
      state: "denied"
    };
  }
  if (apiState.error !== undefined) {
    return {
      message: apiState.error,
      state: "error"
    };
  }

  return {
    data: emptyAttachmentPreviewRetentionRead(),
    state: "empty"
  };
}

function getAttachmentPreviewRetentionDryRunScheduleState(
  apiState: ApiState
): AttachmentPreviewRetentionDryRunScheduleApiState | undefined {
  return apiState.attachmentPreviewRetentionSchedule;
}

function emptyAttachmentPreviewRetentionRead(): AttachmentPreviewRetentionPreviewRead {
  return {
    kind: "attachment-preview-retention-preview",
    launch: {
      id: "demo-closed-launch",
      projectId: "demo-project",
      status: "closed",
      closedAt: null
    },
    access: {
      scope: "artifacts:read",
      projectScoped: true,
      mutation: false,
      redacted: true
    },
    execution: {
      deletionStarted: false,
      deletionMutation: false,
      providerActions: false,
      objectStorageTouched: false
    },
    boundary: {
      scope: "closed-launch",
      eligibleLaunchStatus: "closed",
      descriptorSource: "artifact-preview-descriptor-read-model",
      rawMaterialReturned: false
    },
    page: {
      limit: 3,
      cursor: null,
      offset: 0,
      returned: 0,
      total: 0,
      nextCursor: null,
      hasMore: false
    },
    summary: {
      descriptorCount: 0,
      cleanupEligibleDescriptorCount: 0,
      retainedDescriptorCount: 0,
      preservedDescriptorCount: 0,
      evidenceDescriptorCount: 0,
      legalHoldPlaceholderCount: 0,
      invalidDescriptorCount: 0
    },
    items: []
  };
}

function attachmentRetentionTitle(state: AttachmentPreviewRetentionApiState): string {
  if (state.state === "ready") {
    return attachmentsText.retentionPreviewReady;
  }
  if (state.state === "loading") {
    return attachmentsText.loadingRetentionPreview;
  }
  if (state.state === "error") {
    return attachmentsText.retentionPreviewUnavailable;
  }
  if (state.state === "denied") {
    return attachmentsText.accessRetentionPreviewDenied;
  }

  return attachmentsText.noRetentionCandidates;
}

function attachmentRetentionRuntimeState(
  state: AttachmentPreviewRetentionApiState["state"]
): RuntimeUiState {
  if (state === "ready") {
    return "ready";
  }
  if (state === "loading" || state === "empty") {
    return "waiting";
  }
  return "blocked";
}

function attachmentRetentionScheduleTitle(
  state: AttachmentPreviewRetentionDryRunScheduleApiState
): string {
  if (state.state === "ready") {
    return attachmentsText.dryRunScheduleReady;
  }
  if (state.state === "partial") {
    return attachmentsText.dryRunSchedulePartiallyAvailable;
  }
  if (state.state === "loading") {
    return attachmentsText.loadingDryRunSchedule;
  }
  if (state.state === "error") {
    return attachmentsText.dryRunScheduleUnavailable;
  }
  if (state.state === "denied") {
    return attachmentsText.accessDryRunScheduleDenied;
  }

  return attachmentsText.noBatchesDryRunSchedule;
}

function attachmentRetentionScheduleRuntimeState(
  state: AttachmentPreviewRetentionDryRunScheduleApiState["state"]
): RuntimeUiState {
  if (state === "ready") {
    return "ready";
  }
  if (state === "partial" || state === "loading" || state === "empty") {
    return "waiting";
  }
  return "blocked";
}

function getSafeRetentionScheduleDescriptorSteps(operations: string[] | undefined): string[] {
  const allowed = new Set([
    "artifact.preview.retention.classify",
    "artifact.preview.retention.dry-run.schedule"
  ]);

  return (operations ?? [])
    .filter((operation) => allowed.has(operation))
    .map((operation) => sanitizeRetentionScheduleValue(operation));
}

function sanitizeRetentionScheduleValue(value: string): string {
  return sanitizeSafeText(value);
}

function formatAttachmentRetentionStatus(status: AttachmentPreviewRetentionItem["status"]): string {
  if (status === "cleanup_eligible") {
    return attachmentsText.eligibleForRemoval;
  }
  if (status === "preserved") {
    return attachmentsText.protectedStatus;
  }
  return attachmentsText.retainedStatus;
}
