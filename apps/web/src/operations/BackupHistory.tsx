import type { BackupListItem, BackupPage, ServerMetrics } from "@testhistory/contracts";
import { History } from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDeleteDialog } from "../AppDialogs.js";
import { backupText } from "../i18n/backupText.js";
import { commonText } from "../i18n/commonText.js";
import { serverText } from "../i18n/serverText.js";
import { ReadMessage, RefreshAction, useOperationsPage } from "./OperationsCommon.js";
import { operationsBase, useOperationsRead, type useOperationAction } from "./operationsApi.js";
import { BackupHistoryTable, type HistoryAction } from "./BackupHistoryTable.js";
import { formatBackup } from "./serverFormatters.js";
import "./BackupHistory.css";

const endpoint = operationsBase + "backups";
const pageSizes = [5, 10, 25, 50, 100] as const;

function saveDownload(url: string) {
  // The browser streams the archive directly to disk with the single-use
  // HttpOnly grant issued by POST, including on an HTTP-only LAN.
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  link.rel = "noreferrer";
  document.body.append(link);
  link.click();
  link.remove();
}

function deletionWarning(page: BackupPage | undefined, id: string) {
  // Unavailable counts belong to this page. Never infer that a backup on a
  // different page can be restored just from the number of directories.
  if (page?.items.some((item) => item.id !== id && item.drill?.status !== "failed")) return "";
  if (page?.items.length === 1 && page.total === 1 + page.unavailable) return backupText.onlyCopy;
  return backupText.checkOther;
}

type Props = {
  backup: ServerMetrics["backup"];
  disabled: boolean;
  sampledAt: string;
  submit: ReturnType<typeof useOperationAction>["submit"];
  refresh: () => void;
  clear: () => void;
};
export function BackupHistory({ backup, disabled, sampledAt, submit, refresh, clear }: Props) {
  const [selected, select] = useState<ReturnType<typeof formatBackup>>();
  const [notice, setNotice] = useState("");
  const pager = useOperationsPage(pageSizes);
  const version = [backup.historyRevision, backup.lastId].join("/");
  const {
    data,
    error,
    loading,
    refresh: reload
  } = useOperationsRead<BackupPage>(endpoint + "?" + pager.query.toString(), 0, false, version);
  const { reset } = pager;
  useEffect(() => {
    if (data?.offset && data.offset >= data.total) reset();
  }, [data, reset]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  function act(item: BackupListItem, action: HistoryAction) {
    setNotice("");
    clear();
    if (action === "delete") {
      select(formatBackup(item));
      return;
    }
    const url = endpoint + "/" + encodeURIComponent(item.id) + "/" + action;
    void submit(url, {}, () => (action === "verify" ? refresh() : saveDownload(url)));
  }
  function remove() {
    if (!selected) return;
    const { id } = selected;
    select(undefined);
    void submit(
      endpoint + "/" + encodeURIComponent(id),
      { confirmed: true, confirmation: id },
      () => {
        setNotice(backupText.deleted(selected.created));
        refresh();
      },
      "DELETE"
    );
  }

  return (
    <section className="backup-history" aria-labelledby="backup-history-title">
      <div className="operations-row">
        <h3 id="backup-history-title">
          <History size={17} aria-hidden="true" />
          {backupText.history}
          {data && " (" + data.total + ")"}
        </h3>
        <RefreshAction
          loading={loading}
          refresh={() => {
            clear();
            reload();
            refresh();
          }}
        />
      </div>
      {notice && (
        <p className="operations-notice" role="status">
          {notice}
        </p>
      )}
      {!data && <ReadMessage error={error} refresh={reload} />}
      {data && (
        <>
          {data.unavailable > 0 && (
            <p className="operations-alert" role="alert">
              {backupText.unavailable(data.unavailable)}
            </p>
          )}
          {data.total === 0 ? (
            <p className="operations-note operations-info">{serverText.notYet}</p>
          ) : (
            <>
              {data.items.length > 0 && (
                <BackupHistoryTable
                  items={data.items}
                  backup={backup}
                  sampledAt={sampledAt}
                  disabled={disabled || loading}
                  act={act}
                />
              )}
              {data.total > pageSizes[0] &&
                pager.controls(backupText.history, data, data.items.length + data.unavailable)}
              <p className="operations-note backup-hint">{backupText.downloadHint}</p>
            </>
          )}
        </>
      )}
      {selected && (
        <ConfirmDeleteDialog
          request={{
            title: backupText.deleteTitle,
            body: [
              backupText.deleteBody(selected.caption, selected.size),
              deletionWarning(data, selected.id)
            ]
              .filter(Boolean)
              .join(" "),
            confirmLabel: commonText.delete,
            onConfirm: remove
          }}
          onConfirm={remove}
          onCancel={() => select(undefined)}
        />
      )}
    </section>
  );
}
