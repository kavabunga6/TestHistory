import { commonText } from "./i18n/commonText.js";
import { jobsText } from "./i18n/jobsText.js";
import {
  Activity,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Clock3,
  FileJson,
  FileText,
  MoreHorizontal,
  Paperclip,
  ShieldCheck,
  UploadCloud
} from "lucide-react";

import type {
  ArchiveDiagnosticReplayFixtureEvidence,
  ArchiveIntakeUiModel,
  RuntimeTimelineStep,
  RuntimeUiModel,
  RuntimeUiState
} from "./api.js";
import { ReadOnlyAction } from "./workspaceCommon.js";
export function RuntimeOperationsPanel({ model }: { model: RuntimeUiModel }) {
  return (
    <section className="runtime-panel" aria-label={jobsText.workerOperations}>
      <div className="section-heading">
        <div>
          <span className="eyebrow">{jobsText.processing}</span>
          <h2>{jobsText.launchLifecycleQueueReadiness}</h2>
        </div>
        <span className="ready-pill">{jobsText.readOnlyDiagnostics}</span>
      </div>

      <RuntimeTimeline title={jobsText.launchLifecycle} steps={model.lifecycle} />
      <RuntimeTimeline title={jobsText.resultUploadAndProcessing} steps={model.pipeline} compact />

      <div className="runtime-grid">
        <ArtifactCleanupReadiness model={model} />
        <QueueWorkerStatus model={model} />
      </div>
    </section>
  );
}

function RuntimeTimeline({
  title,
  steps,
  compact = false
}: {
  title: string;
  steps: RuntimeTimelineStep[];
  compact?: boolean;
}) {
  return (
    <section className={`runtime-timeline ${compact ? "compact" : ""}`}>
      <div className="runtime-subheading">
        <h3>{title}</h3>
        <span>
          {steps.length} {jobsText.statesInTheModel}
        </span>
      </div>
      <div className="runtime-steps">
        {steps.map((step) => (
          <article className={`runtime-step ${step.state}`} key={step.id}>
            <RuntimeStateIcon state={step.state} />
            <div>
              <strong>{step.label}</strong>
              <span>{step.description}</span>
              <small>{step.meta}</small>
            </div>
            <RuntimeStateBadge state={step.state} />
          </article>
        ))}
      </div>
    </section>
  );
}

function ArtifactCleanupReadiness({ model }: { model: RuntimeUiModel }) {
  return (
    <article className={`runtime-card cleanup-card ${model.cleanup.state}`}>
      <div className="runtime-card-title">
        <Paperclip size={18} />
        <div>
          <span>{jobsText.artifactCleanup}</span>
          <strong>{model.cleanup.label}</strong>
        </div>
        <RuntimeStateBadge state={model.cleanup.state} />
      </div>
      <div className="readiness-grid">
        <RuntimeFact label={commonText.retention} value={model.cleanup.retention} />
        <RuntimeFact label={jobsText.index} value={model.cleanup.storage} />
        <RuntimeFact label={jobsText.queue} value={model.cleanup.queue} />
      </div>
    </article>
  );
}

function QueueWorkerStatus({ model }: { model: RuntimeUiModel }) {
  return (
    <article className="runtime-card queue-card">
      <div className="runtime-card-title">
        <Boxes size={18} />
        <div>
          <span>{jobsText.queuesAndWorkers}</span>
          <strong>{jobsText.apiReadiness}</strong>
        </div>
        <span className="ready-pill">{jobsText.limitedDiagnostics}</span>
      </div>

      <div className="worker-list">
        {model.workers.map((worker) => (
          <div className={`worker-row ${worker.state}`} key={worker.id}>
            <RuntimeStateIcon state={worker.state} />
            <span>
              <strong>{worker.label}</strong>
              <small>{worker.detail}</small>
            </span>
            <em>
              {worker.value}
              {worker.wip ? (
                <span className="ready-pill">{commonText.readOnlyLowercase}</span>
              ) : null}
            </em>
          </div>
        ))}
      </div>

      <div className="queue-list">
        {model.queues.map((queue) => (
          <div
            aria-disabled={queue.wip ? "true" : undefined}
            className={`queue-chip ${queue.state} ${queue.wip ? "readonly-surface" : ""}`}
            key={queue.name}
            title={queue.detail}
          >
            <span>{queue.name}</span>
            <small>{formatQueueScope(queue.scope)}</small>
            {queue.wip ? <span className="ready-pill">{commonText.readOnlyLowercase}</span> : null}
          </div>
        ))}
      </div>
    </article>
  );
}

