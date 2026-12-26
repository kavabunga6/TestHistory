import { NativeDialog } from "../NativeDialog.js";
import { ModalCloseButton } from "../ModalDialog.js";
import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseEditorText } from "../i18n/caseEditorText.js";
import { commonText } from "../i18n/commonText.js";
import {
  BookOpen,
  Check,
  ChevronDown,
  CopyPlus,
  FilePenLine,
  FilePlus2,
  ListChecks,
  ListPlus,
  Paperclip
} from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { AutomationPicker } from "./AutomationPicker.js";
import { CaseCustomFields } from "./CaseCustomFields.js";
import { CaseFilePicker } from "./CaseFiles.js";
import { CaseLibrary } from "./CaseLibrary.js";
import { AutomationProperties, CaseBasicFields } from "./CaseProperties.js";
import { CaseSteps, maxScenarioLength } from "./CaseSteps.js";
import { draftKey, type CaseDraft } from "./caseDraft.js";
import { useCaseEditor, type CaseEditorProps, type EditorSessionProps } from "./useCaseEditor.js";
import "./CaseEditor.css";
import "./CaseAuthoring.css";

export type { CaseEditorProps, CaseFormData } from "./useCaseEditor.js";

const editorLabels = {
  create: { title: caseEditorText.newTestCase, save: commonText.create, Icon: FilePlus2 },
  edit: { title: caseEditorText.editTestCase, save: commonText.save, Icon: FilePenLine },
  copy: { title: caseEditorText.copyOfTestCase, save: caseCommonText.createCopy, Icon: CopyPlus }
};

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

