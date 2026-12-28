import { backupStates, attachmentTypesText } from "./operationsLabels.js";
import {
  retentionLimits,
  type AttachmentType,
  type RetentionStatus,
  type RetentionFilter,
  type RetentionPreview
} from "@testhistory/contracts";
import { Calculator, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { ModalDialog, ModalCloseButton } from "../ModalDialog.js";
import { commonText } from "../i18n/commonText.js";
import { serverText } from "../i18n/serverText.js";
import { formatFileSize as bytes } from "../unitFormatters.js";
import type { ProjectSelection } from "../projectSelection.js";
import { EmptyPanel, OperationsFilter, formatDate } from "./OperationsCommon.js";
import { operationsBase, useOperationAction, useOperationsRead } from "./operationsApi.js";
import { operationsText } from "../i18n/operationsText.js";
import { CleanupPlan } from "./CleanupPlan.js";
import "./Storage.css";

function RetentionActivity({ current }: { current: RetentionStatus }) {
  if (current.status === "idle") return null;
  if (current.status === "running")
    return (
      <div role="status" className="operations-notice">
        {serverText.cleanupCheck(current.selected)}
        {current.progress && current.progress.total > 0 && (
          <progress
            value={current.progress.processed}
            max={current.progress.total}
            aria-label={backupStates.verify}
          />
        )}
      </div>
    );
  const { result } = current;
  const explanation = result.ok
    ? result.pending
      ? serverText.pending(result.removed)
      : serverText.removed(result.removed, bytes(result.bytes))
    : result.error === "backup_required"
      ? serverText.backupRequired
      : result.error === "plan_changed"
        ? serverText.planChanged
        : result.error === "permission_denied"
          ? operationsText.denied
          : serverText.cleanupUnknown;
  return (
    <p
      role={result.ok ? "status" : "alert"}
      className={result.ok ? "operations-notice" : "operations-alert"}
    >
      <strong>{serverText.lastCleanup(formatDate(current.finishedAt))}</strong> {explanation}
    </p>
  );
}

export function StoragePanel({
  projectId,
  projects
}: {
  projectId?: string | undefined;
  projects: ProjectSelection["projects"];
}) {
  const [project, setProject] = useState(projectId ?? "");
  const [kind, setKind] = useState<AttachmentType | "">("");
  const [days, setDays] = useState("0");
  const [plan, setPlan] = useState<RetentionPreview>();
  const [confirm, setConfirm] = useState(false);
  const {
    data: activity,
    error: readError,
    refresh
  } = useOperationsRead<RetentionStatus>(operationsBase + "retention/status", 5000);
  const { busy: submitting, submit, error, clear } = useOperationAction();
  const busy = submitting || activity?.status === "running";
  const canApply = !!plan?.selected && !!activity && !busy && !error;
  const statusAlert = readError && (
    <p role="alert" className="operations-alert">
      {serverText.statusUnavailable}
    </p>
  );
  const { names, choices } = useMemo(() => {
    const names = new Map(projects.map((item) => [item.id, item.name ?? item.key ?? item.id]));
    if (project && !names.has(project)) names.set(project, project);
    return { names, choices: Object.fromEntries(names) };
  }, [projects, project]);
  const filter: RetentionFilter = {
    ...(project && { projectId: project }),
    ...(kind && { kind }),
    minimumDays: Number(days)
  };
  function invalidate() {
    clear();
    setConfirm(false);
    setPlan(undefined);
  }
  function apply() {
    if (!confirm || !plan || !canApply) return;
    void submit<RetentionStatus>(
      operationsBase + "retention/apply?background=true",
      {
        ...filter,
        asOf: plan.asOf,
        confirmation: plan.confirmation,
        confirmed: true
      },
      () => {
        invalidate();
        refresh();
      }
    );
  }
  return (
    <>
      <section className="operations-panel">
        <form
          className="operations-controls operations-controls-storage"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            invalidate();
            void submit<RetentionPreview>(operationsBase + "retention/preview", filter, setPlan);
          }}
        >
          <OperationsFilter
            label={commonText.project}
            value={project}
            choices={choices}
            all={serverText.allProjects}
            disabled={busy}
            onChange={(value) => {
              setProject(value);
              invalidate();
            }}
          />
          <OperationsFilter
            label={serverText.type}
            value={kind}
            choices={attachmentTypesText}
            disabled={busy}
            onChange={(value) => {
              setKind(value);
              invalidate();
            }}
          />
          <label>
            <span>{serverText.age}</span>
            <input
              type="number"
              min={0}
              max={retentionLimits.maxDays}
              step={1}
              required
              value={days}
              disabled={busy}
              onChange={(e) => {
                setDays(e.currentTarget.value);
                invalidate();
              }}
            />
          </label>
          <button type="submit" className="management-action operations-primary" disabled={busy}>
            <Calculator size={16} />
            {serverText.calculate}
          </button>
        </form>
        <p className="operations-note operations-info operations-policy">
          <Info size={15} aria-hidden="true" />
          {serverText.policy}
        </p>
        {submitting && !confirm && (
          <p role="status" className="operations-info">
            {commonText.loadingProgress}
          </p>
        )}
        {error && !confirm && (
          <p role="alert" className="operations-alert operations-info">
            {error}
          </p>
        )}
        {!confirm && statusAlert}
        {activity && <RetentionActivity current={activity} />}
      </section>
      {plan &&
        (!plan.items.length ? (
          <EmptyPanel>{serverText.none}</EmptyPanel>
        ) : (
          <CleanupPlan
            plan={plan}
            names={names}
            disabled={!canApply}
            onConfirm={() => setConfirm(true)}
          />
        ))}
      {plan && confirm && (
        <ModalDialog
          labelledBy="operations-confirm"
          className="operations-dialog"
          onClose={() => setConfirm(false)}
          busy={submitting}
        >
          <header>
            <h2 id="operations-confirm">{serverText.confirm}</h2>
            <ModalCloseButton
              onClose={() => setConfirm(false)}
              label={commonText.close}
              disabled={submitting}
            />
          </header>
          <div className="modal-dialog__body">
            <strong>
              {project ? names.get(project) : serverText.allProjects} ·{" "}
              {kind ? attachmentTypesText[kind] : commonText.all}
            </strong>
            <p>{serverText.warning(plan.selected, bytes(plan.selectedBytes))}</p>
            {busy && <p role="status">{backupStates.verify}</p>}
            {statusAlert}
            {error && (
              <p role="alert" className="operations-alert">
                {error}
                {error === serverText.backupRequired && (
                  <>
                    {" "}
                    <a href="#operations/server">{serverText.backup}</a>
                  </>
                )}
              </p>
            )}
          </div>
          <footer>
            <button
              type="button"
              className="management-action"
              data-dialog-initial-focus
              disabled={submitting}
              onClick={() => setConfirm(false)}
            >
              {commonText.cancel}
            </button>
            <button
              type="button"
              className="management-action operations-danger"
              disabled={!canApply}
              onClick={apply}
            >
              {serverText.confirm}
            </button>
          </footer>
        </ModalDialog>
      )}
    </>
  );
}
