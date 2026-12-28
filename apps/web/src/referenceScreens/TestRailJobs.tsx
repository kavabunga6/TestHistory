import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { migrationText } from "../i18n/migrationText.js";
import { testRailText } from "../i18n/testRailText.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import type { TestRailJob, TestRailJobStage } from "@testhistory/contracts";
import { requestJson } from "../apiHttp.js";
import { downloadReport } from "./TestRailDownload.js";
import { IssueList, issueMessage } from "./TestRailAnalyzerImport.js";
import { ProjectSummary, projectStatus } from "./TestRailProjectImport.js";

const statusNames = {
  running: commonText.inProgress,
  completed: migrationText.completed,
  partial: migrationText.hasWarnings,
  failed: commonText.error,
  paused: migrationText.paused
};

function jobPath(base: string, id: string) {
  return base + "/" + encodeURIComponent(id);
}

export class TestRailEncryptionRequired extends Error {}

async function checkEncryption(response: Response) {
  if (response.status !== 503) return;
  const payload: unknown = await response.json().catch(() => undefined);
  if (
    payload &&
    typeof payload === "object" &&
    "reason" in payload &&
    payload.reason === "encryption_required"
  ) {
    throw new TestRailEncryptionRequired();
  }
}

// Only the API advances the job. The client can leave at any point, including
// while an acknowledgement or a status response is still in flight.
export function useTestRailJobs(base: string) {
  const [items, setItems] = useState<TestRailJob[]>([]);
  const [job, setJob] = useState<TestRailJob>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const cancel = useCallback(() => {
    inFlight.current?.abort();
    clearTimeout(timer.current);
    inFlight.current = null;
  }, []);

  const remember = useCallback((value: TestRailJob) => {
    setJob(value);
    setItems((rows) =>
      [{ ...value, log: [] }, ...rows.filter((r) => r.id !== value.id)].slice(0, 20)
    );
    setError(false);
  }, []);

  const read = useCallback(
    async function refresh(id?: string, poll = false) {
      cancel();
      const controller = new AbortController();
      const { signal } = controller;
      inFlight.current = controller;
      setReading(!poll);
      const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) };
      try {
        if (!id) {
          const { items: rows } = await requestJson<{ items: TestRailJob[] }>(base, options);
          if (signal.aborted) return;
          if (!Array.isArray(rows)) throw new Error("Missing jobs");
          setItems(rows);
          const requested = new URLSearchParams(window.location.hash.split("?")[1]).get("railJob");
          const selected =
            requested && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requested)
              ? { id: requested }
              : (rows.find((item) => item.status === "running") ?? rows[0]);
          setJob(undefined);
          setError(false);
          if (!selected) return;
          id = selected.id;
        }
        const { job: current } = await requestJson<{ job: TestRailJob }>(
          jobPath(base, id),
          options
        );
        if (signal.aborted) return;
        remember(current);
        if (current.status === "running")
          timer.current = setTimeout(() => void refresh(current.id, true), 1200);
      } catch {
        if (!signal.aborted) {
          setError(true);
          if (poll) timer.current = setTimeout(() => void refresh(id, true), 5000);
        }
      } finally {
        if (!signal.aborted) setReading(false);
      }
    },
    [base, cancel, remember]
  );

  useEffect(() => {
    void read();
    return cancel;
  }, [read, cancel]);

  return {
    job,
    items,
    error,
    reading,
    read,
    hide() {
      if (job?.status !== "running" && !reading) setJob(undefined);
    },
    async change(action: "start" | "pause" | "resume", body: object, signal: AbortSignal) {
      if (action !== "start" && !job) return;
      const path = action === "start" ? base : jobPath(base, job!.id) + "/" + action;
      cancel();
      // A superseded manual refresh skips its own state updates on abort.
      setReading(false);
      try {
        const { job: current } = await requestJson<{ job: TestRailJob }>(
          path,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
            body: JSON.stringify(body)
          },
          action === "pause" ? undefined : checkEncryption
        );
        if (signal.aborted) return;
        remember(current);
        if (current.status === "running")
          timer.current = setTimeout(() => void read(current.id, true), 450);
      } catch (e) {
        if (!signal.aborted && !(e instanceof TestRailEncryptionRequired)) {
          if (action !== "start" && job) void read(job.id);
          else setError(true);
        }
        throw e;
      }
    }
  };
}

