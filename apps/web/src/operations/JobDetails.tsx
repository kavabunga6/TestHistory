import {
  progressUnits,
  jobKinds,
  jobStates,
  jobStages,
  jobReasons,
  jobActions,
  jobModes
} from "./operationsLabels.js";
import type { OperationJob } from "@testhistory/contracts";
import { ArrowUpRight, Download, Pause, Play } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "../CopyButton.js";
import { ModalDialog, ModalCloseButton } from "../ModalDialog.js";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import { downloadReport } from "../referenceScreens/TestRailDownload.js";
import { getHashFromRoute } from "../workspaceRouting.js";
import { Fact, Facts, formatDate } from "./OperationsCommon.js";
import { projectApi, useOperationAction } from "./operationsApi.js";

export function safeJobExport(job: OperationJob) {
  const {
    kind,
    state,
    stage,
    createdAt,
    updatedAt,
    mode,
    processed,
    total,
    attempts,
    responseStatus,
    nextAttemptAt,
    progressUnit,
    reason,
    omitted
  } = job;
  return {
    kind,
    state,
    stage,
    createdAt,
    updatedAt,
    mode,
    processed,
    total,
    attempts,
    responseStatus,
    nextAttemptAt,
    progressUnit,
    reason,
    omitted,
    log: job.log.map(({ stage, reason, batch, count }) => ({ stage, reason, batch, count }))
  };
}

export function JobLinks({ job }: { job: OperationJob }) {
  const rail = "#settings/integrations?railJob=" + encodeURIComponent(job.id);
  return (
    <div className="operations-links">
      {job.launchId && (
        <a href={getHashFromRoute({ mode: "launch", launchId: job.launchId })}>
          {operationsText.openLaunch}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
      {job.pipelineUrl && /^https?:\/\//i.test(job.pipelineUrl) && (
        <a href={job.pipelineUrl} target="_blank" rel="noopener noreferrer">
          {operationsText.openCi}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
      {job.kind === "testrail" && (
        <a href={rail}>
          {operationsText.openRail}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export function JobState({ job }: { job: OperationJob }) {
  return <span className={"operations-state is-" + job.state}>{jobStates[job.state]}</span>;
}

export function JobDetails({
  projectId,
  job,
  close,
  changed
}: {
  projectId: string;
  job: OperationJob;
  close: () => void;
  changed: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const { busy, submit, error } = useOperationAction();
  const action = job.action;
  function change() {
    if (!action) return;
    const base = projectApi(projectId);
    const id = encodeURIComponent(job.id);
    if (action === "retry") {
      if (!confirm) {
        setConfirm(true);
        return;
      }
      void submit(
        base + "operations/deliveries/" + id + "/retry",
        { revision: job.revision },
        changed
      );
    } else {
      void submit(base + "integrations/testrail/jobs/" + id + "/" + action, {}, changed);
    }
  }
  return (
    <ModalDialog
      labelledBy="operations-job-title"
      onClose={close}
      busy={busy}
      className="operations-dialog"
    >
      <header>
        <h2 id="operations-job-title">
          {jobKinds[job.kind]}
          {job.mode && " · " + jobModes[job.mode]}
        </h2>
        <ModalCloseButton onClose={close} disabled={busy} label={commonText.close} />
      </header>
      <div className="modal-dialog__body">
        <div className="operations-id">
          <span>{operationsText.taskId}</span>
          <code>{job.id}</code>
          <CopyButton value={job.id} label={operationsText.copyId} />
        </div>
        <Facts>
          <Fact label={operationsText.status}>
            <JobState job={job} />
          </Fact>
          <Fact label={operationsText.stage}>{jobStages[job.stage]}</Fact>
          <Fact label={operationsText.started}>{formatDate(job.createdAt)}</Fact>
          <Fact label={operationsText.updated}>{formatDate(job.updatedAt)}</Fact>
          {job.reason && <Fact label={commonText.failureReason}>{jobReasons[job.reason]}</Fact>}
          {job.progressUnit && (
            <Fact label={progressUnits[job.progressUnit]}>
              {job.processed} / {job.total}
            </Fact>
          )}
          {job.attempts !== undefined && (
            <Fact label={operationsText.attempts}>{job.attempts}</Fact>
          )}
          {job.responseStatus !== undefined && (
            <Fact label={operationsText.responseCode}>{job.responseStatus}</Fact>
          )}
          {job.nextAttemptAt && (
            <Fact label={operationsText.nextTry}>{formatDate(job.nextAttemptAt)}</Fact>
          )}
        </Facts>
        {job.stage === "receive" && job.state === "running" && <p>{operationsText.resumeCli}</p>}
        <JobLinks job={job} />
        <h3>{operationsText.diagnostics}</h3>
        {job.omitted > 0 && (
          <p className="operations-note">{operationsText.omitted(job.omitted)}</p>
        )}
        {job.log.length ? (
          <ul className="operations-log">
            {job.log.map((row, i) => (
              <li key={i}>
                <span>
                  {jobStages[row.stage]}
                  {row.batch !== undefined && " · " + operationsText.part(row.batch)}
                </span>
                <strong>
                  {jobReasons[row.reason]} ({row.count})
                </strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="operations-note">{operationsText.noEvents}</p>
        )}
        {confirm && (
          <p className="operations-alert" role="status">
            {operationsText.retryHint}
          </p>
        )}
        {error && (
          <p className="operations-alert" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        {confirm ? (
          <button
            type="button"
            className="management-action"
            disabled={busy}
            onClick={() => setConfirm(false)}
          >
            {commonText.cancel}
          </button>
        ) : (
          <button
            type="button"
            className="management-action"
            onClick={() => downloadReport("testhistory-job", safeJobExport(job))}
          >
            <Download size={16} aria-hidden="true" />
            {operationsText.download}
          </button>
        )}
        {action && (
          <button
            type="button"
            className="management-action operations-primary"
            disabled={busy || !!error}
            onClick={change}
          >
            {action === "pause" ? <Pause size={16} /> : <Play size={16} />}
            {jobActions[action]}
          </button>
        )}
      </footer>
    </ModalDialog>
  );
}
