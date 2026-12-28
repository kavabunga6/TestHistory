import { uiExamples } from "../i18n/interfaceTerms.js";
import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { useState, type FormEvent } from "react";
import { CirclePlay, ExternalLink, Plus, Workflow } from "lucide-react";
import {
  createAutomationJob,
  updateAutomationJobStatus,
  type AutomationJobReadModel,
  type AutomationWorkspaceData
} from "../automationApi.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import {
  AutomationFormError,
  EmptyAutomation,
  StatusChip,
  type AutomationPanelProps
} from "./AutomationPanel.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";

export function JobsPanel({ data, creating, setCreating, onChanged }: AutomationPanelProps) {
  const [pendingJobId, setPendingJobId] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const advance = async (job: AutomationJobReadModel) => {
    const next =
      job.status === "queued" ? "running" : job.status === "running" ? "succeeded" : undefined;
    if (next) {
      setPendingJobId(job.id);
      setActionError(undefined);
      try {
        await updateAutomationJobStatus(data.projectId, job.id, next);
        await onChanged();
      } catch (error) {
        setActionError(toUserErrorMessage(error, automationText.cannotUpdateCiJob));
      } finally {
        setPendingJobId(undefined);
      }
    }
  };

  return (
    <div className="automation-content">
      <div className="automation-toolbar">
        <div>
          <strong>{automationText.ciJobs}</strong>
          <span>{automationText.statusTestRunsRegisteredBy}</span>
        </div>
        <button
          className="reference-primary-action"
          type="button"
          onClick={() => setCreating(!creating)}
        >
          <Plus size={16} /> {automationText.register}
        </button>
      </div>
      {actionError ? (
        <div className="automation-notice automation-notice--error" role="alert">
          {actionError}
        </div>
      ) : null}
      {creating ? (
        <JobForm data={data} onCancel={() => setCreating(false)} onCreated={onChanged} />
      ) : null}
      <div
        className="automation-table"
        role="table"
        data-kind="jobs"
        aria-label={automationText.ciJobs}
      >
        <div className="automation-table-row automation-table-head" role="row">
          <span>{commonText.issue}</span>
          <span>{automationText.provider}</span>
          <span>{automationText.plan}</span>
          <span>{commonText.status}</span>
          <span />
        </div>
        {data.jobs.map((job) => (
          <div className="automation-table-row" role="row" key={job.id}>
            <span>
              <strong>{job.name}</strong>
              <small>{job.branch ?? job.trigger}</small>
              {job.status === "failed" && job.error ? (
                <small className="automation-job-error">{job.error}</small>
              ) : null}
              {job.status === "failed" && job.external?.pipelineUrl ? (
                <a
                  className="automation-job-pipeline-link"
                  href={job.external.pipelineUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {automationText.openFailedPipeline}
                  <ExternalLink aria-hidden="true" size={13} />
                </a>
              ) : null}
            </span>
            <span data-label={automationText.provider}>
              {job.external?.pipelineUrl && job.status !== "failed" ? (
                <a href={job.external.pipelineUrl} target="_blank" rel="noreferrer">
                  {formatJobProvider(job.external)}
                  <ExternalLink size={13} />
                </a>
              ) : (
                formatJobProvider(job.external)
              )}
            </span>
            <span data-label={automationText.plan}>
              {data.plans.find((plan) => plan.id === job.testPlanId)?.name ?? automationText.noPlan}
            </span>
            <span data-label={commonText.status}>
              <StatusChip status={job.status} />
            </span>
            <span>
              {job.status === "queued" || job.status === "running" ? (
                <button
                  aria-label={automationText.setStatusJob(
                    job.name,
                    job.status === "queued" ? automationText.running : commonText.success
                  )}
                  className="automation-icon-action"
                  disabled={pendingJobId !== undefined}
                  type="button"
                  title={
                    job.status === "queued"
                      ? automationText.startJob
                      : automationText.markAsSuccessful
                  }
                  onClick={() => void advance(job)}
                >
                  <CirclePlay size={17} />
                </button>
              ) : null}
            </span>
          </div>
        ))}
        {data.jobs.length === 0 ? (
          <EmptyAutomation
            icon={<Workflow />}
            title={automationText.noCiJobsYet}
            copy={automationText.registerExternalPipelineOrWait}
          />
        ) : null}
      </div>
    </div>
  );
}

function formatJobProvider(external: AutomationJobReadModel["external"]): string {
  if (!external) return "API";
  return external.pipelineId ? `${external.provider} · #${external.pipelineId}` : external.provider;
}

function JobForm({
  data,
  onCancel,
  onCreated
}: {
  data: AutomationWorkspaceData;
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const { busy, error, submit } = useAutomationFormSubmit();
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const testPlanId = String(form.get("testPlanId") ?? "");
    await submit(async () => {
      await createAutomationJob(data.projectId, {
        name: String(form.get("name")),
        provider: String(form.get("provider")),
        pipelineUrl: String(form.get("pipelineUrl") ?? ""),
        ...(testPlanId ? { testPlanId } : {})
      });
      await onCreated();
      onCancel();
    });
  };
  return (
    <form
      aria-busy={busy}
      className="automation-form"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <label>
        {commonText.title}
        <input name="name" required maxLength={200} />
      </label>
      <label>
        {automationText.provider}
        <input name="provider" required maxLength={100} placeholder={uiExamples.provider} />
      </label>
      <label>
        {commonText.testPlan}
        <select className="th-select" name="testPlanId">
          <option value="">{automationText.noPlan}</option>
          {data.plans
            .filter((plan) => plan.status === "active")
            .map((plan) => (
              <option value={plan.id} key={plan.id}>
                {plan.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        {automationText.pipelineUrl}
        <input name="pipelineUrl" type="url" maxLength={2000} />
      </label>
      <AutomationFormError error={error} />
      <div className="automation-form-actions">
        <button disabled={busy} type="button" onClick={onCancel}>
          {commonText.cancel}
        </button>
        <button className="reference-primary-action" disabled={busy} type="submit">
          {busy ? automationText.registering : automationText.register}
        </button>
      </div>
    </form>
  );
}
