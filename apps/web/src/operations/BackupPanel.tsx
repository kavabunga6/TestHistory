import type { ServerMetrics } from "@testhistory/contracts";
import { Archive, CalendarClock, CircleCheck } from "lucide-react";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import { serverText } from "../i18n/serverText.js";
import { formatFileSize as bytes, formatDurationSeconds as duration } from "../unitFormatters.js";
import { Fact, Facts, formatDate } from "./OperationsCommon.js";
import { operationsBase, useOperationAction } from "./operationsApi.js";
import { backupStates, backupErrors } from "./operationsLabels.js";
import { formatElapsed } from "./serverFormatters.js";

export function BackupPanel({
  backup,
  refresh,
  sampledAt
}: {
  backup: ServerMetrics["backup"];
  refresh: () => void;
  sampledAt: string;
}) {
  const { last, progress, status } = backup;
  const { submit, error, busy } = useOperationAction();
  const running = status === "capture" || status === "verify";
  return (
    <section className="operations-panel operations-server operations-backup">
      <div className="operations-row">
        <h2>
          <Archive size={19} />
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
        <button
          type="button"
          className="management-action operations-primary"
          disabled={!backup.configured || busy || running}
          onClick={() => void submit(operationsBase + "backups", {}, refresh)}
        >
          {serverText.start}
        </button>
      </div>
      {error && (
        <p role="alert" className="operations-alert">
          {error}
        </p>
      )}
      {backup.error && (
        <p role="alert" className="operations-alert">
          {backupErrors[backup.error]}
        </p>
      )}
      {!backup.configured ? (
        <p className="operations-note">{serverText.setup}</p>
      ) : (
        <>
          <div className="operations-schedule">
            <CalendarClock size={16} aria-hidden="true" />
            <Facts>
              <Fact label={serverText.schedule}>
                {backup.intervalMinutes
                  ? formatElapsed(backup.intervalMinutes * 60)
                  : serverText.manual}
              </Fact>
              {backup.nextAt && <Fact label={serverText.next}>{formatDate(backup.nextAt)}</Fact>}
              {running && (
                <Fact label={operationsText.progress}>
                  {progress
                    ? progress.processed + " / " + progress.total
                    : commonText.loadingProgress}
                </Fact>
              )}
            </Facts>
          </div>
          {running && (
            <div role="status">
              {progress && progress.total > 0 ? (
                <progress
                  aria-label={operationsText.progress}
                  value={progress.processed}
                  max={progress.total}
                />
              ) : (
                serverText.accepted
              )}
            </div>
          )}
          {last ? (
            <>
              <h3>
                <CircleCheck size={16} aria-hidden="true" />
                {serverText.last}
              </h3>
              <Facts>
                <Fact label={operationsText.started}>{formatDate(last.createdAt)}</Fact>
                <Fact label={serverText.ageSince}>
                  {formatElapsed(
                    Math.max(0, Date.parse(sampledAt) - Date.parse(last.createdAt)) / 1000
                  )}
                </Fact>
                <Fact label={serverText.verified}>{formatDate(last.verifiedAt)}</Fact>
                <Fact label={serverText.duration}>{duration(last.durationMs / 1000)}</Fact>
                <Fact label={serverText.snapshot}>{bytes(last.snapshotBytes)}</Fact>
                <Fact label={serverText.objects}>{last.objects}</Fact>
                <Fact label={serverText.size}>{bytes(last.storedBytes)}</Fact>
                <Fact label={serverText.source}>{bytes(last.originalBytes)}</Fact>
              </Facts>
            </>
          ) : (
            <p className="operations-note">{serverText.notYet}</p>
          )}
        </>
      )}
    </section>
  );
}
