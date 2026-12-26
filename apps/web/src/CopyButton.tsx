import { Check, Copy, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyText } from "./copyText.js";
import { commonText } from "./i18n/commonText.js";
import "./CopyButton.css";

type CopyProps = {
  value: string;
  label: string;
  caption?: string | undefined;
  title?: string;
  success?: string;
  failure?: string;
  manualHint?: string;
  autoFocus?: boolean;
};

type CopyState = "idle" | "copied" | "error";

export function CopyButton({
  value,
  label,
  caption,
  title = label,
  success = commonText.copied,
  failure = commonText.cannotCopy,
  manualHint,
  autoFocus
}: CopyProps) {
  const [state, setState] = useState<CopyState>("idle");
  const button = useRef<HTMLButtonElement>(null);
  const feedback = useRef<HTMLSpanElement>(null);
  const manual = useRef<HTMLTextAreaElement>(null);
  const operation = useRef(0);
  const manualTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setState("idle");
    return () => {
      // Ignore late clipboard promises after selection changes or unmount.
      operation.current++;
      window.clearTimeout(manualTimer.current);
    };
  }, [value]);

  useEffect(() => {
    if (state === "idle") return;
    if (manual.current) {
      manual.current.focus();
      manual.current.select();
      return;
    }
    const message = feedback.current;
    if (message?.isConnected) message.showPopover?.();
    const timeout = window.setTimeout(() => setState("idle"), state === "copied" ? 2500 : 5000);
    return () => window.clearTimeout(timeout);
  }, [state]);

  async function copy() {
    window.clearTimeout(manualTimer.current);
    const current = ++operation.current;
    setState("idle");
    try {
      await copyText(value);
      if (current === operation.current) setState("copied");
    } catch {
      if (current === operation.current) setState("error");
    }
  }

  function finishManualCopy() {
    // Let the browser finish copying the selection before removing its textarea.
    window.clearTimeout(manualTimer.current);
    manualTimer.current = window.setTimeout(() => {
      setState("copied");
      button.current?.focus({ preventScroll: true });
    }, 0);
  }

  const Icon = state === "copied" ? Check : state === "error" ? TriangleAlert : Copy;
  return (
    <>
      <button
        ref={button}
        type="button"
        className={caption ? "copy-button" : "copy-button copy-button--icon"}
        aria-label={label}
        title={title}
        autoFocus={autoFocus}
        data-state={state}
        onClick={() => void copy()}
      >
        <Icon size={16} aria-hidden="true" />
        {caption && <span>{caption}</span>}
      </button>
      {state === "error" && manualHint ? (
        <label className="copy-manual">
          {manualHint}
          <textarea
            ref={manual}
            readOnly
            value={value}
            onCopy={finishManualCopy}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      ) : state !== "idle" ? (
        <span
          ref={feedback}
          popover="manual"
          className="copy-feedback typography-role-meta"
          role="status"
          data-state={state}
        >
          {state === "copied" ? success : failure}
        </span>
      ) : null}
    </>
  );
}
