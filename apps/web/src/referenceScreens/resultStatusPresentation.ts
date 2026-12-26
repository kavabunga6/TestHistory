import { statusText } from "../i18n/statusText.js";

import { launchCommonText } from "../i18n/launchCommonText.js";
import { resultText } from "../i18n/resultText.js";
import type { ResultStatus } from "../m1Workspace.js";

/** Keep status summaries and their colored distributions in the same reading order. */
export const resultStatusOrder: readonly ResultStatus[] = [
  "failed",
  "broken",
  "unknown",
  "passed",
  "skipped",
  "muted"
];

export const resultStatusGroupLabels: Record<ResultStatus, string> = {
  failed: resultText.failed,
  broken: resultText.broken,
  unknown: resultText.unknown,
  passed: launchCommonText.passed,
  skipped: resultText.skipped,
  muted: statusText.quarantine.label
};