function EditorSession(props: EditorSessionProps) {
  const {
    mode,
    projectId,
    currentUserName,
    cases = [],
    restored,
    initialAutomations,
    initialFiles,
    onClose
  } = props;
  const editor = useCaseEditor(props);
  const {
    initial,
    freshCopy,
    canLink,
    busy,
    files,
    draft,
    scenario,
    dialogRef,
    discardRef,
    nameRef,
    focusStep,
    requestClose,
    handleSubmit,
    library,
    setLibrary,
    nameError,
    linkError,
    fieldError,
    propertyError,
    stepError,
    clearStepError
  } = editor;
  const [outline, setOutline] = useState<string[]>([]);
  const [activeStep, setActiveStep] = useState<number>();
  const labels = editorLabels[mode];
  const name = initial?.name ?? "";

  return createPortal(
    <div className="modal-backdrop case-editor-backdrop">
      <form
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="case-editor-title"
        aria-busy={busy || files.busy}
        className="modal-dialog case-editor"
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
            title={caseCommonText.projectLibrary}
            aria-label={caseCommonText.projectLibrary}
            onClick={() => setLibrary({ kind: "template" })}
          >
            <BookOpen size={17} />
            <span>{caseEditorText.library}</span>
          </button>
          <ModalCloseButton label={commonText.close} onClose={requestClose} disabled={busy} />
        </header>
        <fieldset className="modal-dialog__body" disabled={busy}>
          <div className="case-editor__identity">
            <label>
              <span>
                {commonText.title} <span aria-hidden="true">*</span>
              </span>
              <input
                ref={nameRef}
                name="name"
                required
                maxLength={500}
                defaultValue={freshCopy ? caseEditorText.copy(name.slice(0, 492)) : name}
                placeholder={caseEditorText.whatToTest}
                aria-invalid={nameError}
                aria-describedby={nameError ? "case-name-error" : undefined}
                onChange={editor.clearNameError}
              />
              {nameError ? (
                <small id="case-name-error" role="alert">
                  {caseEditorText.enterTestCaseName}
                </small>
              ) : null}
            </label>
            <label>
              {commonText.status}
              <span className="case-editor__status">
                <select
                  name="workflowStatus"
                  defaultValue={freshCopy ? "draft" : (initial?.workflowStatus ?? "draft")}
                >
                  <option value="draft">{commonText.draft}</option>
                  <option value="active">{commonText.active}</option>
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
              onChange={editor.clearPropertyError}
            />
            {scenario.prompt}
            <label>
              {commonText.description}
              <textarea
                name="description"
                rows={4}
                maxLength={50000}
                defaultValue={initial?.description}
                placeholder={caseEditorText.testObjective}
              />
            </label>
            <label>
              {commonText.preconditions}
              <textarea
                name="precondition"
                rows={4}
                maxLength={50000}
                defaultValue={initial?.precondition}
                placeholder={caseEditorText.whatPrepareBeforeYouStart}
              />
            </label>
            {scenario.template === "text" ? (
              <label className="case-text-scenario">
                {caseCommonText.textScenario}
                <textarea
                  name="stepAction"
                  rows={10}
                  maxLength={maxScenarioLength}
                  defaultValue={scenario.text}
                  placeholder={caseEditorText.describeActionsChecksOwnWords}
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
                    title={caseEditorText.insertStepFromLibrary}
                    aria-label={caseEditorText.insertStepFromLibrary}
                    onClick={() => setLibrary({ kind: "step", ...args })}
                  >
                    <BookOpen size={16} />
                    <span>{caseEditorText.fromLibrary}</span>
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
              {caseCommonText.overallExpectedResult}
              <textarea
                name="expectedResult"
                rows={4}
                maxLength={50000}
                defaultValue={initial?.expectedResult}
                placeholder={caseEditorText.whatYouExpectHappenEnd}
              />
            </label>
            <CaseCustomFields
              projectId={projectId}
              initial={initial?.customFields}
              initialRows={restored?.rows}
              error={fieldError}
              onChange={editor.clearFieldError}
            />
          </div>
          <aside className="case-editor__properties" aria-label={caseCommonText.testCaseProperties}>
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
                onChange={editor.clearLinkError}
              />
            ) : null}
            <AutomationProperties initial={initial?.caseProperties} />
            <label>
              {commonText.tags}
              <input
                name="tags"
                defaultValue={initial?.tags.join(", ")}
                placeholder={caseCommonText.separateWithCommas}
              />
            </label>
            <label>
              {caseCommonText.owners}
              <input
                name="members"
                defaultValue={initial?.members.join(", ")}
                placeholder={caseCommonText.separateWithCommas}
              />
            </label>
            <div className="case-editor__files">
              <CaseFilePicker files={files} disabled={busy} />
              {mode === "copy" && Boolean(initialFiles?.length) && (
                <small>{caseEditorText.filesStayOriginalTestCase}</small>
              )}
            </div>
            {scenario.template !== "text" && outline.length >= 4 ? (
              <nav className="case-editor__outline" aria-label={caseEditorText.jumpToStep}>
                <h3>
                  {commonText.steps} <span>{outline.length}</span>
                </h3>
                {outline.map((label, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-current={index === activeStep ? "step" : undefined}
                    aria-label={caseEditorText.goToStep(index + 1, label)}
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
            readTemplate={editor.readTemplate}
            apply={editor.applyTemplate}
          />
        )}
        <NativeDialog
          ref={discardRef}
          className="case-editor__discard"
          role="alertdialog"
          aria-labelledby="case-discard-title"
          aria-describedby="case-discard-body"
        >
          <h3 className="modal-dialog__header" id="case-discard-title">
            {caseEditorText.confirmDiscard}
          </h3>
          <div className="modal-dialog__body">
            <p id="case-discard-body">
              {draft.available
                ? caseEditorText.keepingDraftSavesChangesFiles
                : caseEditorText.youWillLoseAnyUnsaved}
            </p>
            {draft.error && <small role="alert">{draft.error}</small>}
          </div>
          <div className="modal-dialog__footer">
            <button type="button" onClick={() => discardRef.current?.close()}>
              {caseEditorText.continueEditing}
            </button>
            {draft.available && (
              <button type="button" disabled={files.busy} onClick={() => void draft.keep()}>
                {caseEditorText.keepDraft}
              </button>
            )}
            <button type="button" onClick={() => void draft.clear().then(onClose)}>
              {caseEditorText.leaveWithoutSaving}
            </button>
          </div>
        </NativeDialog>
        <EditorFooter editor={editor} saveLabel={labels.save} />
      </form>
    </div>,
    document.body
  );
}

function EditorFooter({
  editor,
  saveLabel
}: {
  editor: ReturnType<typeof useCaseEditor>;
  saveLabel: string;
}) {
  const { error, busy, dialogRef, focusStep, jumpTo, scenario, files, requestClose } = editor;
  return (
    <footer>
      {!error && (
        <nav className="case-editor__jumps" aria-label={caseEditorText.editorSections}>
          <button
            type="button"
            disabled={busy}
            title={caseEditorText.goToSteps}
            aria-label={caseEditorText.goToSteps}
            onClick={() =>
              dialogRef.current?.querySelector('[name="stepAction"]')
                ? focusStep(0)
                : jumpTo(".case-editor__add")
            }
          >
            <ListChecks size={17} aria-hidden="true" />
            <span>{scenario.template === "text" ? caseCommonText.scenario : commonText.steps}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            title={caseEditorText.goToCustomFields}
            aria-label={caseEditorText.goToCustomFields}
            onClick={() => jumpTo('.case-fields__add:enabled, [name="customKey"]')}
          >
            <ListPlus size={17} aria-hidden="true" />
            <span>{commonText.fields}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            title={caseEditorText.goToFiles}
            aria-label={caseEditorText.goToFiles}
            onClick={() => jumpTo(".case-files__drop")}
          >
            <Paperclip size={17} aria-hidden="true" />
            <span>{commonText.files}</span>
          </button>
        </nav>
      )}
      {error ? <small role="alert">{error}</small> : null}
      <button disabled={busy} type="button" onClick={requestClose}>
        {commonText.cancel}
      </button>
      <button
        disabled={busy || files.busy}
        type="submit"
        aria-keyshortcuts="Control+s Meta+s"
        title={caseEditorText.saveCtrlSOrS}
      >
        <Check size={16} aria-hidden="true" />
        {busy ? commonText.saving : files.busy ? caseEditorText.readingFiles : saveLabel}
      </button>
    </footer>
  );
}
