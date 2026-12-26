import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useModalDialog } from "./useModalDialog.js";
import "./ModalDialog.css";

type ModalDialogProps = {
  children: ReactNode;
  className?: string;
  backdropClassName?: string;
  labelledBy: string;
  describedBy?: string | undefined;
  onClose: () => void;
  busy?: boolean;
  closeOnBackdrop?: boolean;
};

export function ModalDialog({
  children,
  className = "",
  backdropClassName = "",
  labelledBy,
  describedBy,
  onClose,
  busy = false,
  closeOnBackdrop = false
}: ModalDialogProps) {
  const close = () => {
    if (!busy) onClose();
  };
  const ref = useModalDialog<HTMLElement>(close);
  return (
    <div
      className={("modal-backdrop " + backdropClassName).trim()}
      role="presentation"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={ref}
        role="dialog"
        className={("modal-dialog " + className).trim()}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
      >
        {children}
      </section>
    </div>
  );
}

export function ModalCloseButton({
  label,
  title,
  className = "",
  disabled,
  initialFocus,
  onClose
}: {
  label: string;
  title?: string;
  className?: string;
  disabled?: boolean;
  initialFocus?: boolean;
  onClose: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      className={("modal-dialog__close " + className).trim()}
      data-dialog-initial-focus={initialFocus}
      disabled={disabled}
      onClick={onClose}
    >
      <X aria-hidden="true" size={18} />
    </button>
  );
}
