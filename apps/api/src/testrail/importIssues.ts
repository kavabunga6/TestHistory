type IssueList<T> = { issues: T[]; omitted?: number };

function append<T>(report: IssueList<T>, issue: NoInfer<T>) {
  if (report.issues.length < 100) report.issues.push(issue);
  else report.omitted = (report.omitted ?? 0) + 1;
}

// An expected skip (e.g. a deleted source row) keeps the batch's existing status.
export function recordSkip<T extends { reason: string }>(
  report: IssueList<T> & { skipped: number },
  issue: NoInfer<T>,
  count = 1
) {
  report.skipped += count;
  append(report, issue);
}

// The same reason can be a notice or a failure depending on what the importer
// was doing. Classify it when counting it, even when the page log is full.
export function recordIssue<T extends { reason: string }>(
  report: IssueList<T> & {
    status: "complete" | "partial";
    failed: number;
    conflicts: number;
    skipped: number;
  },
  issue: NoInfer<T>,
  counter?: "failed" | "conflicts" | "skipped"
) {
  report.status = "partial";
  if (counter) report[counter]++;
  append(report, counter === "failed" ? { ...issue, kind: "error" } : issue);
}