export function ArchiveIntakeStatusPanel({
  context,
  model
}: {
  context: string;
  model: ArchiveIntakeUiModel;
}) {
  const visibleWorkerDiagnostics = model.workerDiagnostics.slice(0, model.workerDiagnosticLimit);

  return (
    <section
      className={`archive-status-panel ${model.state}`}
      aria-label={jobsText.archiveIntakeStatus(context)}
    >
      <div className="archive-status-heading">
        <div>
          <span className="eyebrow">
            {context}
            {jobsText.archiveUpload}
          </span>
          <h2>{model.label}</h2>
          <p>{model.copy}</p>
        </div>
        <span className={`runtime-state ${archiveRuntimeState(model.state)}`}>
          {formatArchivePanelState(model.state)}
        </span>
      </div>

      <div className="archive-read-meta" aria-label={jobsText.archiveReadMetadata(context)}>
        <RuntimeFact label={commonText.project} value={model.readMetadata.project} />
        <RuntimeFact label={commonText.author} value={model.readMetadata.actor} />
        <RuntimeFact label={commonText.access} value={model.readMetadata.access} />
        <RuntimeFact label={commonText.launch} value={model.readMetadata.launch} />
        <RuntimeFact label={commonText.readMode} value={model.readMetadata.readOnly} />
        <RuntimeFact label={jobsText.boundaries} value={model.readMetadata.bounded} />
      </div>

      <div className="archive-diagnostics" aria-label={jobsText.archiveDiagnostics(context)}>
        {model.diagnostics.map((diagnostic) => (
          <article className={diagnostic.state} key={diagnostic.id}>
            <RuntimeStateIcon state={diagnostic.state} />
            <span>
              <strong>{diagnostic.label}</strong>
              <small>{diagnostic.detail}</small>
            </span>
            <em>{diagnostic.value}</em>
          </article>
        ))}
      </div>

      {model.archiveJobs.length > 0 ? (
        <div className="archive-job-list" aria-label={jobsText.archiveUploadStatuses(context)}>
          {model.archiveJobs.map((job) => (
            <article className={`archive-job-row ${job.state}`} key={job.id}>
              <RuntimeStateIcon state={job.state} />
              <span>
                <strong>{job.archiveName}</strong>
                <small>
                  {job.id} / {job.status} / {job.phase}
                </small>
              </span>
              <em>{job.entries}</em>
              <em>{job.progress}</em>
              <small>{job.worker}</small>
              <small>
                {job.diagnostics} {jobsText.diagnostics}
              </small>
            </article>
          ))}
        </div>
      ) : null}

      <div className="archive-worker-card">
        <div className="runtime-subheading">
          <h3>{jobsText.limitedWorkerDiagnostics}</h3>
          <span>
            {commonText.showing} {visibleWorkerDiagnostics.length} {commonText.of}{" "}
            {model.workerDiagnostics.length}
          </span>
        </div>
        <div className="archive-worker-list">
          {visibleWorkerDiagnostics.map((worker) => (
            <article
              aria-disabled={worker.wip ? "true" : undefined}
              className={`archive-worker-row ${worker.state}`}
              key={worker.id}
            >
              <RuntimeStateIcon state={worker.state} />
              <span>
                <strong>{worker.label}</strong>
                <small>{worker.detail}</small>
              </span>
              <em>
                {worker.value}
                {worker.wip ? (
                  <span className="ready-pill">{commonText.readOnlyLowercase}</span>
                ) : null}
              </em>
            </article>
          ))}
        </div>
      </div>

      <ArchiveDiagnosticReplayFixtureEvidencePanel evidence={model.fixtureEvidence} />

      <div className="archive-actions" aria-label={jobsText.archiveActions(context)}>
        <ReadOnlyAction icon={<UploadCloud size={16} />} label={jobsText.uploadViaApi} />
        <ReadOnlyAction icon={<FileJson size={16} />} label={jobsText.retryViaWorkerQueue} />
        <ReadOnlyAction
          icon={<MoreHorizontal size={16} />}
          label={jobsText.diagnosticsWithoutChanges}
        />
      </div>
    </section>
  );
}

