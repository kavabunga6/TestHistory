import { uiTerms } from "./i18n/interfaceTerms.js";
import { commonText } from "./i18n/commonText.js";
import type {
  TestCaseHistoryComparePage,
  TestCaseHistoryCompareValue
} from "./m1WorkspaceTypes.js";
import { sanitizeProjectionText } from "./workspaceSanitizers.js";

export function containsSensitiveHistoryCompareText(value: string) {
  return (
    sanitizeProjectionText(value) !== value ||
    /\b(?:authorization|raw-sensitive|baseResultUuid|targetResultUuid)\b|Downloads/i.test(value)
  );
}

export function safeHistoryText(value: string, fallback: string = uiTerms.redacted) {
  const text = value.trim();
  return !text || containsSensitiveHistoryCompareText(text) ? fallback : text;
}

export function getCompareDisplayValue(
  value: TestCaseHistoryCompareValue,
  masked = false
): {
  text: string;
  className?: string;
} {
  if (masked || (typeof value !== "string" && value.state !== "visible")) {
    return {
      text:
        typeof value !== "string" && value.state === "denied"
          ? commonText.hiddenByPermissions
          : uiTerms.redacted,
      className: "redacted"
    };
  }
  const text = safeHistoryText(
    typeof value === "string" ? value : (value.text ?? commonText.noValue)
  );
  return text === uiTerms.redacted ? { text, className: "redacted" } : { text };
}

// A flattened field such as "labels" can also contain a restricted subfield.
export function hiddenHistoryFields(compare: TestCaseHistoryComparePage): Set<string> {
  const fields = new Set(
    [
      ...(compare.availability?.unavailable ?? []),
      ...(compare.scope?.redactionApplied ? compare.scope.redactedFields : [])
    ].map((field) => field.split(".", 1)[0]!)
  );
  if (fields.has("branchBuild")) {
    fields.add("branch");
    fields.add("build");
  }
  if (fields.has("branch") || fields.has("build")) fields.add("branchBuild");
  return fields;
}

export function historyCompareDenied(compare: TestCaseHistoryComparePage | undefined) {
  return (
    compare?.availability?.state === "denied" ||
    compare?.scope?.permission === "denied" ||
    compare?.permissionAudit?.state === "denied"
  );
}
