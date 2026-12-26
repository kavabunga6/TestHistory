import { commonText } from "../i18n/commonText.js";
import { defectsText } from "../i18n/defectsText.js";
import { useId, useState } from "react";
import { Check, ChevronDown, Copy, FileText, TriangleAlert } from "lucide-react";

import { copyText } from "../copyText.js";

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
        {status === "error"
          ? commonText.cannotCopy
          : status === "copied"
            ? commonText.copied
            : null}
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
  const heading = diagnostic ? commonText.failureReason : defectsText.defectDescription;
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
          label={diagnostic ? defectsText.copyFailureReason : defectsText.copyDefectDescription}
        />
      </header>
      <div className="defect-description-body">
        {message && <div className="defect-message">{message}</div>}
        {stack.length > 0 && (
          <div className="defect-trace">
            <pre
              id={stackId}
              aria-label={commonText.stackTrace}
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
                {expanded
                  ? commonText.collapseStackTrace
                  : commonText.showFullStackTrace(stack.length)}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
