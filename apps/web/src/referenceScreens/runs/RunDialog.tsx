import { commonText } from "../../i18n/commonText.js";
import { ModalCloseButton } from "../../ModalDialog.js";
import { NativeDialog } from "../../NativeDialog.js";
import type { FormEvent, ReactNode } from "react";
import "./Runs.css";

export function RunDialog({
  title,
  children,
  onClose,
  onSubmit,
  actions,
  error,
  withPreview = false,
  busy = false
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  actions: ReactNode;
  error?: string | undefined;
  withPreview?: boolean;
  busy?: boolean;
}) {
  return (
    <NativeDialog
      openOnMount
      className={withPreview ? "runs-ui runs-dialog runs-dialog--preview" : "runs-ui runs-dialog"}
      aria-label={title}
      busy={busy}
      onDismiss={onClose}
    >
      <form
        className="modal-dialog__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit(event);
        }}
        aria-busy={busy}
      >
        <header className="runs-between">
          <h2>{title}</h2>
          <ModalCloseButton label={commonText.close} disabled={busy} onClose={onClose} />
        </header>
        <div className="runs-dialog-body modal-dialog__body">{children}</div>
        <footer className="runs-actions">
          {error && (
            <span className="runs-error" role="alert">
              {error}
            </span>
          )}
          <button type="button" disabled={busy} onClick={onClose}>
            {commonText.cancel}
          </button>
          {actions}
        </footer>
      </form>
    </NativeDialog>
  );
}
