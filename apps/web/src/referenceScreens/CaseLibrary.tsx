import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseFieldsText } from "../i18n/caseFieldsText.js";
import { commonText } from "../i18n/commonText.js";
import type { CaseLibraryContent, CaseLibraryItem } from "@testhistory/contracts";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  ChevronLeft,
  FileStack,
  ListPlus,
  Pencil,
  Plus,
  Search,
  X
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getJson, requestJson } from "../apiHttp.js";
import { ScreenTabs } from "../ScreenTabs.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import type { ClipboardStep } from "./caseStepClipboard.js";

type LibraryPage = { items: CaseLibraryItem[]; canWrite: boolean };
type Kind = CaseLibraryItem["kind"];
export type LibraryRequest = {
  kind: Kind;
  step?: ClipboardStep;
  onInsert?: (steps: ClipboardStep[]) => void;
  remaining?: number;
};
type Edit = { item?: CaseLibraryItem; kind: Kind; name: string; content: CaseLibraryContent };
const libraryTabs = [
  { id: "step", label: commonText.steps, icon: ListPlus },
  { id: "template", label: commonText.templates, icon: FileStack },
  { id: "archive", label: commonText.archive, icon: Archive }
] as const;
const singular = { step: caseFieldsText.sharedStep, template: caseFieldsText.testCaseTemplate };

export function CaseLibrary({
  request,
  projectId,
  onClose,
  readTemplate,
  apply
}: {
  request: LibraryRequest;
  projectId: string;
  onClose: () => void;
  readTemplate: () => { name: string; content: CaseLibraryContent } | string;
  apply: (content: CaseLibraryContent) => string | undefined;
}) {
  const url = "/api/v1/projects/" + encodeURIComponent(projectId) + "/case-library";
  const [list, setList] = useState<LibraryPage>();
  const [tab, setTab] = useState<Kind | "archive">(request.kind);
  const [edit, setEdit] = useState<Edit | undefined>(() =>
    request.step
      ? {
          kind: "step",
          name: request.step.action.trim().slice(0, 200),
          content: { manualSteps: [request.step] }
        }
      : undefined
  );
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal?.();
    return () => el?.close?.();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    getJson<LibraryPage>(url, { signal: controller.signal }).then(
      (response) => {
        if (!controller.signal.aborted) setList(response);
      },
      () => {
        if (!controller.signal.aborted) setError(caseFieldsText.cannotLoadProjectLibrary);
      }
    );
    return () => controller.abort();
  }, [url, retry]);
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [Boolean(edit)]);
  function reset() {
    setNotice("");
    setError("");
    setEdit(undefined);
    setSearch("");
  }
  async function write(body: Partial<CaseLibraryItem>, id?: string) {
    if (busy || !list?.canWrite) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const item = await requestJson<CaseLibraryItem>(
        id ? url + "/" + encodeURIComponent(id) : url,
        {
          method: id ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      setList({ ...list, items: [item, ...list.items.filter((previous) => previous.id !== id)] });
      if (edit) setTab(edit.kind);
      reset();
      setNotice(
        item.archived
          ? caseFieldsText.movedToArchive
          : body.archived === false
            ? caseFieldsText.restored
            : caseFieldsText.savedToLibrary
      );
    } catch (e) {
      setError(toUserErrorMessage(e, caseFieldsText.cannotUpdateLibraryCheckFields));
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!edit || !edit.name.trim() || busy) return;
    if (edit.item && isStepGroup(edit)) {
      void write({ name: edit.name.trim() }, edit.item.id);
      return;
    }
    const body = { name: edit.name.trim(), content: edit.content };
    void write(edit.item ? body : { ...body, kind: edit.kind }, edit.item?.id);
  }
  function exceedsLimit(item: CaseLibraryItem) {
    return (
      item.kind === "step" &&
      request.remaining !== undefined &&
      item.content.manualSteps.length > request.remaining
    );
  }
  function insert(item: CaseLibraryItem) {
    if (exceedsLimit(item)) return;
    if (item.kind === "step" && request.onInsert) {
      request.onInsert(item.content.manualSteps);
    } else {
      const problem = apply(item.content);
      if (problem) {
        setError(problem);
        return;
      }
    }
    onClose();
  }
  function fromTemplate() {
    const value = readTemplate();
    if (typeof value === "string") {
      setError(value);
      return;
    }
    reset();
    setEdit({ kind: "template", name: value.name.slice(0, 200), content: value.content });
  }
  return (
    <dialog
      ref={ref}
      className="case-library"
      aria-labelledby="case-library-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          (e.key === "Enter" && e.target instanceof HTMLInputElement) ||
          ((e.ctrlKey || e.metaKey) && e.code === "KeyS")
        ) {
          e.preventDefault();
          if (edit && !e.repeat && !e.nativeEvent.isComposing) save();
        }
      }}
      onPaste={(e) => e.stopPropagation()}
      onDrop={(e) => e.stopPropagation()}
    >
      <div className="case-library__bar">
        {edit ? (
          <button
            type="button"
            aria-label={caseFieldsText.backToLibrary}
            disabled={busy}
            onClick={reset}
          >
            <ChevronLeft size={18} />
          </button>
        ) : (
          <BookOpen size={22} aria-hidden="true" />
        )}
        <h3 id="case-library-title">
          {edit ? singular[edit.kind] : caseCommonText.projectLibrary}
        </h3>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label={caseFieldsText.closeLibrary}
        >
          <X size={18} />
        </button>
      </div>
      {!edit && (
        <>
          <ScreenTabs
            mode="pressed"
            className="case-library__tabs"
            wrapperClassName="case-library__navigation"
            label={caseCommonText.projectLibrary}
            activeId={tab}
            items={libraryTabs.map((item) => ({ ...item, disabled: busy }))}
            onSelect={(next) => {
              reset();
              setTab(next);
            }}
          />
          <div className="case-library__bar">
            <label className="case-library__search">
              <Search size={16} />
              <input
                aria-label={caseFieldsText.searchLibrary}
                placeholder={caseFieldsText.searchByNameOrScenario}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {list?.canWrite && tab !== "archive" && (
              <button
                type="button"
                className="case-library__primary"
                disabled={busy}
                onClick={
                  tab === "template"
                    ? fromTemplate
                    : () => {
                        reset();
                        setEdit({
                          kind: "step",
                          name: "",
                          content: { manualSteps: [{ action: "", expected: "" }] }
                        });
                      }
                }
              >
                <Plus size={16} />
                {tab === "template" ? caseFieldsText.saveAsTemplate : caseFieldsText.newStep}
              </button>
            )}
          </div>
        </>
      )}
      {error ? (
        <div className="case-library__bar">
          <small role="alert">{error}</small>
          {!list && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setRetry(retry + 1);
              }}
            >
              {commonText.retry}
            </button>
          )}
        </div>
      ) : notice ? (
        <small role="status">{notice}</small>
      ) : null}
      {!list && !error ? <p>{caseFieldsText.loadingLibrary}</p> : null}
      {list && edit ? (
        <LibraryEditor
          edit={edit}
          setEdit={setEdit}
          save={save}
          busy={busy}
          canWrite={list.canWrite}
          replaceContent={() => {
            const value = readTemplate();
            if (typeof value === "string") {
              setError(value);
              return;
            }
            setEdit({ ...edit, content: value.content });
            setNotice(caseFieldsText.replacementContentReadySave);
            setError("");
          }}
        />
      ) : (
        list && (
          <LibraryItems
            list={list}
            tab={tab}
            search={search}
            busy={busy}
            remaining={request.remaining}
            exceedsLimit={exceedsLimit}
            insert={insert}
            onArchive={(item) => void write({ archived: !item.archived }, item.id)}
            onEdit={(item) => {
              reset();
              setEdit({ item, kind: item.kind, name: item.name, content: item.content });
            }}
          />
        )
      )}
    </dialog>
  );
}

