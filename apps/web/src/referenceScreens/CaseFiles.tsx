import { caseEditorText } from "../i18n/caseEditorText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import {
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Paperclip,
  RotateCcw,
  X
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { getBinary } from "../apiHttp.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import "./CaseFiles.css";

import {
  binaryType,
  maxFiles,
  maxFileSize,
  mib,
  totalSize,
  type Entry,
  type FileRoute,
  type FileScope,
  type PickerState
} from "./useCaseFiles.js";
export {
  useCaseFiles,
  type CaseFile,
  type CaseFileInput,
  type PickerState
} from "./useCaseFiles.js";
const rasterTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

function formatSize(bytes: number) {
  if (bytes < 1024) return commonText.bytes(bytes);
  const size = bytes < mib ? bytes / 1024 : bytes / mib;
  return `${size.toLocaleString(locale, { maximumFractionDigits: 1 })} ${bytes < mib ? caseEditorText.kib : caseEditorText.mib}`;
}

function filePath(scope: FileRoute, id: string) {
  if (!scope.testCaseId || !scope.projectId) return undefined;
  return `/api/v1/test-cases/${encodeURIComponent(scope.testCaseId)}/files/${encodeURIComponent(id)}?projectId=${encodeURIComponent(scope.projectId)}`;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(new Blob([blob], { type: binaryType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

// Never inline HTML, SVG or arbitrary server content. Check the raster bytes as
// well as the declared media type before creating an image URL.
async function matchesRaster(blob: Blob, type: string) {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const magic = String.fromCharCode(...bytes);
  if (type === "image/png") return magic.startsWith("\x89PNG\r\n\x1a\n");
  if (type === "image/jpeg") return magic.startsWith("\xff\xd8\xff");
  if (type === "image/gif") return /^GIF8[79]a/.test(magic);
  return type === "image/webp" && magic.startsWith("RIFF") && magic.slice(8) === "WEBP";
}

function FileRow({
  entry,
  scope,
  picker,
  stepIndex,
  disabled
}: {
  entry: Entry;
  scope: FileRoute;
  picker?: PickerState;
  stepIndex?: number | undefined;
  disabled?: boolean;
}) {
  const { name, mediaType, size, local, id } = entry;
  const path = local ? undefined : filePath(scope, id);
  const controller = useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<{ url: string; blob: Blob }>();
  const [downloading, setDownloading] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const isImage = rasterTypes.has(mediaType);
  const Icon = isImage
    ? ImageIcon
    : mediaType.startsWith("text/") || mediaType === "application/pdf"
      ? FileText
      : mediaType.includes("zip")
        ? FileArchive
        : FileIcon;

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    let url: string | undefined;
    async function prepareImage() {
      if (!isImage || size > maxFileSize) return;
      const blob = local ?? (path ? await getBinary(path, { signal: abort.signal }) : undefined);
      if (
        !blob ||
        abort.signal.aborted ||
        blob.size !== size ||
        !(await matchesRaster(blob, mediaType)) ||
        abort.signal.aborted
      )
        return;
      url = URL.createObjectURL(blob.slice(0, blob.size, mediaType));
      setPreview({ url, blob });
    }
    void prepareImage().catch(() => {
      // A failed thumbnail must not prevent a fresh authenticated download.
      if (!abort.signal.aborted) setPreview(undefined);
    });
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [local, path, size, mediaType, isImage]);

  useEffect(() => {
    if (viewing) dialog.current?.showModal();
  }, [viewing]);

  async function download() {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || downloading || !path) return;
    setError("");
    setDownloading(true);
    try {
      const file = preview?.blob ?? (await getBinary(path, { signal }));
      if (signal.aborted) return;
      if (file.size !== size) throw new Error();
      saveBlob(file, name);
    } catch (reason) {
      if (!signal.aborted)
        setError(toUserErrorMessage(reason, commonText.cannotDownloadFileTryAgain));
    } finally {
      if (!signal.aborted) setDownloading(false);
    }
  }

  return (
    <li className="case-files__item">
      {preview ? (
        <button
          type="button"
          className="case-files__thumbnail"
          onClick={() => setViewing(true)}
          aria-label={caseEditorText.openNamedImage(name)}
          title={caseEditorText.openImage}
          disabled={disabled}
        >
          <img src={preview.url} alt="" onError={() => setPreview(undefined)} />
        </button>
      ) : (
        <span className="case-files__icon">
          <Icon aria-hidden="true" size={18} />
        </span>
      )}
      <div className="case-files__info">
        <bdi title={name}>{name}</bdi>
        <small>
          {formatSize(size)}
          {stepIndex !== undefined ? " " + caseEditorText.step(stepIndex + 1) : ""}
          {local ? (entry.input ? " " + caseEditorText.new : " " + caseEditorText.reading) : ""}
        </small>
      </div>
      {path && (
        <button
          className="case-files__action"
          type="button"
          disabled={disabled || downloading}
          onClick={download}
          aria-label={caseEditorText.download(name)}
          title={commonText.downloadFile}
          aria-busy={downloading}
        >
          <Download size={17} aria-hidden="true" />
        </button>
      )}
      {picker && (
        <button
          className="case-files__action case-files__remove"
          type="button"
          disabled={disabled}
          onClick={() => picker.remove(entry)}
          aria-label={caseEditorText.removeFile(name)}
          title={
            entry.stepKey !== undefined
              ? caseEditorText.removeFromStep
              : caseEditorText.removeFromTestCase
          }
        >
          <X size={17} aria-hidden="true" />
        </button>
      )}
      {error && (
        <span className="case-files__error" role="alert">
          {error}
        </span>
      )}
      {preview && viewing && (
        <dialog
          className="case-files__preview"
          aria-label={name}
          ref={dialog}
          onClose={() => setViewing(false)}
          onKeyDown={(event) => {
            if (event.key === "Tab" || event.key === "Escape") event.stopPropagation();
          }}
        >
          <div>
            <bdi>{name}</bdi>
            <button
              type="button"
              className="case-files__action"
              aria-label={caseEditorText.closeImage}
              onClick={() => dialog.current?.close()}
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
          <img src={preview.url} alt={name} />
        </dialog>
      )}
    </li>
  );
}

export function CaseFileList(scope: FileScope & { stepIndex?: number }) {
  const { caseFiles, projectId, testCaseId, stepIndex } = scope;
  if (!caseFiles?.length) return null;
  const atStep = stepIndex !== undefined;
  return (
    <section
      className={atStep ? "case-files case-files--step" : "case-files"}
      aria-label={
        atStep ? caseEditorText.stepAttachments(stepIndex + 1) : caseEditorText.testCaseFiles
      }
    >
      {!atStep && (
        <h3>
          <Paperclip aria-hidden="true" size={17} />
          {caseEditorText.testCaseFiles} <span>{caseFiles.length}</span>
        </h3>
      )}
      <ul className="case-files__list">
        {caseFiles.map((file) => (
          <FileRow
            key={JSON.stringify([projectId, testCaseId, file.id])}
            scope={scope}
            entry={file}
            stepIndex={atStep ? undefined : file.stepIndex}
          />
        ))}
      </ul>
    </section>
  );
}

export function CaseFilePicker({
  files,
  disabled = false
}: {
  files: PickerState;
  disabled?: boolean | undefined;
}) {
  const list = useRef<HTMLUListElement>(null);
  const error = useRef<HTMLDivElement>(null);
  const [toast, setToast] = useState("");
  const blocked = disabled || files.disabled;
  const count = files.entries.length;
  const feedback = files.error || files.notice;
  useEffect(() => {
    // On wide screens the properties column scrolls independently. The changed
    // row can be behind the footer even when its coordinates are in the viewport.
    const target = error.current ?? list.current?.lastElementChild;
    const rect = target?.getBoundingClientRect();
    if (
      !feedback ||
      !rect?.height ||
      target?.contains(
        document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      )
    ) {
      setToast("");
      return;
    }
    setToast(feedback);
    const timer = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(timer);
  }, [feedback, count]);

  const rows = fileRows(files, blocked);
  return (
    <div
      className="case-files case-files--picker"
      role="group"
      aria-label={caseEditorText.testCaseAttachments}
    >
      <div className="case-files__heading">
        <strong>{commonText.attachments}</strong>
        {count > 0 && (
          <small>
            {count} {commonText.of} {maxFiles} · {formatSize(totalSize(files.entries))}
          </small>
        )}
      </div>
      <input
        type="file"
        hidden
        multiple
        ref={files.picker}
        disabled={blocked}
        aria-label={caseEditorText.selectFilesTestCase}
        onChange={(event) => {
          files.onPick(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      <button
        className="case-files__drop"
        type="button"
        disabled={blocked}
        data-dragging={files.dragging || undefined}
        aria-label={caseEditorText.attachFiles}
        onClick={() => files.choose()}
      >
        <span>
          <Paperclip size={17} aria-hidden="true" />
          {files.dragging ? caseEditorText.dropFilesHere : caseEditorText.attachFiles}
        </span>
        <small>{caseEditorText.dragFilesHereOrPaste}</small>
      </button>
      <small className="case-files__limits">{caseEditorText.up10Files5Mib}</small>
      {files.error && (
        <div className="case-files__error" role="alert" ref={error}>
          {files.error}
        </div>
      )}
      {rows.length > 0 && (
        <ul className="case-files__list" ref={list} aria-busy={files.busy}>
          {rows}
        </ul>
      )}
      <span role="status" className="case-files__live">
        {files.notice}
      </span>
      {toast &&
        createPortal(
          <div aria-hidden="true" className="case-files__toast">
            {toast}
          </div>,
          document.body
        )}
    </div>
  );
}

function fileRows(files: PickerState, blocked: boolean, stepKey?: number) {
  const rows = files.entries
    .filter((file) => file.stepKey === stepKey)
    .map((file) => (
      <FileRow key={file.id} entry={file} scope={files} picker={files} disabled={blocked} />
    ));
  if (files.removed && files.removed.entry.stepKey === stepKey) {
    const { entry, index } = files.removed;
    rows.splice(
      index,
      0,
      <li className="case-files__undo" key={"undo-" + entry.id}>
        <small>
          {caseEditorText.removedFile} <bdi title={entry.name}>{entry.name}</bdi>
        </small>
        <button
          type="button"
          disabled={blocked}
          autoFocus
          onClick={files.undo}
          aria-label={caseEditorText.undoFileRemoval}
        >
          <RotateCcw aria-hidden="true" size={15} />
          {caseEditorText.undo}
        </button>
      </li>
    );
  }

  return rows;
}

export function StepFiles({
  files,
  stepKey,
  number
}: {
  files: PickerState;
  stepKey: number;
  number: number;
}) {
  const rows = fileRows(files, files.disabled, stepKey);
  if (!rows.length) return null;
  return (
    <div className="case-files case-files--step">
      <ul className="case-files__list" aria-label={caseEditorText.stepAttachments(number)}>
        {rows}
      </ul>
    </div>
  );
}
