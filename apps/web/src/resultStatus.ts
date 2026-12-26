import { statusText } from "./i18n/statusText.js";

import type { ResultStatus } from "./m1WorkspaceTypes.js";

export const statusLabels: Record<ResultStatus, string> = {
  passed: statusText.passed.label,
  failed: statusText.failed.label,
  broken: statusText.broken.label,
  unknown: statusText.unknown.label,
  skipped: statusText.skipped.label,
  muted: statusText.quarantine.label
};

export function formatVerdict(status: ResultStatus): string {
  return statusLabels[status];
}

export function formatStatus(status: string): string {
  if (status === "passed") return statusText.successful.label;
  return Object.hasOwn(statusLabels, status) ? statusLabels[status as ResultStatus] : status;
}

export const statusSearchTerms: Record<ResultStatus, string> = {
  passed: statusText.successful.terms + " " + statusText.passed.terms,
  failed: statusText.failed.terms,
  broken: statusText.broken.terms,
  unknown: statusText.unknown.terms,
  skipped: statusText.skipped.terms,
  muted: statusText.quarantine.terms
};