function isStepGroup(edit: Edit) {
  return edit.kind === "step" && edit.content.manualSteps.length > 1;
}

function LibraryEditor({
  edit,
  setEdit,
  save,
  busy,
  canWrite,
  replaceContent
}: {
  edit: Edit;
  setEdit: (edit: Edit) => void;
  save: () => void;
  busy: boolean;
  canWrite: boolean;
  replaceContent: () => void;
}) {
  function changeStep(key: keyof ClipboardStep, value: string) {
    setEdit({
      ...edit,
      content: {
        manualSteps: [{ action: "", expected: "", ...edit.content.manualSteps[0], [key]: value }]
      }
    });
  }
  const step = edit.content.manualSteps[0];
  return (
    <div className="case-library__edit">
      <label>
        {caseFieldsText.nameInLibrary}
        <input
          maxLength={200}
          value={edit.name}
          onChange={(e) => setEdit({ ...edit, name: e.target.value })}
        />
      </label>
      {isStepGroup(edit) ? (
        <>
          <p>{caseFieldsText.renameGroupChangeStepsUpdate}</p>
          <Preview content={edit.content} />
        </>
      ) : edit.kind === "step" ? (
        <>
          <label>
            {caseCommonText.action}
            <textarea
              rows={3}
              maxLength={50000}
              value={step?.action ?? ""}
              onChange={(e) => changeStep("action", e.target.value)}
            />
          </label>
          <label>
            {commonText.expectedResult}
            <textarea
              rows={3}
              maxLength={50000}
              value={step?.expected ?? ""}
              onChange={(e) => changeStep("expected", e.target.value)}
            />
          </label>
          <p>{caseFieldsText.onlyActionExpectedResultWill}</p>
        </>
      ) : (
        <>
          <p>{caseFieldsText.templateWillIncludeDescriptionPreconditions}</p>
          {edit.item && (
            <button type="button" disabled={busy} onClick={replaceContent}>
              {caseFieldsText.replaceContentsOpenTestCase}
            </button>
          )}
          <Preview content={edit.content} />
        </>
      )}
      {!canWrite && <p role="alert">{caseFieldsText.youHaveReadOnlyAccess}</p>}
      <button
        type="button"
        className="case-library__primary"
        onClick={save}
        disabled={
          !canWrite || !edit.name.trim() || busy || (edit.kind === "step" && !step?.action.trim())
        }
      >
        {caseFieldsText.saveToLibrary}
      </button>
    </div>
  );
}

