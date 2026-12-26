import { NativeDialog } from "../NativeDialog.js";
import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseEditorText } from "../i18n/caseEditorText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { CloudOff, HardDrive } from "lucide-react";
import { captureDraft, storedDraft, type CaseDraft } from "./caseDraft.js";
import type { CaseFileInput } from "./CaseFiles.js";

const failure = caseEditorText.cannotSaveDraftBrowser;
type Options = {
  form: RefObject<HTMLFormElement | null>;
  storageKey: string | undefined;
  restored: CaseDraft | undefined;
  baseUpdatedAt: string | undefined;
  files: CaseFileInput[];
  locked: boolean;
  changed: () => boolean;
  onRestore: (draft: CaseDraft) => void;
  onClose: () => void;
};

export function useCaseDraft(options: Options) {
  const { form, storageKey, restored, baseUpdatedAt, onRestore, onClose } = options;
  const latest = useRef(options);
  const prompt = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<CaseDraft>();
  const [state, setStatus] = useState<"saved" | "failed" | "unavailable" | "">("");
  const status =
    state === "saved"
      ? caseEditorText.draftSaved
      : state === "failed"
        ? failure
        : state === "unavailable"
          ? caseEditorText.draftsAreUnavailableBrowser
          : "";
  const stopped = useRef(false);
  const ready = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const revision = useRef(0);
  const stored = useRef(Boolean(restored));
  useLayoutEffect(() => {
    latest.current = options;
  });

  function capture() {
    const config = latest.current;
    return captureDraft(config.form.current!, config.files, config.baseUpdatedAt);
  }
  async function flush() {
    clearTimeout(timer.current);
    const { storageKey: key, form, locked, changed } = latest.current;
    if (stopped.current || !key || !ready.current || locked || !form.current) return false;
    const dirty = changed();
    if (!dirty && !stored.current) {
      setStatus("");
      return false;
    }
    const current = ++revision.current;
    stored.current = dirty;
    try {
      await storedDraft(key, dirty ? capture() : null);
      if (current === revision.current) setStatus(dirty ? "saved" : "");
      return dirty;
    } catch {
      setStatus("failed");
      return false;
    }
  }
  function schedule() {
    if (!ready.current || stopped.current) return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 420);
  }

  function edited() {
    if (!ready.current || stopped.current) return;
    revision.current++;
    setStatus("");
    schedule();
  }

  useLayoutEffect(() => {
    if (!storageKey || !form.current) return;
    const el = form.current;
    let active = true;
    stopped.current = false;
    const enable = () => {
      ready.current = true;
      schedule();
    };
    if (restored) {
      const reference = el.querySelector<HTMLInputElement>('[name="reference"]');
      if (reference) reference.value = restored.reference;
      enable();
    } else {
      void storedDraft(storageKey).then(
        (snapshot) => {
          if (!active) return;
          if (snapshot) {
            setPending(snapshot);
            prompt.current?.showModal?.();
          } else enable();
        },
        () => {
          if (active) setStatus("unavailable");
        }
      );
    }
    const observer = new MutationObserver(schedule);
    const fields = el.querySelector("fieldset");
    if (fields)
      observer.observe(fields, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["value"]
      });
    const save = () => {
      void flush();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") save();
    };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", visibility);
    el.addEventListener("input", edited);
    for (const name of ["change", "click", "drop"]) el.addEventListener(name, schedule);
    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", visibility);
      el.removeEventListener("input", edited);
      for (const name of ["change", "click", "drop"]) el.removeEventListener(name, schedule);
      clearTimeout(timer.current);
      if (ready.current && !stopped.current) save();
      ready.current = false;
    };
  }, [storageKey, form, restored]);
  useEffect(() => {
    if (!options.locked) schedule();
  }, [options.locked]);

  async function clear() {
    stopped.current = true;
    clearTimeout(timer.current);
    if (storageKey) await storedDraft(storageKey, null).catch(() => setStatus("failed"));
  }
  function restore(snapshot: CaseDraft) {
    stopped.current = true;
    onRestore(snapshot);
  }
  const conflict = pending && pending.baseUpdatedAt !== baseUpdatedAt;
  const failed = state !== "saved";
  return {
    capture,
    restore,
    clear,
    available: Boolean(storageKey),
    async keep() {
      if (await flush()) {
        stopped.current = true;
        onClose();
      }
    },
    status: status && (
      <span
        className="case-draft-state"
        data-error={failed}
        title={status}
        aria-label={status}
        role="status"
      >
        {failed ? <CloudOff size={16} /> : <HardDrive size={16} />}
        <span>{status}</span>
      </span>
    ),
    error: status && failed ? status : undefined,
    prompt: (
      <NativeDialog
        ref={prompt}
        className="case-editor__discard case-draft-prompt"
        aria-labelledby="case-recover-title"
        onDismiss={onClose}
      >
        {pending && (
          <>
            <h3 className="modal-dialog__header" id="case-recover-title">
              {caseEditorText.restoreDraft}
            </h3>
            <div className="modal-dialog__body">
              <p>
                {caseEditorText.browserChangesSavedOn}{" "}
                {new Date(pending.savedAt).toLocaleString(locale)}.<br />
                <strong>{pending.data.name || caseEditorText.untitled}</strong>
              </p>
              {conflict && <p role="alert">{caseEditorText.testCaseChangedSinceDraft}</p>}
              {status && <small role="alert">{status}</small>}
            </div>
            <div className="modal-dialog__footer">
              <button type="button" onClick={onClose}>
                {commonText.close}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!storageKey) return;
                  try {
                    await storedDraft(storageKey, null);
                  } catch {
                    setStatus("failed");
                    return;
                  }
                  setPending(undefined);
                  prompt.current?.close();
                  ready.current = true;
                  setStatus("");
                  schedule();
                }}
              >
                {caseEditorText.deleteDraft}
              </button>
              <button type="button" onClick={() => restore(pending)}>
                {caseCommonText.restore}
              </button>
            </div>
          </>
        )}
      </NativeDialog>
    )
  };
}
