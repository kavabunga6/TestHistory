import { caseCommonText } from "../i18n/caseCommonText.js";
import { catalogText } from "../i18n/catalogText.js";
import { commonText } from "../i18n/commonText.js";
import { Archive, ArchiveRestore, FolderInput, Pencil, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { TestResult } from "../m1WorkspaceTypes.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import { priorityLabels } from "./casePropertyOptions.js";
import { RunDialog } from "./runs/RunDialog.js";
import { cleanFolder, type CaseFolderControl } from "./CaseFolders.js";
import {
  applyCaseBatch,
  collectCases,
  type CaseRef,
  type BatchAction,
  type BatchChanges,
  type BatchReport,
  type CaseScope
} from "./caseBatchApi.js";
import "./CaseBatch.css";

type Batch = { items: CaseRef[]; action: BatchAction; target?: string };
const names = {
  move: catalogText.moveToFolder,
  archive: catalogText.moveToArchive,
  restore: catalogText.restoreTestCases,
  edit: catalogText.editTestCases
};
const labels = {
  move: catalogText.move,
  archive: caseCommonText.archive,
  restore: caseCommonText.restore,
  edit: commonText.apply
};
const splitTags = (text: string) =>
  text
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

function BatchDialog({
  batch,
  folders,
  close,
  submit,
  stop,
  progress
}: {
  batch: Batch;
  folders: CaseFolderControl["items"];
  close: () => void;
  submit: (changes: BatchChanges) => void;
  stop: () => void;
  progress: number | undefined;
}) {
  const [folder, setFolder] = useState(batch.target ?? "");
  const [remove, setRemove] = useState(batch.target === "");
  const [priority, setPriority] = useState<"preserve" | NonNullable<BatchChanges["priority"]>>(
    "preserve"
  );
  const [workflow, setWorkflow] = useState<"" | "draft" | "active">("");
  const [assignee, setAssignee] = useState("");
  const [clearAssignee, setClearAssignee] = useState(false);
  const [add, setAdd] = useState("");
  const [subtract, setSubtract] = useState("");
  const [stopping, setStopping] = useState(false);
  const action = batch.action;
  const changes: BatchChanges = {};
  if (action === "move") {
    if (remove) changes.folder = "";
    else if (cleanFolder(folder)) changes.folder = cleanFolder(folder);
  } else if (action === "edit") {
    if (priority !== "preserve") changes.priority = priority;
    if (workflow) changes.workflow = workflow;
    if (clearAssignee || assignee.trim()) changes.assignee = clearAssignee ? "" : assignee.trim();
    if (splitTags(add).length) changes.addTags = splitTags(add);
    if (splitTags(subtract).length) changes.removeTags = splitTags(subtract);
  } else changes.workflow = action;
  const conflict = changes.addTags?.some((tag) => changes.removeTags?.includes(tag));
  const allow = Object.keys(changes).length > 0 && !conflict;
  const count = batch.items.length;
  return (
    <RunDialog
      title={names[action]}
      onClose={close}
      busy={progress !== undefined}
      onSubmit={() => {
        if (allow) submit(changes);
      }}
      error={conflict ? catalogText.youCannotAddRemoveSame : undefined}
      actions={
        progress !== undefined ? (
          <button
            type="button"
            disabled={stopping}
            onClick={() => {
              stop();
              setStopping(true);
            }}
          >
            {stopping ? catalogText.finishing : commonText.stop}
          </button>
        ) : (
          <button type="submit" className="runs-primary" disabled={!allow}>
            {labels[action]} ({count})
          </button>
        )
      }
    >
      <p className="case-batch__names">
        <strong>
          {catalogText.selected}
          {count})
        </strong>
        {" — "}
        {batch.items
          .slice(0, 3)
          .map((item) => item.name)
          .join(", ")}
        {count > 3 ? " " + catalogText.andAnother + " " + (count - 3) : ""}
      </p>
      {progress !== undefined ? (
        <div className="case-batch__progress" role="status">
          <span>
            {catalogText.processed} {progress} {commonText.of} {count}
          </span>
          <progress max={count} value={progress} />
          <p>{catalogText.ifYouStopNowAny}</p>
        </div>
      ) : action === "move" ? (
        <>
          <label>
            {catalogText.destinationFolder}
            <input
              disabled={remove}
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              maxLength={200}
              list="case-folder-options"
              placeholder={catalogText.forExamplePaymentsCards}
            />
          </label>
          <datalist id="case-folder-options">
            {folders
              .filter((item) => item.path)
              .map((item) => (
                <option key={item.path} value={item.path} />
              ))}
          </datalist>
          <label className="runs-check">
            <input
              type="checkbox"
              checked={remove}
              onChange={(event) => setRemove(event.target.checked)}
            />
            {catalogText.noFolder}
          </label>
          <p>{catalogText.selectExistingFolderOrEnter}</p>
        </>
      ) : action === "edit" ? (
        <>
          <div className="case-batch__fields">
            <label>
              {commonText.priority}
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value as typeof priority)}
              >
                <option value="preserve">{catalogText.leaveUnchanged}</option>
                {Object.entries(priorityLabels).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
                <option value="">{catalogText.clearPriority}</option>
              </select>
            </label>
            <label>
              {commonText.testCaseStatus}
              <select
                value={workflow}
                onChange={(event) => setWorkflow(event.target.value as typeof workflow)}
              >
                <option value="">{catalogText.leaveUnchanged}</option>
                <option value="draft">{commonText.draft}</option>
                <option value="active">{commonText.active}</option>
              </select>
            </label>
            <label>
              {catalogText.addTags}
              <input
                placeholder={caseCommonText.separateWithCommas}
                maxLength={500}
                value={add}
                onChange={(e) => setAdd(e.target.value)}
              />
            </label>
            <label>
              {catalogText.removeTags}
              <input
                placeholder={caseCommonText.separateWithCommas}
                maxLength={500}
                value={subtract}
                onChange={(e) => setSubtract(e.target.value)}
              />
            </label>
          </div>
          <label>
            {commonText.assignee}
            <input
              placeholder={catalogText.leaveUnchanged}
              maxLength={200}
              disabled={clearAssignee}
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
            />
          </label>
          <label className="runs-check">
            <input
              type="checkbox"
              checked={clearAssignee}
              onChange={(e) => setClearAssignee(e.target.checked)}
            />
            {catalogText.unassign}
          </label>
        </>
      ) : (
        <p>
          {action === "archive"
            ? catalogText.theseTestCasesWillNo
            : catalogText.theseTestCasesWillReturn}
        </p>
      )}
    </RunDialog>
  );
}

