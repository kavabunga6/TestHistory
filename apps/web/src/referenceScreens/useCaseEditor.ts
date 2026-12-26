import { caseEditorText } from "../i18n/caseEditorText.js";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CaseLibraryContent } from "@testhistory/contracts";
import { useModalDialog } from "../useModalDialog.js";
import type { CaseProperties, TestCaseLink, TestResult } from "../m1WorkspaceTypes.js";
import { readCustomFields, type FieldError } from "./CaseCustomFields.js";
import {
  useCaseFiles,
  prepareStepFiles,
  type CaseFile,
  type CaseFileInput
} from "./useCaseFiles.js";
import type { LibraryRequest } from "./CaseLibrary.js";
import { readCaseProperties, type PropertyError } from "./CaseProperties.js";
import { maxScenarioLength, type StepError } from "./CaseSteps.js";
import { applyLibraryTemplate, asLibraryTemplate, type CaseDraft } from "./caseDraft.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";
import { useCaseDraft } from "./useCaseDraft.js";
import { useCaseTemplate } from "./useCaseTemplate.js";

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

export type EditorSessionProps = CaseEditorProps & {
  storageKey: string | undefined;
  restored: CaseDraft | undefined;
  onRestore: (draft: CaseDraft) => void;
};

function readManualSteps(form: FormData) {
  const manualSteps: NonNullable<CaseFormData["manualSteps"]> = [];
  const expectedValues = form.getAll("stepExpected");
  let length = 0;
  for (const [index, raw] of form.getAll("stepAction").entries()) {
    const action = String(raw);
    const expected = String(expectedValues[index] ?? "");
    if (!action.trim() && !expected.trim()) continue;
    if (!action.trim()) return { index, message: caseEditorText.addActionExpectedResult };
    length += action.length + (manualSteps.length ? 1 : 0);
    if (length > maxScenarioLength) {
      return { index, message: caseEditorText.limitCombinedLengthAllActions };
    }
    manualSteps.push({ action, expected });
  }
  return manualSteps;
}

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

export function useCaseEditor({
  storageKey,
  restored,
  baseUpdatedAt,
  onRestore,
  projectId,
  testCaseId,
  initial: original,
  initialFiles,
  draftFiles,
  mode,
  onClose,
  onSave
}: EditorSessionProps) {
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
  const clearStepError = useCallback(() => setStepError(undefined), []);
  const canLink =
    mode !== "edit" ||
    original?.automationId !== undefined ||
    original?.automationIds !== undefined;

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

  function readTemplate() {
    const data = readCase(new FormData(dialogRef.current!), original, canLink, true);
    if ("index" in data) return data.message;
    return { name: data.name, content: asLibraryTemplate(data) };
  }

  function applyTemplate(content: CaseLibraryContent) {
    if (files.busy) return caseEditorText.waitAttachmentsLoad;
    const next = applyLibraryTemplate(draft.capture(), content);
    if (typeof next === "string") return next;
    draft.restore(next);
    return undefined;
  }

  return {
    initial,
    freshCopy,
    canLink,
    busy,
    error,
    files,
    draft,
    scenario,
    dialogRef,
    discardRef,
    nameRef,
    focusStep,
    jumpTo,
    requestClose,
    handleSubmit,
    library,
    setLibrary,
    readTemplate,
    applyTemplate,
    nameError,
    linkError,
    fieldError,
    propertyError,
    stepError,
    clearStepError,
    clearFieldError: () => setFieldError(undefined),
    clearPropertyError: () => setPropertyError(undefined),
    clearNameError: () => setNameError(false),
    clearLinkError: () => setLinkError(false)
  };
}
