import {
  BookOpen,
  Check,
  ChevronDown,
  CopyPlus,
  FilePenLine,
  FilePlus2,
  ListChecks,
  ListPlus,
  Paperclip,
  X
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { useModalDialog } from "../AppDialogs.js";
import type { CaseProperties, TestCaseLink, TestResult } from "../m1WorkspaceTypes.js";
import { AutomationPicker } from "./AutomationPicker.js";
import { CaseCustomFields, readCustomFields, type FieldError } from "./CaseCustomFields.js";
import { CaseFilePicker, useCaseFiles, type CaseFile, type CaseFileInput } from "./CaseFiles.js";
import { prepareStepFiles } from "./useCaseFiles.js";
import {
  AutomationProperties,
  CaseBasicFields,
  readCaseProperties,
  type PropertyError
} from "./CaseProperties.js";
import { useCaseTemplate } from "./useCaseTemplate.js";
import { CaseSteps, maxScenarioLength, type StepError } from "./CaseSteps.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";

import { CaseLibrary, type LibraryRequest } from "./CaseLibrary.js";
import { useCaseDraft } from "./useCaseDraft.js";
import { applyLibraryTemplate, asLibraryTemplate, draftKey, type CaseDraft } from "./caseDraft.js";
import "./CaseEditor.css";
import "./CaseAuthoring.css";

export type CaseFormData = {
  name: string;
  workflowStatus: "draft" | "active";
  description: string;
  precondition?: string;
  manualSteps?: Array<{ action: string; expected: string }>;
  scenario: string;
  expectedResult: string;
  members: string[];
  tags: string[];
  automationId?: string | undefined;
  automationIds?: string[];
  caseProperties?: CaseProperties;
  customFields?: Record<string, string>;
  caseFiles?: CaseFileInput[];
};

export type CaseEditorProps = {
  sourceId?: string | undefined;
  baseUpdatedAt?: string | undefined;
  projectId: string;
  currentUserName?: string | undefined;
  cases?: TestResult[];
  initial?: CaseFormData | undefined;
  initialAutomations?: TestCaseLink[] | undefined;
  testCaseId?: string | undefined;
  initialFiles?: CaseFile[] | undefined;
  draftFiles?: CaseFileInput[] | undefined;
  mode: "create" | "edit" | "copy";
  onClose: () => void;
  onSave: (data: CaseFormData) => Promise<void>;
};

function readManualSteps(form: FormData) {
  const manualSteps: NonNullable<CaseFormData["manualSteps"]> = [];
  const expectedValues = form.getAll("stepExpected");
  let length = 0;
  for (const [index, raw] of form.getAll("stepAction").entries()) {
    const action = String(raw);
    const expected = String(expectedValues[index] ?? "");
    if (!action.trim() && !expected.trim()) continue;
    if (!action.trim()) return { index, message: "Добавьте действие для этого результата." };
    length += action.length + (manualSteps.length ? 1 : 0);
    if (length > maxScenarioLength) {
      return { index, message: "Сократите действия до 50 000 символов на весь сценарий." };
    }
    manualSteps.push({ action, expected });
  }
  return manualSteps;
}

const editorLabels = {
  create: { title: "Новый тест-кейс", save: "Создать", Icon: FilePlus2 },
  edit: { title: "Редактирование тест-кейса", save: "Сохранить", Icon: FilePenLine },
  copy: { title: "Копия тест-кейса", save: "Создать копию", Icon: CopyPlus }
};

function splitList(value: string, initial?: string[]) {
  if (initial && value === initial.join(", ")) return initial;
  return [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ];
}

function readCase(
  form: FormData,
  initial: CaseFormData | undefined,
  canLink: boolean,
  newCase: boolean
): CaseFormData | StepError | FieldError | PropertyError {
  const properties = readCaseProperties(form, initial?.caseProperties, newCase);
  if ("index" in properties) return properties;
  const manualSteps = readManualSteps(form);
  if (!Array.isArray(manualSteps)) return manualSteps;
  const fields = readCustomFields(form, initial?.customFields);
  if ("index" in fields) return fields;
  const text = (field: string) => String(form.get(field) ?? "");
  const automationIds = form.getAll("automationIds").map(String);
  return {
    name: text("name") === initial?.name ? initial.name : text("name").trim(),
    workflowStatus: text("workflowStatus") === "draft" ? "draft" : "active",
    description: text("description"),
    precondition: text("precondition"),
    manualSteps,
    scenario: manualSteps.map((step) => step.action).join("\n"),
    expectedResult: text("expectedResult"),
    members: splitList(text("members"), initial?.members),
    tags: splitList(text("tags"), initial?.tags),
    ...properties,
    ...fields,
    ...(canLink ? { automationId: text("automationId") } : {}),
    ...(canLink &&
    ((!newCase && initial?.automationIds) ||
      automationIds.length > 1 ||
      (automationIds.length && (newCase || automationIds[0] !== initial?.automationId)))
      ? { automationIds }
      : {})
  };
}

export function CaseEditor(props: CaseEditorProps) {
  const [storageKey] = useState(() => draftKey(props));
  const [session, setSession] = useState<{ id: number; draft?: CaseDraft }>({ id: 0 });
  return (
    <EditorSession
      key={session.id}
      {...props}
      storageKey={storageKey}
      restored={session.draft}
      onRestore={(draft) => setSession({ id: session.id + 1, draft })}
    />
  );
}

function EditorSession({
  storageKey,
  restored,
  baseUpdatedAt,
  onRestore,
  projectId,
  currentUserName,
  cases = [],
  testCaseId,
  initial: original,
  initialAutomations,
  initialFiles,
  draftFiles,
  mode,
  onClose,
  onSave
}: CaseEditorProps & {
  storageKey: string | undefined;
  restored: CaseDraft | undefined;
  onRestore: (draft: CaseDraft) => void;
}) {
  const initial = restored?.data ?? original;
  const [library, setLibrary] = useState<LibraryRequest>();
  const freshCopy = mode === "copy" && !restored;
  const { busy, error, submit } = useAutomationFormSubmit();
  const dialogRef = useModalDialog<HTMLFormElement>(requestClose);
  const scenario = useCaseTemplate(dialogRef, initial);
  const files = useCaseFiles({
    projectId,
    testCaseId,
    caseFiles: mode === "edit" ? initialFiles : undefined,
    draftFiles: restored?.files ?? draftFiles,
    textTemplate: scenario.template === "text",
    disabled: busy
  });
  const [fieldError, setFieldError] = useState<FieldError>();
  const [propertyError, setPropertyError] = useState<PropertyError>();
  const newCase = mode !== "edit";
  const discardRef = useRef<HTMLDialogElement>(null);
  const originalRef = useRef<string | undefined>(undefined);
  const nameRef = useRef<HTMLInputElement>(null);
  const [nameError, setNameError] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const [stepError, setStepError] = useState<StepError>();
  const [outline, setOutline] = useState<string[]>([]);
  const [activeStep, setActiveStep] = useState<number>();
  const clearStepError = useCallback(() => setStepError(undefined), []);
  const canLink =
    mode !== "edit" ||
    original?.automationId !== undefined ||
    original?.automationIds !== undefined;
  const labels = editorLabels[mode];
  const name = initial?.name ?? "";

  useEffect(() => {
    if (dialogRef.current && originalRef.current === undefined) {
      originalRef.current = JSON.stringify(
        readCase(new FormData(dialogRef.current), initial, canLink, newCase)
      );
    }
  }, [dialogRef, initial, canLink, newCase]);

  useEffect(() => {
    nameRef.current?.focus();
    if (mode === "copy") nameRef.current?.setSelectionRange(0, 0);
  }, [mode]);

  const hasChanges = useCallback(() => {
    if (!dialogRef.current) return false;
    if (restored || files.busy || files.dirty) return true;
    const data = readCase(new FormData(dialogRef.current), initial, canLink, newCase);
    return "index" in data || JSON.stringify(data) !== originalRef.current;
  }, [dialogRef, files.busy, files.dirty, initial, canLink, newCase, restored]);

  const draft = useCaseDraft({
    form: dialogRef,
    restored,
    storageKey,
    files: files.caseFiles,
    baseUpdatedAt,
    locked: busy || files.busy,
    changed: hasChanges,
    onRestore,
    onClose
  });

  useEffect(() => {
    function confirmReload(event: BeforeUnloadEvent) {
      if (busy || hasChanges()) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", confirmReload);
    return () => window.removeEventListener("beforeunload", confirmReload);
  }, [busy, hasChanges]);

  function requestClose() {
    if (busy || !dialogRef.current) return;
    if (library) {
      setLibrary(undefined);
      return;
    }
    if (discardRef.current?.open) {
      discardRef.current.close();
      return;
    }
    if (hasChanges()) {
      discardRef.current?.showModal();
      return;
    }
    onClose();
  }

  function focusStep(index: number) {
    const actions = dialogRef.current?.querySelectorAll<HTMLTextAreaElement>('[name="stepAction"]');
    const target = actions?.[index];
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "center" });
  }

  function jumpTo(selector: string) {
    const target = dialogRef.current?.querySelector<HTMLElement>(selector);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "center" });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || files.busy || event.currentTarget.querySelector("dialog[open]")) return;
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? "");
    if (!text("name").trim()) {
      setNameError(true);
      nameRef.current?.focus();
      return;
    }
    if (text("automationQuery").trim()) {
      setLinkError(true);
      event.currentTarget.querySelector<HTMLInputElement>('[name="automationQuery"]')?.focus();
      return;
    }
    const data = readCase(form, original, canLink, newCase);
    if ("index" in data) {
      if ("field" in data) {
        if (data.field === "section" || data.field === "reference")
          setPropertyError(data as PropertyError);
        else setFieldError(data as FieldError);
        const input = event.currentTarget.querySelectorAll<HTMLElement>(
          '[name="' + data.field + '"]'
        )[data.index];
        input?.focus({ preventScroll: true });
        input?.scrollIntoView?.({ block: "center" });
        return;
      }
      setStepError(data);
      focusStep(data.index);
      return;
    }
    const prepared = prepareStepFiles(files.caseFiles, form);
    if ("index" in prepared) {
      setStepError(prepared);
      focusStep(prepared.index);
      return;
    }
    // The API requires explicit file positions only when their steps change.
    const includeFiles =
      files.dirty ||
      prepared.caseFiles.some(({ stepIndex }, i) => {
        if (stepIndex === undefined) return false;
        const before = original?.manualSteps?.[stepIndex];
        const after = data.manualSteps?.[stepIndex];
        return (
          stepIndex !== initialFiles?.[i]?.stepIndex ||
          before?.action !== after?.action ||
          before?.expected !== after?.expected
        );
      });
    void submit(async () => {
      await onSave(includeFiles ? { ...data, caseFiles: prepared.caseFiles } : data);
      await draft.clear();
      onClose();
    });
  }

  return createPortal(
    <div className="confirm-delete-backdrop case-editor-backdrop">
      <form
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-editor-title"
        aria-busy={busy || files.busy}
        className="case-editor"
        tabIndex={-1}
        noValidate
        onPaste={files.onPaste}
        onDragOver={files.onDragOver}
        onDragLeave={files.onDragLeave}
        onDrop={files.onDrop}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            (event.code === "KeyS" || event.key.toLowerCase() === "s")
          ) {
            event.preventDefault();
            if (!event.repeat && !event.nativeEvent.isComposing)
              event.currentTarget.requestSubmit();
          }
        }}
        onSubmit={handleSubmit}
      >
        <header>
          <span className="case-editor__icon" aria-hidden="true">
            <labels.Icon size={21} />
          </span>
          <h2 className="typography-role-title" id="case-editor-title">
            {labels.title}
          </h2>
          {draft.status}
          <button
            type="button"
            disabled={busy || files.busy}
            className="case-library-open"
            title="Библиотека проекта"
            aria-label="Библиотека проекта"
            onClick={() => setLibrary({ kind: "template" })}
          >
            <BookOpen size={17} />
            <span>Библиотека</span>
          </button>
          <button type="button" disabled={busy} onClick={requestClose} aria-label="Закрыть">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <fieldset disabled={busy}>
          <div className="case-editor__pair case-editor__identity">
            <label>
              <span>
                Название <span aria-hidden="true">*</span>
              </span>
              <input
                ref={nameRef}
                name="name"
                required
                maxLength={500}
                defaultValue={freshCopy ? `${name.slice(0, 492)} (копия)` : name}
                placeholder="Что проверяем"
                aria-invalid={nameError}
                aria-describedby={nameError ? "case-name-error" : undefined}
                onChange={() => setNameError(false)}
              />
              {nameError ? (
                <small id="case-name-error" role="alert">
                  Укажите название тест-кейса.
                </small>
              ) : null}
            </label>
            <label>
              Статус
              <span className="case-editor__status">
                <select
                  name="workflowStatus"
                  defaultValue={freshCopy ? "draft" : (initial?.workflowStatus ?? "draft")}
                >
                  <option value="draft">Черновик</option>
                  <option value="active">Активный</option>
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </span>
            </label>
          </div>
          <div className="case-editor__content" data-template={scenario.template}>
            <CaseBasicFields
              initial={initial?.caseProperties}
              cases={cases}
              currentUserName={currentUserName}
              template={scenario.template}
              onTemplate={(next) => {
                clearStepError();
                scenario.choose(next, files.restoreSteps);
              }}
              error={propertyError}
              onChange={() => setPropertyError(undefined)}
            />
            {scenario.prompt}
            <div className="case-editor__pair case-editor__description">
              <label>
                Описание
                <textarea
                  name="description"
                  rows={4}
                  maxLength={50000}
                  defaultValue={initial?.description}
                  placeholder="Цель проверки"
                />
              </label>
              <label>
                Предусловия
                <textarea
                  name="precondition"
                  rows={4}
                  maxLength={50000}
                  defaultValue={initial?.precondition}
                  placeholder="Что подготовить до начала"
                />
              </label>
            </div>
            {scenario.template === "text" ? (
              <label className="case-text-scenario">
                Текстовый сценарий
                <textarea
                  name="stepAction"
                  rows={10}
                  maxLength={maxScenarioLength}
                  defaultValue={scenario.text}
                  placeholder="Опишите действия и проверки в свободной форме"
                />
              </label>
            ) : (
              <CaseSteps
                files={files}
                library={(args) => (
                  <button
                    type="button"
                    disabled={files.busy}
                    className="case-steps-library"
                    title="Вставить шаг из библиотеки"
                    aria-label="Вставить шаг из библиотеки"
                    onClick={() => setLibrary({ kind: "step", ...args })}
                  >
                    <BookOpen size={16} />
                    <span>Из библиотеки</span>
                  </button>
                )}
                onSaveStep={(step) => setLibrary({ kind: "step", step })}
                initial={scenario.steps}
                template={scenario.template}
                error={stepError}
                onChange={clearStepError}
                onFocusStep={setActiveStep}
                onOutlineChange={setOutline}
              />
            )}
            <label>
              Общий ожидаемый результат
              <textarea
                name="expectedResult"
                rows={4}
                maxLength={50000}
                defaultValue={initial?.expectedResult}
                placeholder="Чем должна завершиться проверка"
              />
            </label>
            <CaseCustomFields
              initial={initial?.customFields}
              initialRows={restored?.rows}
              error={fieldError}
              onChange={() => setFieldError(undefined)}
            />
          </div>
          <aside className="case-editor__properties" aria-label="Свойства тест-кейса">
            {canLink ? (
              <AutomationPicker
                projectId={projectId}
                initialIds={
                  freshCopy
                    ? []
                    : (initial?.automationIds ??
                      (initial?.automationId ? [initial.automationId] : []))
                }
                initialTargets={initialAutomations}
                invalid={linkError}
                onChange={() => setLinkError(false)}
              />
            ) : null}
            <AutomationProperties initial={initial?.caseProperties} />
            <label>
              Теги
              <input
                name="tags"
                defaultValue={initial?.tags.join(", ")}
                placeholder="Через запятую"
              />
            </label>
            <label>
              Владельцы
              <input
                name="members"
                defaultValue={initial?.members.join(", ")}
                placeholder="Через запятую"
              />
            </label>
            <div className="case-editor__files">
              <CaseFilePicker files={files} disabled={busy} />
              {mode === "copy" && Boolean(initialFiles?.length) && (
                <small>
                  Файлы исходного кейса останутся в оригинале. Для копии прикрепите их заново.
                </small>
              )}
            </div>
            {scenario.template !== "text" && outline.length >= 4 ? (
              <nav className="case-editor__outline" aria-label="Переход к шагу">
                <h3>
                  Шаги <span>{outline.length}</span>
                </h3>
                {outline.map((label, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-current={index === activeStep ? "step" : undefined}
                    aria-label={`Перейти к шагу ${index + 1} — ${label}`}
                    onClick={() => focusStep(index)}
                  >
                    <span>{index + 1}</span>
                    <span>{label}</span>
                  </button>
                ))}
              </nav>
            ) : null}
          </aside>
        </fieldset>
        {draft.prompt}
        {library && (
          <CaseLibrary
            request={library}
            projectId={projectId}
            onClose={() => setLibrary(undefined)}
            readTemplate={() => {
              const data = readCase(new FormData(dialogRef.current!), original, canLink, true);
              if ("index" in data) return data.message;
              return { name: data.name, content: asLibraryTemplate(data) };
            }}
            apply={(content) => {
              if (files.busy) return "Дождитесь загрузки вложений.";
              const next = applyLibraryTemplate(draft.capture(), content);
              if (typeof next === "string") return next;
              draft.restore(next);
              return undefined;
            }}
          />
        )}
        <dialog
          ref={discardRef}
          className="case-editor__discard"
          role="alertdialog"
          aria-labelledby="case-discard-title"
          aria-describedby="case-discard-body"
        >
          <h3 id="case-discard-title">Выйти без сохранения?</h3>
          <p id="case-discard-body">
            {draft.available
              ? "Черновик сохранит изменения и файлы в этом браузере. Если выйти без сохранения, черновик будет удалён."
              : "Несохранённые изменения в тест-кейсе будут потеряны."}
          </p>
          <div>
            <button type="button" onClick={() => discardRef.current?.close()}>
              Продолжить работу
            </button>
            {draft.available && (
              <button type="button" disabled={files.busy} onClick={() => void draft.keep()}>
                Оставить черновик
              </button>
            )}
            <button type="button" onClick={() => void draft.clear().then(onClose)}>
              Выйти без сохранения
            </button>
          </div>
          {draft.error && <small role="alert">{draft.error}</small>}
        </dialog>
        <footer>
          {!error && (
            <nav className="case-editor__jumps" aria-label="Разделы редактора">
              <button
                type="button"
                disabled={busy}
                title="Перейти к шагам"
                aria-label="Перейти к шагам"
                onClick={() =>
                  dialogRef.current?.querySelector('[name="stepAction"]')
                    ? focusStep(0)
                    : jumpTo(".case-editor__add")
                }
              >
                <ListChecks size={17} aria-hidden="true" />
                <span>{scenario.template === "text" ? "Сценарий" : "Шаги"}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                title="Перейти к дополнительным полям"
                aria-label="Перейти к дополнительным полям"
                onClick={() => jumpTo('.case-fields__add:enabled, [name="customKey"]')}
              >
                <ListPlus size={17} aria-hidden="true" />
                <span>Поля</span>
              </button>
              <button
                type="button"
                disabled={busy}
                title="Перейти к файлам"
                aria-label="Перейти к файлам"
                onClick={() => jumpTo(".case-files__drop")}
              >
                <Paperclip size={17} aria-hidden="true" />
                <span>Файлы</span>
              </button>
            </nav>
          )}
          {error ? <small role="alert">{error}</small> : null}
          <button disabled={busy} type="button" onClick={requestClose}>
            Отмена
          </button>
          <button
            disabled={busy || files.busy}
            type="submit"
            aria-keyshortcuts="Control+s Meta+s"
            title="Сохранить (Ctrl + S или ⌘ + S)"
          >
            <Check size={16} aria-hidden="true" />
            {busy ? "Сохраняем…" : files.busy ? "Читаем файлы…" : labels.save}
          </button>
        </footer>
      </form>
    </div>,
    document.body
  );
}
