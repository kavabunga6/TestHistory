import {
  progressUnits,
  jobKinds,
  jobStates,
  jobStages,
  jobReasons,
  jobModes
} from "./operationsLabels.js";
import type {
  OperationJob,
  OperationKind,
  OperationState,
  OperationsPage
} from "@testhistory/contracts";
import { ChevronRight, ListChecks } from "lucide-react";
import { useState } from "react";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import {
  EmptyPanel,
  formatDate,
  ListToolbar,
  OperationsFilter,
  RefreshAction,
  ReadMessage,
  useOperationsPage
} from "./OperationsCommon.js";
import { JobDetails, JobLinks, JobState } from "./JobDetails.js";
import { projectApi, useOperationsRead } from "./operationsApi.js";
import "./Jobs.css";

function JobProgress({ job }: { job: OperationJob }) {
  if (job.progressUnit && job.processed !== undefined && job.total !== undefined) {
    const unit = progressUnits[job.progressUnit];
    return (
      <div className="operations-progress">
        <span>
          {unit} ({job.processed} / {job.total})
        </span>
        {job.total > 0 && <progress value={job.processed} max={job.total} aria-label={unit} />}
      </div>
    );
  }
  if (job.attempts !== undefined)
    return (
      <>
        {operationsText.attempts} ({job.attempts})
      </>
    );
  return <JobLinks job={job} />;
}
export function JobsPanel({ projectId }: { projectId: string }) {
  const [kind, setKind] = useState<OperationKind | "">("");
  const [state, setState] = useState<OperationState | "">("");
  const [selected, select] = useState<OperationJob>();
  const [changed, setChanged] = useState(false);
  const pager = useOperationsPage();
  if (kind) pager.query.set("kind", kind);
  if (state) pager.query.set("state", state);
  const { data, loading, refresh, error } = useOperationsRead<OperationsPage>(
    projectApi(projectId) + "operations/jobs?" + pager.query.toString(),
    selected ? 0 : 10000
  );
  function reset() {
    pager.reset();
    setChanged(false);
  }
  return (
    <section className="operations-panel" aria-label={operationsText.jobs}>
      <ListToolbar title={operationsText.jobs} icon={ListChecks} total={data?.total}>
        <OperationsFilter
          label={operationsText.kind}
          all={operationsText.allKinds}
          value={kind}
          choices={jobKinds}
          onChange={(v) => {
            setKind(v);
            reset();
          }}
        />
        <OperationsFilter
          label={operationsText.status}
          all={commonText.allStatuses}
          value={state}
          choices={jobStates}
          onChange={(v) => {
            setState(v);
            reset();
          }}
        />
        <RefreshAction
          loading={loading}
          refresh={() => {
            setChanged(false);
            refresh();
          }}
        />
      </ListToolbar>
      {changed && (
        <div className="operations-notice" role="status">
          {operationsText.pending}
        </div>
      )}
      {!data ? (
        <ReadMessage error={error} refresh={refresh} />
      ) : (
        <>
          {data.limited && (
            <p className="operations-note operations-info">
              {operationsText.limited(data.historyLimit)}
            </p>
          )}
          {!data.items.length ? (
            <EmptyPanel
              reset={
                kind || state || data.offset
                  ? () => {
                      setKind("");
                      setState("");
                      reset();
                    }
                  : undefined
              }
            >
              {operationsText.noJobs}
            </EmptyPanel>
          ) : (
            <div className="operations-scroll">
              <table className="operations-table operations-jobs">
                <thead>
                  <tr>
                    <th>{operationsText.task}</th>
                    <th>{operationsText.status}</th>
                    <th>{operationsText.progress}</th>
                    <th>{operationsText.updated}</th>
                    <th>
                      <span className="management-sr-only">{operationsText.action}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((job) => (
                    <tr key={job.kind + "-" + job.id}>
                      <td>
                        <strong>
                          {jobKinds[job.kind]}
                          {job.mode && " · " + jobModes[job.mode]}
                        </strong>
                        <small>{jobStages[job.stage]}</small>
                        {(job.progressUnit || job.attempts !== undefined) && <JobLinks job={job} />}
                      </td>
                      <td>
                        <JobState job={job} />
                        {job.reason && <small>{jobReasons[job.reason]}</small>}
                      </td>
                      <td>
                        <JobProgress job={job} />
                      </td>
                      <td>
                        <time dateTime={job.updatedAt}>{formatDate(job.updatedAt)}</time>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="management-action"
                          aria-label={
                            operationsText.details + " · " + jobKinds[job.kind] + " · " + job.id
                          }
                          onClick={() => {
                            select(job);
                            setChanged(false);
                          }}
                        >
                          {operationsText.details}
                          <ChevronRight aria-hidden="true" size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pager.controls(operationsText.jobs, data)}
        </>
      )}
      {selected && (
        <JobDetails
          projectId={projectId}
          job={selected}
          close={() => select(undefined)}
          changed={() => {
            select(undefined);
            setChanged(true);
            refresh();
          }}
        />
      )}
    </section>
  );
}