function formatArchivePanelState(state: ArchiveIntakeUiModel["state"]): string {
  const labels: Record<ArchiveIntakeUiModel["state"], string> = {
    denied: commonText.accessDenied,
    empty: commonText.empty,
    error: commonText.errorLowercase,
    loading: commonText.loading,
    partial: commonText.partial,
    ready: commonText.readyLowercase
  };

  return labels[state];
}

function ArchiveDiagnosticReplayFixtureEvidencePanel({
  evidence
}: {
  evidence: ArchiveDiagnosticReplayFixtureEvidence;
}) {
  const canRenderFixturePage = evidence.state === "ready" || evidence.state === "partial";
  const visibleCards = canRenderFixturePage ? evidence.cards.slice(0, evidence.cardLimit) : [];

  return (
    <section
      className={`archive-fixture-evidence ${evidence.state}`}
      aria-label={jobsText.syntheticReplayFixtureEvidence}
    >
      <div className="archive-fixture-heading">
        <div>
          <span className="eyebrow">{jobsText.diagnosticArchiveReplay}</span>
          <h3>{evidence.label}</h3>
          <p>{evidence.copy}</p>
        </div>
        <span className={`runtime-state ${archiveRuntimeState(evidence.state)}`}>
          {evidence.state}
        </span>
      </div>

      <ArchiveDiagnosticReplayFixtureStateNotice evidence={evidence} />

      <div className="archive-fixture-summary" aria-label={jobsText.archiveFixtureSummary}>
        <RuntimeFact label={jobsText.fixtures} value={evidence.summary.fixtures} />
        <RuntimeFact label={jobsText.digest} value={evidence.summary.digests} />
        <RuntimeFact label={commonText.files} value={evidence.summary.entries} />
        <RuntimeFact label={commonText.attempts} value={evidence.summary.attempts} />
        <RuntimeFact label={jobsText.mode} value={evidence.summary.readOnly} />
        <RuntimeFact label={commonText.rawData} value={evidence.summary.payload} />
        <RuntimeFact label={jobsText.boundaries} value={evidence.summary.bounds} />
      </div>

      {visibleCards.length > 0 ? (
        <div className="archive-fixture-list" aria-label={jobsText.archiveFixtureSummaries}>
          {visibleCards.map((fixture) => (
            <article className={`archive-fixture-card ${fixture.state}`} key={fixture.id}>
              <RuntimeStateIcon state={fixture.state} />
              <span>
                <strong>{fixture.name}</strong>
                <small>{fixture.scenario}</small>
                <small>{fixture.digest}</small>
              </span>
              <em>{fixture.expected}</em>
              <small>{fixture.replay}</small>
              <small>{fixture.payload}</small>
            </article>
          ))}
        </div>
      ) : (
        <ArchiveDiagnosticReplayFixtureEmptyState evidence={evidence} />
      )}

      {canRenderFixturePage ? (
        <div className="archive-actions compact" aria-label={jobsText.archiveFixtureActions}>
          <ReadOnlyAction icon={<FileJson size={16} />} label={jobsText.fixtureDetailsOnPage} />
          <ReadOnlyAction icon={<FileText size={16} />} label={jobsText.summaryRedacted} />
        </div>
      ) : null}
    </section>
  );
}

