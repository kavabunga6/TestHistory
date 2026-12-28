import type { BackupListItem, ServerMetrics, VerifiedBackup } from "@testhistory/contracts";
import {
  CalendarClock,
  ChevronDown,
  CircleCheck,
  CircleX,
  Download,
  ShieldCheck,
  Trash2,
  UserRound
} from "lucide-react";
import { useState } from "react";
import { backupText } from "../i18n/backupText.js";
import { commonText } from "../i18n/commonText.js";
import { operationsText } from "../i18n/operationsText.js";
import { serverText } from "../i18n/serverText.js";
import { formatFileSize as bytes, formatDurationSeconds as duration } from "../unitFormatters.js";
import { Fact, Facts, formatDate } from "./OperationsCommon.js";
import { formatBackup, formatElapsed } from "./serverFormatters.js";

export function BackupFacts({
  summary,
  sampledAt
}: {
  summary: VerifiedBackup;
  sampledAt: string;
}) {
  return (
    <Facts>
      <Fact label={operationsText.started}>{formatDate(summary.createdAt)}</Fact>
      <Fact label={serverText.ageSince}>
        {formatElapsed(Math.max(0, Date.parse(sampledAt) - Date.parse(summary.createdAt)) / 1000)}
      </Fact>
      <Fact label={backupText.initialCheck}>{formatDate(summary.verifiedAt)}</Fact>
      <Fact label={serverText.duration}>{duration(summary.durationMs / 1000)}</Fact>
      <Fact label={serverText.snapshot}>{bytes(summary.snapshotBytes)}</Fact>
      <Fact label={serverText.objects}>{summary.objects}</Fact>
      <Fact label={serverText.size}>{bytes(summary.storedBytes)}</Fact>
      <Fact label={serverText.source}>{bytes(summary.originalBytes)}</Fact>
    </Facts>
  );
}

function CheckResult({ item, checking }: { item: BackupListItem; checking: boolean }) {
  if (checking) return <span className="operations-state is-running">{backupText.running}</span>;
  const { drill } = item;
  const failed = drill?.status === "failed";
  const Icon = failed ? CircleX : CircleCheck;
  return (
    <>
      <span className={"operations-state " + (failed ? "is-failed" : "is-completed")}>
        <Icon aria-hidden="true" size={14} />
        {failed ? backupText.notPassed : backupText.passed}
      </span>
      <small>
        {drill ? (
          <time dateTime={drill.checkedAt}>{formatDate(drill.checkedAt)}</time>
        ) : (
          backupText.initial
        )}
      </small>
    </>
  );
}

export type HistoryAction = "download" | "verify" | "delete";
type RowProps = {
  item: BackupListItem;
  latest: boolean;
  checking: boolean;
  disabled: boolean;
  sampledAt: string;
  act: (item: BackupListItem, action: HistoryAction) => void;
};

function BackupRow({ item, latest, checking, disabled, sampledAt, act }: RowProps) {
  const [expanded, setExpanded] = useState(false);
  const automatic = item.kind === "scheduled";
  const TypeIcon = automatic ? CalendarClock : UserRound;
  const { caption, created, size, reference } = formatBackup(item);
  const label = (title: string) => backupText.actionFor(title, caption);
  const detailId = "backup-detail-" + item.id;
  return (
    <>
      <tr className="backup-entry">
        <th scope="row">
          <button
            type="button"
            className="backup-toggle"
            aria-expanded={expanded}
            aria-controls={expanded ? detailId : undefined}
            onClick={() => setExpanded(!expanded)}
            aria-label={label(operationsText.details)}
          >
            <ChevronDown size={16} aria-hidden="true" />
            <span>
              <time dateTime={item.summary.createdAt}>{created}</time>
              <span className="backup-origin typography-role-meta">
                <TypeIcon size={14} aria-hidden="true" />
                {automatic ? backupText.scheduled : backupText.onDemand}
                {latest && <span className="backup-latest">{backupText.latestBadge}</span>}
              </span>
            </span>
          </button>
        </th>
        <td data-label={backupText.size}>
          <strong>{size}</strong>
          <small>{backupText.fileCount(item.summary.objects)}</small>
        </td>
        <td data-label={backupText.restoreCheck} aria-live="polite">
          <CheckResult item={item} checking={checking} />
        </td>
        <td className="backup-command-cell">
          <div className="backup-commands">
            <button
              type="button"
              className="management-action backup-download"
              title={commonText.download}
              aria-label={label(commonText.download)}
              onClick={() => act(item, "download")}
              disabled={disabled}
            >
              <Download size={16} aria-hidden="true" />
              <span>{commonText.download}</span>
            </button>
            <button
              type="button"
              className="management-action backup-check"
              title={backupText.isolated}
              aria-label={label(backupText.verify)}
              onClick={() => act(item, "verify")}
              disabled={disabled}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              <span>{backupText.checkAction}</span>
            </button>
            <button
              type="button"
              className="management-action operations-danger backup-remove"
              title={commonText.delete}
              aria-label={label(commonText.delete)}
              onClick={() => act(item, "delete")}
              disabled={disabled}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="backup-expanded" id={detailId}>
          <td colSpan={4}>
            <div className="backup-reference typography-role-meta">{reference}</div>
            <BackupFacts summary={item.summary} sampledAt={sampledAt} />
            {item.drill && (
              <p className="operations-note">
                {item.drill.status === "failed"
                  ? backupText.failed(formatDate(item.drill.checkedAt))
                  : backupText.verified(
                      formatDate(item.drill.checkedAt),
                      duration(item.drill.durationMs / 1000)
                    )}
              </p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

type TableProps = Pick<RowProps, "sampledAt" | "disabled" | "act"> & {
  items: BackupListItem[];
  backup: ServerMetrics["backup"];
};

export function BackupHistoryTable({ items, backup, sampledAt, disabled, act }: TableProps) {
  return (
    <div className="operations-scroll">
      <table
        className="operations-table operations-summary-table backup-table"
        aria-labelledby="backup-history-title"
      >
        <thead>
          <tr>
            <th scope="col">{backupText.created}</th>
            <th scope="col">{backupText.size}</th>
            <th scope="col">{backupText.restoreCheck}</th>
            <th scope="col">{commonText.actions}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <BackupRow
              key={item.id}
              item={item}
              latest={backup.lastId === item.id}
              checking={backup.status === "verify" && backup.checkingId === item.id}
              sampledAt={sampledAt}
              disabled={disabled}
              act={act}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
