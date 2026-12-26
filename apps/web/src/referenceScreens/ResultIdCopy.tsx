import { commonText } from "../i18n/commonText.js";
import { resultText } from "../i18n/resultText.js";
import { CopyButton } from "../CopyButton.js";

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
  return (
    <div className="reference-result-id-copy">
      <code title={resultId}>
        {label}: {resultId}
      </code>
      <CopyButton
        value={resultId}
        label={resultText.copy(label, resultId)}
        title={resultText.copyWithValue(label)}
        caption={compact ? undefined : commonText.copy}
      />
    </div>
  );
}
