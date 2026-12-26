import { NativeDialog } from "../NativeDialog.js";
import { caseEditorText } from "../i18n/caseEditorText.js";
import { commonText } from "../i18n/commonText.js";
import { noun } from "../i18n/language.js";

import { ClipboardPaste } from "lucide-react";
import { useRef, useState } from "react";
import { parseSteps, type ClipboardStep } from "./caseStepClipboard.js";
import "./CaseStepsPaste.css";

export function CaseStepsPaste({
  remaining,
  onInsert
}: {
  remaining: number;
  onInsert: (steps: ClipboardStep[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const parsed = parseSteps(text, remaining);
  const steps = Array.isArray(parsed) ? parsed : [];
  const unit = noun(
    steps.length,
    caseEditorText.stepOne,
    caseEditorText.stepFew,
    caseEditorText.stepMany
  );
  return (
    <>
      <button
        className="case-paste-button"
        type="button"
        aria-label={caseEditorText.pasteListSteps}
        title={caseEditorText.pasteListStepsFromText}
        disabled={remaining <= 0}
        onClick={() => {
          dialog.current?.showModal();
          input.current?.focus();
        }}
      >
        <ClipboardPaste size={16} aria-hidden="true" />
        <span>{caseEditorText.pasteList}</span>
      </button>
      <NativeDialog
        ref={dialog}
        className="case-paste"
        aria-labelledby="case-paste-title"
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.code === "KeyS") event.preventDefault();
        }}
        onPaste={(event) => {
          // Spreadsheets may also supply a bitmap of the selected cells.
          if (event.clipboardData.getData("text/plain")) event.stopPropagation();
        }}
      >
        <h3 className="modal-dialog__header" id="case-paste-title">
          {caseEditorText.pasteListSteps}
        </h3>
        <div className="modal-dialog__body">
          <p>{caseEditorText.enterOneStepPerLine}</p>
          <textarea
            ref={input}
            rows={5}
            aria-label={caseEditorText.textOrTableRows}
            placeholder={caseEditorText.selectProductAddCartProceed}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="case-paste__preview">
            {typeof parsed === "string" && <small role="alert">{parsed}</small>}
            {Array.isArray(parsed) && !steps.length && (
              <p>{caseEditorText.previewStepsWillAppearHere}</p>
            )}
            {steps.length > 0 && (
              <>
                <strong role="status">
                  {caseEditorText.add} {steps.length} {unit} {caseEditorText.toTheEnd}
                </strong>
                <ol>
                  {steps.map(({ action, expected }, index) => (
                    <li key={index}>
                      {action}
                      {expected && <span>{expected}</span>}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </div>
        <div className="modal-dialog__footer case-paste__actions">
          <button type="button" onClick={() => dialog.current?.close()}>
            {commonText.cancel}
          </button>
          <button
            type="button"
            disabled={!steps.length}
            onClick={() => {
              dialog.current?.close();
              setText("");
              onInsert(steps);
            }}
          >
            {caseEditorText.insertSteps}
          </button>
        </div>
      </NativeDialog>
    </>
  );
}
