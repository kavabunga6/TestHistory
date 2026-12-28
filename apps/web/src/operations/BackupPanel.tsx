import type { ServerMetrics } from "@testhistory/contracts";
import {
  Archive,
  CalendarClock,
  CircleCheck,
  CircleX,
  Plus,
  ShieldCheck,
  SlidersHorizontal
} from "lucide-react";
import { useEffect, useState } from "react";
import { backupText } from "../i18n/backupText.js";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import { serverText } from "../i18n/serverText.js";
import { formatDurationSeconds as duration } from "../unitFormatters.js";
import { BackupHistory } from "./BackupHistory.js";
import { BackupFacts } from "./BackupHistoryTable.js";
import { BackupScheduleDialog } from "./BackupScheduleDialog.js";
import { describeTiming, nextRun } from "./backupScheduleModel.js";
import { Fact, Facts, formatDate } from "./OperationsCommon.js";
import { operationsBase, useOperationAction } from "./operationsApi.js";
import { backupStates, backupErrors } from "./operationsLabels.js";
import { formatElapsed } from "./serverFormatters.js";

type Backup = ServerMetrics["backup"];

function ScheduleSummary({
  backup,
  disabled,
  onEdit
}: {
  backup: Backup;
  disabled: boolean;
  onEdit: () => void;
}) {
  const { schedule, intervalMinutes, nextAt } = backup;
  const timing = schedule?.timing;
  const cron = timing?.kind === "cron";
  const zone = timing && "timeZone" in timing ? timing.timeZone : undefined;
  const automatic = timing ? timing.kind !== "manual" : !!intervalMinutes;
  const description = timing
    ? describeTiming(timing)
    : automatic
      ? formatElapsed(intervalMinutes * 60)
      : serverText.manual;
  return (
    <div className="operations-schedule">
      <CalendarClock size={18} aria-hidden="true" />
      <Facts>
        <Fact label={cron ? backupText.expression : backupText.automation}>
          {cron ? <code className="backup-expression">{description}</code> : description}
          {zone && <span className="backup-time-zone typography-role-meta"> ({zone})</span>}
        </Fact>
        {automatic && schedule && (
          <Fact label={backupText.retention}>
            {schedule.retentionDays === null
              ? backupText.unlimited
              : serverText.days(schedule.retentionDays)}
          </Fact>
        )}
        {nextAt && (
          <Fact label={serverText.next}>
            <time dateTime={nextAt}>{nextRun(nextAt, zone, cron)}</time>
          </Fact>
        )}
      </Facts>
      {schedule && (
        <button className="management-action" type="button" onClick={onEdit} disabled={disabled}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {automatic ? backupText.change : backupText.configure}
        </button>
      )}
    </div>
  );
}

function checkingExisting(backup: Backup) {
  return backup.operation === "drill" || backup.operation === "cleanup";
}

function LastBackup({ backup, sampledAt }: { backup: Backup; sampledAt: string }) {
  const { last, rotation } = backup;
  const drill = backup.status === "verify" && checkingExisting(backup) ? undefined : backup.drill;
  const legacy = backup.historyRevision === undefined;
  if (!last && legacy) return <p className="operations-note">{serverText.notYet}</p>;
  const failed = drill?.status === "failed";
  return (
    <>
      {legacy && drill && (
        <p
          className={failed ? "operations-alert" : "operations-notice"}
          role={failed ? "alert" : "status"}
        >
          {failed
            ? backupText.failed(formatDate(drill.checkedAt))
            : backupText.verified(formatDate(drill.checkedAt), duration(drill.durationMs / 1000))}
        </p>
      )}
      {legacy && last && (
        <>
          <h3>
            {failed ? (
              <CircleX className="backup-failure" size={16} aria-hidden="true" />
            ) : (
              <CircleCheck size={16} aria-hidden="true" />
            )}
            {backupText.latest}
          </h3>
          <BackupFacts summary={last} sampledAt={sampledAt} />
        </>
      )}
      {rotation && rotation.removed > 0 && (
        <p className="operations-note">
          {backupText.removed(rotation.removed)} · {formatDate(rotation.finishedAt)}
        </p>
      )}
      {rotation && rotation.failed > 0 && (
        <p className="operations-alert" role="alert">
          {backupText.removalFailed(rotation.failed)}
        </p>
      )}
    </>
  );
}

export function BackupPanel({
  backup,
  refresh,
  sampledAt,
  editing,
  onEditing
}: {
  backup: Backup;
  refresh: () => void;
  sampledAt: string;
  editing: boolean;
  onEditing: (value: boolean) => void;
}) {
  const { last, progress, status, schedule } = backup;
  const { submit, error, busy, clear } = useOperationAction();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timeout = setTimeout(() => setSaved(false), 5000);
    return () => clearTimeout(timeout);
  }, [saved]);
  const running = status === "capture" || status === "verify";
  const disabled = !backup.configured || busy || running;
  const action = (path: string) => {
    setSaved(false);
    void submit(operationsBase + path, {}, refresh);
  };
  return (
    <section className="operations-panel operations-server operations-backup">
      <div className="operations-row">
        <h2>
          <Archive size={19} aria-hidden="true" />
          {serverText.backup}
        </h2>
        <span
          className={
            "operations-state is-" +
            (status === "failed"
              ? "failed"
              : running
                ? "running"
                : backup.configured
                  ? "completed"
                  : "canceled")
          }
        >
          {backupStates[status]}
        </span>
        <div className="backup-actions">
          {backup.historyRevision === undefined && (
            <button
              type="button"
              className="management-action backup-drill"
              title={last ? backupText.isolated : serverText.notYet}
              disabled={disabled || !last || !schedule}
              onClick={() => action("backups/verify")}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              {backupText.verify}
            </button>
          )}
          <button
            type="button"
            className="management-action operations-primary"
            disabled={disabled}
            onClick={() => action("backups")}
          >
            <Plus size={16} aria-hidden="true" />
            {serverText.start}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="operations-alert">
          {error}
        </p>
      )}
      {backup.error &&
        !(
          backup.error === "verification" &&
          checkingExisting(backup) &&
          backup.historyRevision === undefined &&
          backup.drill?.status === "failed"
        ) && (
          <p role="alert" className="operations-alert">
            {backupErrors[backup.error]}
          </p>
        )}
      {!backup.configured ? (
        <p className="operations-note">{serverText.setup}</p>
      ) : (
        <>
          <ScheduleSummary
            backup={backup}
            disabled={disabled}
            onEdit={() => {
              setSaved(false);
              clear();
              onEditing(true);
            }}
          />
          {saved && (
            <span className="backup-saved" role="status">
              {backupText.saved}
            </span>
          )}
          {running && (
            <div role="status" className="operations-progress">
              {backup.operation === "drill" && <span>{backupText.isolated}</span>}
              <span>
                {backupStates[status]}{" "}
                {progress
                  ? progress.processed + " / " + progress.total
                  : commonText.loadingProgress}
              </span>
              <progress
                aria-label={operationsText.progress}
                {...(progress &&
                  progress.total > 0 && { value: progress.processed, max: progress.total })}
              />
            </div>
          )}
          <LastBackup backup={backup} sampledAt={sampledAt} />
          {backup.historyRevision !== undefined && (
            <BackupHistory
              backup={backup}
              sampledAt={sampledAt}
              disabled={disabled}
              submit={submit}
              refresh={refresh}
              clear={clear}
            />
          )}
          {schedule && editing && (
            <BackupScheduleDialog
              schedule={schedule}
              onClose={() => onEditing(false)}
              onSaved={() => {
                onEditing(false);
                setSaved(true);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
