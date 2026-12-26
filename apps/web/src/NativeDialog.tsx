import { useEffect, useRef, type ComponentPropsWithoutRef, type RefObject } from "react";
import "./ModalDialog.css";
import "./NativeDialog.css";

type Props = Omit<ComponentPropsWithoutRef<"dialog">, "open" | "onCancel"> & {
  ref?: RefObject<HTMLDialogElement | null>;
  busy?: boolean;
  onDismiss?: () => void;
  openOnMount?: boolean;
};

// Use the browser's top layer for dialogs inside the editor and other nested forms.
export function NativeDialog({
  ref,
  className,
  openOnMount = false,
  busy = false,
  onDismiss,
  onKeyDown,
  ...props
}: Props) {
  const localRef = useRef<HTMLDialogElement>(null);
  const dialogRef = ref ?? localRef;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!openOnMount || !dialog) return;
    dialog.showModal?.();
    return () => dialog.close?.();
  }, [dialogRef, openOnMount]);

  function dismiss() {
    if (busy) return;
    if (onDismiss) onDismiss();
    else dialogRef.current?.close();
  }

  return (
    <dialog
      {...props}
      ref={dialogRef}
      className={["modal-dialog", className].filter(Boolean).join(" ")}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onKeyDown={(event) => {
        // A keyboard shortcut inside a nested dialog must not submit or close its parent form.
        event.stopPropagation();
        onKeyDown?.(event);
        if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (!event.repeat) dismiss();
        }
      }}
    />
  );
}