function jobLabel(job: TestRailJob) {
  const action = job.mode === "preview" ? commonText.preview : migrationText.import;
  const source = job.deployment === "cloud" ? "Cloud" : "Server";
  return `${action} · ${source} #${job.sourceProjectId} · ${statusNames[job.status]}`;
}

function JobJournal({ job }: { job: TestRailJob }) {
  const [failed, setFailed] = useState(false);
  function download() {
    try {
      downloadReport("testrail-" + job.sourceProjectId + "-" + job.id, job);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className="rail-job-journal">
      <div className="rail-row">
        <strong>
          {migrationText.jobLog}
          {job.log.length})
        </strong>
        <button className="project-settings__button" type="button" onClick={download}>
          <Download size={16} />
          {testRailText.downloadJson}
        </button>
      </div>
      {failed && <p role="alert">{migrationText.couldntDownloadJsonFileCheck}</p>}
      {!!job.log.length && (
        <details className="rail-log-issues">
          <summary>{migrationText.showLog}</summary>
          <IssueList items={job.log} />
        </details>
      )}
      {!!job.omitted && (
        <p>
          {migrationText.someRecordsAreMissingFrom}
          {job.omitted}).
        </p>
      )}
    </div>
  );
}

export function JobPanel({
  jobs,
  busy,
  onPause,
  onResume,
  onApply,
  onRetry
}: {
  jobs: ReturnType<typeof useTestRailJobs>;
  busy: boolean;
  onPause: () => void;
  onResume: () => void;
  onApply: () => void;
  onRetry: (items: TestRailJobStage[]) => void;
}) {
  const { job, items, reading } = jobs;
  const running = job?.status === "running";
  const interrupted = job?.status === "paused" || job?.status === "failed";
  if (!items.length && !jobs.error) return null;
  return (
    <section className="rail-form rail-log-container" aria-label={migrationText.testrailJobs}>
      {!!items.length && (
        <label>
          {migrationText.serverJobs}
          <span className="rail-select">
            <select
              value={job?.id ?? ""}
              disabled={reading || busy || running}
              onChange={(event) =>
                event.target.value ? void jobs.read(event.target.value) : jobs.hide()
              }
            >
              <option value="">{migrationText.selectJob}</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {new Date(item.createdAt).toLocaleString(locale)} · {jobLabel(item)}
                </option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </span>
        </label>
      )}
      {jobs.error && (
        <div className="rail-row rail-job-state">
          <p role="status">{migrationText.refreshListCheckStatusJobs}</p>
          <button
            className="project-settings__button"
            type="button"
            onClick={() => void jobs.read()}
            disabled={reading || busy}
          >
            {commonText.refreshList}
          </button>
        </div>
      )}
      {job && (
        <>
          <div className="rail-row rail-job-state">
            <strong>{jobLabel(job)}</strong>
            <span>
              {migrationText.batches}
              {job.batches})
            </span>
            {running && (
              <button
                className="project-settings__button"
                type="button"
                disabled={busy || job.pauseRequested}
                onClick={onPause}
              >
                {job.pauseRequested ? migrationText.pausing : migrationText.pause}
              </button>
            )}
            {interrupted && (
              <button
                className="project-settings__button project-settings__button--primary"
                type="button"
                disabled={busy || reading}
                onClick={onResume}
              >
                {job.mode === "preview" ? migrationText.resumePreview : migrationText.resumeImport}
              </button>
            )}
          </div>
          {running && (
            <p role="status">
              {projectStatus(job)}
              {migrationText.closeTabPersistentStorageJob}
            </p>
          )}
          {job.reason && (
            <p role="status">
              {issueMessage(job.reason, job.stage === "details")} · <code>{job.reason}</code>
            </p>
          )}
          {interrupted && (
            <p>
              {job.needsConnection ? migrationText.resumeReenterConnectionDetailsSame + " " : ""}
              {migrationText.serverWillResumeFromFirst}
            </p>
          )}
          <JobJournal key={"journal-" + job.id} job={job} />
          <ProjectSummary
            key={job.id}
            progress={job}
            journal={job.log}
            loading={running || busy || reading}
            interrupted={interrupted}
            onApply={onApply}
            onRetry={onRetry}
          />
        </>
      )}
    </section>
  );
}
