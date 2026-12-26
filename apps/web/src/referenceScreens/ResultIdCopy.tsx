import { commonText } from "../i18n/commonText.js";
import { resultText } from "../i18n/resultText.js";
import { Copy } from "lucide-react";
import { useEffect, useState } from "react";

import "./ResultIdCopy.css";

export function ResultIdCopy({
  compact = false,
  label = resultText.resultId,
  resultId
}: {
  compact?: boolean;
  label?: string;
  resultId: string;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  useEffect(() => setCopyState("idle"), [resultId]);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(resultId);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };

  return (
    <div className="reference-result-id-copy">
      <code title={resultId}>
        {label}: {resultId}
      </code>
      <button
        aria-label={resultText.copy(label, resultId)}
        onClick={() => void copyId()}
        title={resultText.copyWithValue(label)}
        type="button"
      >
        <Copy aria-hidden="true" size={14} />
        {!compact && commonText.copy}
      </button>
      {copyState !== "idle" ? (
        <span aria-live="polite" role="status">
          {copyState === "copied" ? commonText.copied : commonText.cannotCopy}
        </span>
      ) : null}
    </div>
  );
}
