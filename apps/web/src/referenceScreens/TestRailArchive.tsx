import { archiveText } from "../i18n/archiveText.js";
import { commonText } from "../i18n/commonText.js";
import type { TestRailAsset } from "@testhistory/contracts";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { downloadFile } from "./TestRailDownload.js";
import { getBinary, requestJson } from "../apiHttp.js";

const kinds: Record<string, string> = {
  change: commonText.testCaseRevisionHistory,
  file: commonText.additionalAttachments,
  planEntry: commonText.testRunGroups,
  suite: commonText.suites,
  baseline: commonText.baselines,
  section: commonText.sections,
  configuration: commonText.configurations,
  caseType: commonText.testCaseTypes,
  priority: commonText.priorities,
  status: commonText.statuses,
  resultField: commonText.resultFields,
  caseMetadata: commonText.testCaseProperties,
  resultValues: commonText.resultFieldValues
};
type Page = { items: TestRailAsset[]; nextOffset?: number };

function sourceId(item: TestRailAsset) {
  const value =
    item.kind === "file"
      ? item.data.attachmentId
      : item.kind === "planEntry"
        ? item.data.entryId
        : item.kind === "change"
          ? item.data.id
          : item.sourceKey;
  return typeof value === "number" || typeof value === "string" ? value : item.sourceKey;
}

function FileDownload({ endpoint, item }: { endpoint: string; item: TestRailAsset }) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function save() {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const data = await getBinary(endpoint + "/" + encodeURIComponent(item.id) + "/file", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
      });
      if (controller.signal.aborted) return;
      downloadFile(item.name || "attachment", data);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="rail-row">
      <button
        className="project-settings__button"
        type="button"
        disabled={busy}
        onClick={() => void save()}
      >
        <Download size={16} /> {commonText.downloadFile}
      </button>
      {failed && <p role="alert">{archiveText.couldntDownloadTheAttachment}</p>}
    </div>
  );
}
function ArchivePage({ endpoint, kind }: { endpoint: string; kind: string }) {
  const [page, setPage] = useState<Page>();
  const [offset, setOffset] = useState(0);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const limit = 20;
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    if (kind) params.set("kind", kind);
    setPage(undefined);
    setFailed(false);
    void requestJson<Page>(endpoint + "?" + params, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
    })
      .then((result) => {
        if (!controller.signal.aborted) setPage(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [endpoint, offset, kind, retry]);
  if (failed)
    return (
      <div className="rail-row">
        <p role="alert">{archiveText.couldntLoadTestrailArchive}</p>
        <button
          type="button"
          className="project-settings__button"
          onClick={() => setRetry(retry + 1)}
        >
          {commonText.retry}
        </button>
      </div>
    );
  if (!page) return <p role="status">{archiveText.loadingArchive}</p>;
  return (
    <>
      {page.items.length ? (
        <div className="rail-archive-items">
          {page.items.map((item) => (
            <details key={item.id}>
              <summary>
                {Object.hasOwn(kinds, item.kind) ? kinds[item.kind] : item.kind} ·{" "}
                {item.name ?? sourceId(item)}
              </summary>
              <p>
                {archiveText.sourceId} {sourceId(item)}
              </p>
              {item.ownerId && (
                <p>
                  {archiveText.linkedRecord} {item.ownerId}
                </p>
              )}
              <pre>{JSON.stringify(item.data, null, 2)}</pre>
              {item.kind === "file" && <FileDownload item={item} endpoint={endpoint} />}
            </details>
          ))}
        </div>
      ) : (
        <p>{archiveText.noRecordsArchive}</p>
      )}
      {(!!offset || page.nextOffset !== undefined) && (
        <div className="rail-log-actions">
          <button
            type="button"
            className="project-settings__button"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - limit))}
          >
            {commonText.previous}
          </button>
          <button
            type="button"
            className="project-settings__button"
            disabled={page.nextOffset === undefined}
            onClick={() => setOffset(page.nextOffset ?? offset)}
          >
            {commonText.next}
          </button>
        </div>
      )}
    </>
  );
}
export function TestRailArchive({ endpoint }: { endpoint: string }) {
  const [expanded, setExpanded] = useState(false);
  const [kind, setKind] = useState("");
  return (
    <div className="rail-form rail-log-container">
      <details className="rail-archive" onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>{archiveText.testrailArchive}</summary>
        {expanded && (
          <div className="rail-source">
            <label>
              {archiveText.archiveData}
              <span className="rail-select">
                <select value={kind} onChange={(event) => setKind(event.target.value)}>
                  <option value="">{archiveText.allRecords}</option>
                  {Object.entries(kinds).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
            <ArchivePage key={kind} endpoint={endpoint} kind={kind} />
          </div>
        )}
      </details>
    </div>
  );
}