function ArchiveDiagnosticReplayFixtureStateNotice({
  evidence
}: {
  evidence: ArchiveDiagnosticReplayFixtureEvidence;
}) {
  if (evidence.state === "ready") {
    return (
      <section className="surface-state ready" aria-label={jobsText.fixtureReady}>
        <CheckCircle2 size={17} />
        <span>
          <strong>{jobsText.fixtureReadyToRead}</strong>
          <small>{jobsText.onlyRedactedCountsDigestScenario}</small>
        </span>
      </section>
    );
  }

  if (evidence.state === "partial") {
    return (
      <section className="surface-state partial" aria-label={jobsText.fixturePartiallyLoaded}>
        <AlertTriangle size={17} />
        <span>
          <strong>{jobsText.fixturePagePartiallyAvailable}</strong>
          <small>{jobsText.readModelLimitsVisibleRows}</small>
        </span>
      </section>
    );
  }

  if (evidence.state === "empty") {
    return (
      <section className="surface-state ready" aria-label={jobsText.emptyFixture}>
        <CheckCircle2 size={17} />
        <span>
          <strong>{jobsText.noMaterializedFixtureSummaries}</strong>
          <small>{jobsText.archiveUploadDiagnosticsAreAvailable}</small>
        </span>
      </section>
    );
  }

  if (evidence.state === "denied") {
    return (
      <section className="surface-state denied" aria-label={commonText.fixtureAccessDenied}>
        <ShieldCheck size={17} />
        <span>
          <strong>{jobsText.accessMaterializedFixtureDenied}</strong>
          <small>{jobsText.fixtureRowsDigestMemberProject}</small>
        </span>
      </section>
    );
  }

  if (evidence.state === "error") {
    return (
      <section className="surface-state offline" aria-label={jobsText.fixtureUnavailable}>
        <AlertTriangle size={17} />
        <span>
          <strong>{jobsText.cannotReadMaterializedFixture}</strong>
          <small>{jobsText.archiveReplayEvidenceHiddenUntil}</small>
        </span>
      </section>
    );
  }

  return (
    <section className="surface-state loading" aria-label={jobsText.loadingFixture}>
      <Clock3 size={17} />
      <span>
        <strong>{jobsText.loadingMaterializedFixtureSummaries}</strong>
        <small>{jobsText.fixtureRowsActionsAreHidden}</small>
      </span>
    </section>
  );
}

function ArchiveDiagnosticReplayFixtureEmptyState({
  evidence
}: {
  evidence: ArchiveDiagnosticReplayFixtureEvidence;
}) {
  const title =
    evidence.state === "empty"
      ? jobsText.noFixtureSummariesScope
      : evidence.state === "denied"
        ? jobsText.fixtureSummariesHidden
        : evidence.state === "error"
          ? jobsText.fixtureSummariesUnavailable
          : jobsText.waitingForFixtureSummaries;

  const copy =
    evidence.state === "empty"
      ? jobsText.diagnosticArchiveReplayReturnedNo
      : evidence.state === "denied"
        ? jobsText.memberOrProjectDoesNot
        : evidence.state === "error"
          ? jobsText.archiveFilesMaterializedRowsAre
          : jobsText.sourceArchiveFilesAreHidden;

  return (
    <div className="archive-fixture-empty">
      <FileJson size={17} />
      <span>
        <strong>{title}</strong>
        <small>{copy}</small>
      </span>
    </div>
  );
}

function archiveRuntimeState(state: ArchiveIntakeUiModel["state"]): RuntimeUiState {
  if (state === "ready") {
    return "ready";
  }
  if (state === "partial") {
    return "waiting";
  }
  if (state === "error" || state === "denied") {
    return "blocked";
  }

  return "waiting";
}

function RuntimeFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="runtime-fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function RuntimeStateBadge({ state }: { state: RuntimeUiState }) {
  const labels: Record<RuntimeUiState, string> = {
    blocked: commonText.blocked,
    ready: commonText.readyLowercase,
    running: jobsText.inProgress,
    waiting: jobsText.pending
  };

  return <span className={`runtime-state ${state}`}>{labels[state]}</span>;
}

function formatQueueScope(scope: RuntimeUiModel["queues"][number]["scope"]) {
  const labels: Record<RuntimeUiModel["queues"][number]["scope"], string> = {
    cleanup: commonText.cleanup,
    ingestion: commonText.loading,
    processing: jobsText.processingLowercase
  };

  return labels[scope] ?? scope;
}

function RuntimeStateIcon({ state }: { state: RuntimeUiState }) {
  if (state === "ready") {
    return <CheckCircle2 className="icon passed" size={17} />;
  }
  if (state === "running") {
    return <Activity className="icon running" size={17} />;
  }
  if (state === "blocked") {
    return <AlertTriangle className="icon broken" size={17} />;
  }
  return <Clock3 className="icon skipped" size={17} />;
}
