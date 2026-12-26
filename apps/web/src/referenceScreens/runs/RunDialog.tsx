import { commonText } from "../../i18n/commonText.js";
import { X } from "lucide-react";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal?.();
    return () => dialog.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      className={withPreview ? "runs-ui runs-dialog runs-dialog--preview" : "runs-ui runs-dialog"}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit(event);
        }}
        aria-busy={busy}
      >
        <header className="runs-between">
          <h2>{title}</h2>
          <button
            className="runs-square"
            type="button"
            aria-label={commonText.close}
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="runs-dialog-body">{children}</div>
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
    </dialog>
  );
}