type SelectionProps = CaseScope & {
  visible: TestResult[];
  total: number;
  folders: CaseFolderControl["items"];
  writable: boolean;
  loading: boolean;
  onRefresh: (() => void) | undefined;
};

export function useCaseSelection(props: SelectionProps) {
  const {
    visible,
    total,
    writable,
    loading,
    caseView,
    projectId,
    folder,
    query,
    folders,
    onRefresh
  } = props;
  const [selected, setSelected] = useState(new Map<string, CaseRef>());
  const [batch, setBatch] = useState<Batch>();
  const [progress, setProgress] = useState<number>();
  const [report, setReport] = useState<BatchReport>();
  const [collecting, setCollecting] = useState(false);
  const [error, setError] = useState("");
  const last = useRef<string | undefined>(undefined);
  const request = useRef<AbortController | undefined>(undefined);
  const archived = caseView === "archived";
  const editable = visible.filter((item) => item.canEdit !== false);
  const count = selected.size;
  const onPage = editable.filter((item) => selected.has(item.id)).length;
  const fullPage = onPage > 0 && onPage === editable.length;
  const disabled = loading || collecting;
  const pageCheck = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (pageCheck.current) pageCheck.current.indeterminate = onPage > 0 && !fullPage;
  }, [onPage, fullPage, writable]);
  useEffect(() => {
    last.current = undefined;
    setSelected(new Map());
    setError("");
    setReport(undefined);
    setBatch(undefined);
    setCollecting(false);
    setProgress(undefined);
    return () => {
      request.current?.abort();
      request.current = undefined;
    };
  }, [projectId, caseView, query, folder, writable]);
  const check = (items: CaseRef[], checked: boolean) => {
    setSelected((previous) => {
      const next = new Map(previous);
      for (const { id, name } of items) {
        if (checked) next.set(id, { id, name });
        else next.delete(id);
      }
      return next;
    });
  };
  const toggle = (item: CaseRef, event: ChangeEvent<HTMLInputElement>) => {
    const from = editable.findIndex((i) => i.id === last.current);
    const to = editable.findIndex((i) => i.id === item.id);
    last.current = item.id;
    check(
      (event.nativeEvent as MouseEvent).shiftKey && from >= 0 && to >= 0
        ? editable.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [item],
      event.target.checked
    );
  };
  async function selectAll() {
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setCollecting(true);
    try {
      const items = await collectCases(props, total, controller.signal);
      if (!controller.signal.aborted) {
        setSelected(items);
        if (items.size < total)
          setError(
            catalogText.readOnly +
              " " +
              (total - items.size) +
              catalogText.theseTestCasesAreExcluded
          );
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setError(toUserErrorMessage(error, catalogText.listChangedRefreshCatalogMake));
    } finally {
      if (request.current === controller) setCollecting(false);
    }
  }
  async function submit(changes: BatchChanges) {
    if (!batch || progress !== undefined) return;
    const controller = new AbortController();
    request.current = controller;
    setProgress(0);
    const result = await applyCaseBatch(
      projectId,
      batch.items,
      changes,
      (done) => {
        if (request.current === controller) setProgress(done);
      },
      controller.signal
    );
    if (request.current !== controller) return;
    setProgress(undefined);
    setBatch(undefined);
    setReport(result);
    setError("");
    setSelected(new Map([...result.failures, ...result.remaining].map((item) => [item.id, item])));
    if (result.changed || result.failures.length) onRefresh?.();
  }
  const action = (action: BatchAction) =>
    setBatch({ items: Array.from(selected.values()), action });
  const drop = (id: string, target: string) => {
    const row = editable.find((item) => item.id === id);
    if (!row || archived || !writable || disabled) return;
    const items = selected.has(id) ? Array.from(selected.values()) : [row];
    setBatch({ items, action: "move", target });
  };
  const bar = writable && (
    <>
      <div
        className="case-batch"
        data-active={count > 0}
        role="group"
        aria-label={catalogText.bulkActions}
      >
        <label title={catalogText.selectOrDeselectAllTest}>
          <input
            ref={pageCheck}
            aria-label={catalogText.selectPage}
            checked={fullPage}
            disabled={!editable.length || disabled}
            type="checkbox"
            onChange={(event) => check(editable, event.target.checked)}
          />
          {count ? (
            <strong aria-live="polite">
              {catalogText.selected}
              {count})
            </strong>
          ) : (
            catalogText.selectPage
          )}
        </label>
        {collecting ? (
          <button type="button" onClick={() => request.current?.abort()}>
            {catalogText.stopSelecting}
          </button>
        ) : (
          count > 0 && (
            <>
              {total > visible.length && count < total && total <= 10000 && (
                <button type="button" disabled={disabled} onClick={() => void selectAll()}>
                  {catalogText.selectAll}
                  {total})
                </button>
              )}
              {!archived && (
                <>
                  <button type="button" disabled={disabled} onClick={() => action("move")}>
                    <FolderInput size={16} />
                    {catalogText.move}
                  </button>
                  <button type="button" disabled={disabled} onClick={() => action("edit")}>
                    <Pencil size={15} />
                    {commonText.edit}
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => action(archived ? "restore" : "archive")}
              >
                {archived ? (
                  <>
                    <ArchiveRestore size={16} />
                    {caseCommonText.restore}
                  </>
                ) : (
                  <>
                    <Archive size={16} />
                    {caseCommonText.archive}
                  </>
                )}
              </button>
              <button
                type="button"
                aria-label={commonText.deselect}
                title={commonText.deselect}
                className="case-batch__clear"
                onClick={() => {
                  setSelected(new Map());
                  setError("");
                  last.current = undefined;
                }}
              >
                <X size={16} />
              </button>
            </>
          )
        )}
      </div>
      {error && (
        <div role="alert" className="case-batch__summary">
          {error}
        </div>
      )}
      {report && (
        <div className="case-batch__summary" role="status">
          <div>
            {catalogText.changed}
            {report.changed}){" · "}
            {catalogText.unchanged}
            {report.skipped})
            {report.remaining.length > 0 &&
              " " + catalogText.unprocessed + report.remaining.length + ")"}
            {report.failures.length > 0 && (
              <details open>
                <summary>
                  {catalogText.errors}
                  {report.failures.length})
                </summary>
                {report.failures.map((item) => (
                  <p key={item.id}>
                    <strong>{item.name}</strong> — {item.message}
                  </p>
                ))}
              </details>
            )}
          </div>
          <button
            type="button"
            aria-label={catalogText.hideReport}
            onClick={() => setReport(undefined)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {batch && (
        <BatchDialog
          batch={batch}
          folders={folders}
          close={() => setBatch(undefined)}
          progress={progress}
          submit={submit}
          stop={() => request.current?.abort()}
        />
      )}
    </>
  );
  return { bar, drop, selected, toggle, disabled };
}
