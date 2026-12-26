import { useLayoutEffect, useRef } from "react";

const focusable = "button, [href], input, select, textarea, summary, [tabindex], [contenteditable]";
const layers: HTMLElement[] = [];
let previousOverflow = "";

function canFocus(element: HTMLElement) {
  return (
    element.tabIndex >= 0 &&
    !element.matches(":disabled") &&
    !element.closest('[hidden], [inert], [aria-hidden="true"], dialog:not([open])') &&
    (element.checkVisibility?.({ checkVisibilityCSS: true }) ?? true)
  );
}

function cycleFocus(dialog: HTMLElement, event: KeyboardEvent) {
  const elements = Array.from(dialog.querySelectorAll<HTMLElement>(focusable)).filter(canFocus);
  const first = elements[0];
  const last = elements.at(-1);
  const focused = document.activeElement;
  if (!first || !last) {
    event.preventDefault();
    dialog.focus();
  } else if (
    focused === dialog ||
    !dialog.contains(focused) ||
    focused === (event.shiftKey ? first : last)
  ) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function useModalDialog<T extends HTMLElement>(onClose: () => void, active = true) {
  const dialogRef = useRef<T>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!active || !dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!layers.length) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    layers.push(dialog);

    const initial = dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]");
    (initial && canFocus(initial) ? initial : dialog).focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        (event.key !== "Escape" && event.key !== "Tab")
      )
        return;
      // A native child dialog owns its own focus and cancel event, including inside the case editor.
      if (
        !dialog ||
        layers.at(-1) !== dialog ||
        dialog.querySelector("dialog[open]") ||
        (globalThis.CSS?.supports?.("selector(:modal)") && document.querySelector("dialog:modal"))
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!event.repeat) closeRef.current();
      } else {
        cycleFocus(dialog, event);
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const top = layers.at(-1) === dialog;
      layers.splice(layers.indexOf(dialog), 1);
      if (!layers.length) document.body.style.overflow = previousOverflow;
      if (top) (opener?.isConnected ? opener : layers.at(-1))?.focus({ preventScroll: true });
    };
  }, [active]);
  return dialogRef;
}
