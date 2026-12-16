import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent
} from "react";
import type { TestCaseFile } from "../m1WorkspaceTypes.js";

export type CaseFile = TestCaseFile;
export type CaseFileInput = (
  { id: string } | { name: string; mediaType: string; base64: string }
) & {
  stepIndex?: number;
};

export type FileScope = {
  projectId: string;
  testCaseId?: string | undefined;
  caseFiles?: readonly CaseFile[] | undefined;
};
export type FileRoute = Pick<FileScope, "projectId" | "testCaseId">;
// Keep a row key, never its position, while the editor is open.
export type Entry = Omit<CaseFile, "stepIndex"> & {
  stepKey?: number | undefined;
  local?: File;
  input?: CaseFileInput;
};
type FileState = {
  entries: Entry[];
  removed?: { entry: Entry; index: number } | undefined;
  error: string;
  notice: string;
};

export const mib = 1024 * 1024;
export const maxFileSize = 5 * mib;
const maxTotalSize = 10 * mib;
export const maxFiles = 10;
export const binaryType = "application/octet-stream";
const invalidFileName = /[\\/:|\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u;
const mime = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;

export function totalSize(entries: CaseFile[]) {
  return entries.reduce((sum, item) => sum + item.size, 0);
}

function checkFile(file: CaseFile, entries: CaseFile[]) {
  if (entries.length >= maxFiles) return "К кейсу можно прикрепить до 10 файлов.";
  if (
    !file.name ||
    file.name.length > 255 ||
    /^\.{1,2}$/.test(file.name) ||
    invalidFileName.test(file.name)
  )
    return "Проверьте имя файла. Допустимо до 255 символов без путей, двоеточий и вертикальных черт.";
  if (!file.size) return `Файл «${file.name}» пуст.`;
  if (file.size > maxFileSize) return `Файл «${file.name}» больше 5 МиБ.`;
  if (totalSize(entries) + file.size > maxTotalSize)
    return `Файл «${file.name}» не помещается. Общий предел — 10 МиБ.`;
  return "";
}

function localEntry(file: File, id: number): Entry {
  const type = file.type.split(";")[0]?.toLowerCase().trim() ?? "";
  const mediaType = type.length <= 127 && mime.test(type) ? type : binaryType;
  return { id: `local-${id}`, local: file, name: file.name.trim(), mediaType, size: file.size };
}

function transferredFiles(data: DataTransfer) {
  if (data.files?.length) return Array.from(data.files);
  return Array.from(data.items ?? []).flatMap((item) => {
    const file = item.kind === "file" && item.getAsFile();
    return file ? [file] : [];
  });
}

function hasFileTransfer(data: DataTransfer) {
  return data.types?.includes("Files") || Boolean(data.files?.length);
}

function targetStep(target: EventTarget | null) {
  const key =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-step-key]")?.dataset.stepKey
      : undefined;
  return key === undefined ? undefined : Number(key);
}

function restoreFiles(saved: readonly CaseFile[], draft?: readonly CaseFileInput[]): FileState {
  const entries: Entry[] = [];
  let error = "";
  const inputs =
    draft ??
    saved.map(({ id, stepIndex }) => ({
      id,
      ...(stepIndex !== undefined ? { stepIndex } : {})
    }));
  for (const [index, { stepIndex: stepKey, ...input }] of inputs.entries()) {
    try {
      if ("id" in input) {
        const file = saved.find((item) => item.id === input.id);
        if (!file) throw new Error();
        const { id, name, size, mediaType } = file;
        entries.push({ id, name, size, mediaType, stepKey, input });
      } else {
        const { base64, mediaType, name } = input;
        if (base64.length > 4 * Math.ceil(maxFileSize / 3)) throw new Error();
        const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
        const local = new File([bytes], name, { type: mediaType });
        const entry = { ...localEntry(local, -index - 1), stepKey, input };
        if (checkFile(entry, entries)) throw new Error();
        entries.push(entry);
      }
    } catch {
      error = "Не все файлы черновика удалось восстановить. Проверьте вложения.";
    }
  }
  return { entries, error, notice: "" };
}

