import { useId, useState } from "react";
import { Check, ChevronDown, Copy, FileText, TriangleAlert } from "lucide-react";

const previewLines = 4;
const stackFrame = /^\s*at\s+(?:(?:async|new)\s+)?\S+(?:\s*\(|:(?:\d+|<line>|<col>)\s*$)/i;

// The signature supplied by the cluster API often starts with the defect title.
function splitDescription(text: string, title: string) {
  const lines = text.trim().split(/\r?\n/);
  if (lines[0]?.trim() === title.trim()) lines.shift();
  const firstFrame = lines.findIndex((line) => stackFrame.test(line));
  const stack = firstFrame < 0 ? [] : lines.splice(firstFrame);
  return { message: lines.join("\n").trim(), stack };
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);

  // Self-hosted HTTP instances may not expose the Clipboard API.
  const input = document.createElement("textarea");
  const focused = document.activeElement;
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  try {
    input.focus({ preventScroll: true });
    input.select();
    if (!document.execCommand("copy")) throw new Error("Copy unavailable");
  } finally {
    input.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

export function CopyDefectText({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");

  async function copy() {
    try {
      await copyText(value);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  }

  return (
    <span className="defect-copy">
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => void copy()}
        onBlur={() => setStatus("idle")}
      >
        {status === "copied" ? <Check size={16} /> : <Copy size={16} />}
      </button>
      <span role="status">
        {status === "error" ? "Не удалось скопировать" : status === "copied" ? "Скопировано" : null}
      </span>
    </span>
  );
}

export function DefectDescription({
  text,
  title,
  diagnostic = false
}: {
  text: string;
  title: string;
  diagnostic?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const stackId = useId();
  const { message, stack } = splitDescription(text, title);
  const canExpand = stack.length > previewLines;
  const heading = diagnostic ? "Причина сбоя" : "Описание дефекта";
  const Icon = diagnostic ? TriangleAlert : FileText;
  if (!message && !stack.length) return null;
  return (
    <section
      className={`defects-reference-section ${diagnostic ? "defects-reference-diagnostic" : "defects-reference-description"}`}
      aria-label={heading}
    >
      <header>
        <h3>
          <Icon size={18} aria-hidden="true" />
          {heading}
        </h3>
        <CopyDefectText
          value={text}
          label={diagnostic ? "Скопировать причину сбоя" : "Скопировать описание дефекта"}
        />
      </header>
      <div className="defect-description-body">
        {message && <div className="defect-message">{message}</div>}
        {stack.length > 0 && (
          <div className="defect-trace">
            <pre
              id={stackId}
              aria-label="Стек вызовов"
              className={canExpand && !expanded ? "is-preview" : undefined}
            >
              {(expanded ? stack : stack.slice(0, previewLines)).map((line, index) => {
                // Normalized signatures can end in :<line> or :<col> without a closing parenthesis.
                const source = /(?:\)|:<line>|:<col>)$/.test(line) ? line.lastIndexOf("(") : -1;
                return (
                  <code key={index}>
                    <span>
                      {source > 0 ? line.slice(0, source) : line}
                      {source > 0 && (
                        <span className="defect-frame-source">{line.slice(source)}</span>
                      )}
                    </span>
                  </code>
                );
              })}
            </pre>
            {canExpand && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={stackId}
                onClick={() => setExpanded(!expanded)}
              >
                <ChevronDown size={16} aria-hidden="true" />
                {expanded ? "Свернуть стек" : `Показать весь стек (${stack.length})`}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