function LibraryItems({
  list,
  tab,
  search,
  busy,
  remaining,
  exceedsLimit,
  onEdit,
  onArchive,
  insert
}: {
  list: LibraryPage;
  tab: Kind | "archive";
  search: string;
  busy: boolean;
  remaining: number | undefined;
  exceedsLimit: (item: CaseLibraryItem) => boolean;
  onEdit: (item: CaseLibraryItem) => void;
  onArchive: (item: CaseLibraryItem) => void;
  insert: (item: CaseLibraryItem) => void;
}) {
  const query = search.trim().toLowerCase();
  const items = list.items.filter(
    (item) =>
      (tab === "archive" ? item.archived : !item.archived && item.kind === tab) &&
      [
        item.name,
        item.testRail ? "TestRail #" + item.testRail.sourceId : "",
        item.content.description,
        ...item.content.manualSteps.flatMap((s) => [s.action, s.expected])
      ]
        .join(" ")
        .toLowerCase()
        .includes(query)
  );
  return (
    <div className="case-library__items">
      {tab === "template" && <p>{caseFieldsText.templateWillAppendStepsFill}</p>}
      {!items.length && (
        <p>
          {search
            ? caseFieldsText.noMatches
            : tab === "archive"
              ? caseFieldsText.theArchiveIsEmpty
              : tab === "step"
                ? caseFieldsText.sharedStepsWillAppearHere
                : caseFieldsText.saveOpenTestCaseTemplate}
        </p>
      )}
      {items.map((item) => (
        <article key={item.id}>
          <div className="case-library__bar">
            {item.kind === "step" ? <ListPlus size={18} /> : <FileStack size={18} />}
            <strong>{item.name}</strong>
            <div className="case-library__actions">
              {list.canWrite && (
                <>
                  {!item.archived && (
                    <button
                      type="button"
                      disabled={busy}
                      title={commonText.edit}
                      aria-label={caseFieldsText.edit + item.name + "»"}
                      onClick={() => onEdit(item)}
                    >
                      <Pencil size={16} />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    title={item.archived ? caseCommonText.restore : caseCommonText.archive}
                    aria-label={
                      (item.archived ? caseFieldsText.restore : caseFieldsText.archive) +
                      item.name +
                      "»"
                    }
                    onClick={() => onArchive(item)}
                  >
                    {item.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                  </button>
                </>
              )}
              {!item.archived && (
                <button
                  type="button"
                  className="case-library__insert"
                  disabled={busy || exceedsLimit(item)}
                  onClick={() => insert(item)}
                >
                  {item.kind === "template" ? commonText.apply : caseFieldsText.insert}
                </button>
              )}
            </div>
          </div>
          {item.testRail && (
            <p>
              TestRail ·{" "}
              {item.kind === "step" ? caseFieldsText.sharedStep : caseFieldsText.template} #
              {item.testRail.sourceId} {caseFieldsText.project}
              {item.testRail.sourceProjectId}
              {item.testRail.isDefault && " " + caseFieldsText.default}
              {!!item.testRail.fieldIds?.length &&
                " " + caseFieldsText.templateFields + " " + item.testRail.fieldIds.length}
            </p>
          )}
          {!item.archived && exceedsLimit(item) && (
            <p>
              {caseFieldsText.stepsNeededForInsertion} {item.content.manualSteps.length}
              {caseFieldsText.slotsRemaining} {remaining}.
            </p>
          )}
          {item.kind === "step" && item.content.manualSteps.length === 1 ? (
            <p>
              {item.content.manualSteps[0]?.action}
              {item.content.manualSteps[0]?.expected && (
                <>
                  <br />
                  {caseFieldsText.expectedResult} {item.content.manualSteps[0].expected}
                </>
              )}
            </p>
          ) : (
            <Preview content={item.content} />
          )}
        </article>
      ))}
    </div>
  );
}

function Preview({ content }: { content: CaseLibraryContent }) {
  return (
    <details>
      <summary>
        {caseFieldsText.steps} {content.manualSteps.length} {caseFieldsText.fields}{" "}
        {Object.keys(content.customFields ?? {}).length} {caseFieldsText.preview}
      </summary>
      {content.description && <p>{content.description}</p>}
      {content.precondition && <p>{content.precondition}</p>}
      <ol>
        {content.manualSteps.map((step, i) => (
          <li key={i}>
            {step.action}
            {step.expected && " → " + step.expected}
          </li>
        ))}
      </ol>
      {content.expectedResult && <p>{content.expectedResult}</p>}
      {Object.entries(content.customFields ?? {}).map(([name, value]) => (
        <p key={name}>
          {name} — {value}
        </p>
      ))}
    </details>
  );
}