// Empty rows are omitted when the editor serializes manualSteps. Reject a
// file on an empty row instead of attaching it to the following action.
export function prepareStepFiles(
  inputs: CaseFileInput[],
  form: FormData
): { caseFiles: CaseFileInput[] } | { index: number; message: string } {
  let count = 0;
  const positions = form
    .getAll("stepAction")
    .map((action) => (String(action).trim() ? count++ : undefined));
  const caseFiles: CaseFileInput[] = [];
  for (const input of inputs) {
    if (input.stepIndex === undefined) caseFiles.push(input);
    else {
      const stepIndex = positions[input.stepIndex];
      if (stepIndex === undefined)
        return { index: input.stepIndex, message: "Добавьте действие для этого вложения." };
      caseFiles.push({ ...input, stepIndex });
    }
  }
  return { caseFiles };
}

export function useCaseFiles({
  projectId,
  testCaseId,
  caseFiles = [],
  draftFiles,
  textTemplate = false,
  disabled = false
}: FileScope & {
  draftFiles?: CaseFileInput[] | undefined;
  textTemplate?: boolean;
  disabled?: boolean | undefined;
}) {
  const nextId = useRef(0);
  const [dragging, setDragging] = useState<"case" | number>();
  const [state, setState] = useState<FileState>(() => restoreFiles(caseFiles, draftFiles));
  const [order, setOrder] = useState<number[]>();
  const active = useCallback(
    (entry: Entry) => entry.stepKey === undefined || !order || order.includes(entry.stepKey),
    [order]
  );
  // Deleted steps keep their files available for Undo, outside the active quota.
  const entries = state.entries.filter(active);
  const removed = state.removed && active(state.removed.entry) ? state.removed : undefined;
  const reading = entries.find((entry) => !entry.input);
  const picker = useRef<HTMLInputElement>(null);
  const pickerStep = useRef<number | undefined>(undefined);
  // Text mode presents a flat list, but retains each row key until the user
  // commits the change or switches back to the original step pairs.
  function restoreSteps(unchanged: boolean) {
    setState((current) => ({
      ...current,
      removed: undefined,
      entries: current.entries.filter(active).map((entry) => ({
        ...entry,
        stepKey: unchanged ? position(entry) : undefined
      }))
    }));
    setOrder(undefined);
  }

  // Read one file at a time. Removing an unfinished entry cancels its read,
  // and a late callback can never reinsert it or change the selection order.
  useEffect(() => {
    if (!reading?.local) return;
    const reader = new FileReader();
    const fail = () =>
      setState((current) =>
        current.entries.includes(reading)
          ? {
              ...current,
              entries: current.entries.filter((entry) => entry !== reading),
              error: `Не удалось прочитать «${reading.name}». Выберите файл ещё раз.`,
              notice: ""
            }
          : current
      );
    reader.onerror = fail;
    reader.onload = () => {
      const base64 = typeof reader.result === "string" && reader.result.split(",")[1];
      if (!base64) return fail();
      const input = { name: reading.name, mediaType: reading.mediaType, base64 };
      setState((current) => ({
        ...current,
        entries: current.entries.map((entry) => (entry === reading ? { ...entry, input } : entry))
      }));
    };
    try {
      reader.readAsDataURL(reading.local);
    } catch {
      fail();
    }
    return () => {
      reader.onerror = reader.onload = null;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [reading]);

  function add(files: File[], stepKey?: number) {
    if (disabled || !files.length) return;
    const added = files.map((file) => ({ ...localEntry(file, ++nextId.current), stepKey }));
    setState((current) => {
      const entries = current.entries.slice();
      const errors = [];
      for (const entry of added) {
        const error = checkFile(entry, entries.filter(active));
        if (error) errors.push(error);
        else entries.push(entry);
      }
      const accepted = entries.length - current.entries.length;
      const notice =
        accepted === 1
          ? `Добавлен файл «${entries.at(-1)?.name}».`
          : accepted > 1
            ? `Добавлено ${accepted} ${accepted < 5 ? "файла" : "файлов"}.`
            : "";
      const error =
        errors.length > 1 ? `Пропущено файлов — ${errors.length}. ${errors[0]}` : (errors[0] ?? "");
      return { ...current, entries, error, notice };
    });
  }

  function remove(entry: Entry) {
    if (disabled) return;
    setState((current) => {
      const index = current.entries.findIndex((item) => item.id === entry.id);
      if (index < 0) return current;
      const entries = current.entries.slice();
      const removed = entries.splice(index, 1)[0]!;
      return { entries, removed: { entry: removed, index }, notice: "", error: "" };
    });
  }

  function undo() {
    if (disabled) return;
    setState((current) => {
      if (!current.removed) return current;
      const { entry, index } = current.removed;
      const error = checkFile(entry, current.entries.filter(active));
      if (error) return { ...current, error };
      const entries = current.entries.slice();
      entries.splice(index, 0, entry);
      return { entries, notice: `Файл «${entry.name}» восстановлен.`, error: "" };
    });
  }

  function position(entry: Entry) {
    if (entry.stepKey === undefined) return undefined;
    return order ? order.indexOf(entry.stepKey) : entry.stepKey;
  }

  const visible = textTemplate
    ? entries.map((entry) => ({ ...entry, stepKey: undefined }))
    : entries;
  const inputs: CaseFileInput[] = [];
  for (const entry of visible) {
    if (!entry.input) continue;
    const stepIndex = position(entry);
    inputs.push(stepIndex === undefined ? entry.input : { ...entry.input, stepIndex });
  }

  return {
    projectId,
    testCaseId,
    entries: visible,
    setOrder,
    restoreSteps,
    canRestore(key: number) {
      const restored = state.entries.filter((entry) => active(entry) || entry.stepKey === key);
      return restored.length <= maxFiles && totalSize(restored) <= maxTotalSize;
    },
    dragging: dragging === "case",
    draggingStep: typeof dragging === "number" ? dragging : undefined,
    picker,
    choose(key?: number) {
      pickerStep.current = key;
      picker.current?.click();
    },
    onPick(files: File[]) {
      add(files, pickerStep.current);
      pickerStep.current = undefined;
    },
    disabled,
    add,
    remove,
    undo,
    error: state.error,
    notice: state.notice,
    removed:
      textTemplate && removed
        ? { ...removed, entry: { ...removed.entry, stepKey: undefined } }
        : removed,
    dirty:
      visible.length !== caseFiles.length ||
      visible.some(
        (entry, index) =>
          entry.local ||
          entry.id !== caseFiles[index]?.id ||
          position(entry) !== caseFiles[index]?.stepIndex
      ),
    busy: Boolean(reading),
    caseFiles: inputs,
    onPaste(event: ClipboardEvent<HTMLFormElement>) {
      const files = transferredFiles(event.clipboardData);
      if (!files.length) return;
      event.preventDefault();
      add(files, targetStep(event.target));
    },
    onDragOver(event: DragEvent<HTMLFormElement>) {
      if (!hasFileTransfer(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = disabled ? "none" : "copy";
      setDragging(disabled ? undefined : (targetStep(event.target) ?? "case"));
    },
    onDragLeave(event: DragEvent<HTMLFormElement>) {
      if (!(
        event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
      )) {
        setDragging(undefined);
      }
    },
    onDrop(event: DragEvent<HTMLFormElement>) {
      if (!hasFileTransfer(event.dataTransfer)) return;
      event.preventDefault();
      setDragging(undefined);
      add(transferredFiles(event.dataTransfer), targetStep(event.target));
    }
  };
}

export type PickerState = ReturnType<typeof useCaseFiles>;
