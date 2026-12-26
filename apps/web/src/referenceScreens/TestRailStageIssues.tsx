import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { migrationText } from "../i18n/migrationText.js";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { TestRailJob, TestRailJobIssue, TestRailJobStage } from "@testhistory/contracts";
import { IssueList, type ImportIssue as StageIssue } from "./TestRailAnalyzerImport.js";

type StageReport = NonNullable<TestRailJob["reports"][TestRailJobStage]>;

// Jobs saved before the log recorded a kind used the same reason codes for
// different outcomes. In particular a catalog-wide 403 did not fail a step.
const legacyNotices: Record<TestRailJobStage, string[]> = {
  cases: ["duplicate", "deleted", "local_changes"],
  authoring: [
    "duplicate",
    "deleted",
    "local_changes",
    "ambiguous_step",
    "scenario_changed",
    "missing_case",
    "missing_field",
    "unsupported_field",
    "unsupported_steps"
  ],
  runs: [
    "active_filter",
    "missing_case",
    "no_linked_cases",
    "custom_status",
    "local_changes",
    "source_removed"
  ],
  details: ["missing_result", "missing_milestone", "local_changes", "attachment-conflict"],
  extras: ["missing_case", "local_changes", "source_removed", "duplicate"]
};

function legacyKind(stage: TestRailJobStage, issue: StageIssue) {
  if (
    [
      "paused",
      "interrupted",
      "recovered",
      "access_revoked",
      "connection_unavailable",
      "http-401",
      "http-429",
      "deadline",
      "request-limit"
    ].includes(issue.reason)
  )
    return "event";
  if (
    legacyNotices[stage].includes(issue.reason) ||
    (stage === "cases" &&
      issue.caseId === undefined &&
      [
        "invalid-folder",
        "folder-too-long",
        "project_mismatch",
        "pagination",
        "row-limit",
        "oversized-page"
      ].includes(issue.reason)) ||
    (stage === "authoring" && issue.reason === "http-403" && !issue.sharedStepId)
  )
    return "notice";
  return "error";
}

export function stageIssues(
  stage: TestRailJobStage,
  report: StageReport | undefined,
  journal: TestRailJobIssue[],
  batches?: number
) {
  let errors: StageIssue[] = [];
  const notices: StageIssue[] = [];
  if (report) {
    const clean =
      report.status === "complete" && !report.skipped && !report.conflicts && !report.failed;
    const entries = report.issues.length
      ? report.issues
      : journal.filter(
          (entry) => entry.stage === stage && (batches === undefined || entry.batch <= batches)
        );
    for (const issue of entries) {
      // Old jobs kept failed connection attempts even after a successful resume.
      if (!issue.kind && !report.issues.length && clean) continue;
      const kind = issue.kind ?? legacyKind(stage, issue);
      if (kind === "event") continue;
      if (kind === "notice" || (!issue.kind && !report.failed && report.issues.length))
        notices.push(issue);
      else if (report.failed) errors.push(issue);
    }
    // Older attempts to process the same batch can leave unmarked job-level
    // errors without source IDs. Avoid guessing if the totals still disagree.
    if (errors.length > report.failed)
      errors = errors.filter(
        (issue) => issue.kind === "error" || Object.keys(issue).some((key) => key.endsWith("Id"))
      );
    if (errors.length > report.failed) errors = errors.filter((issue) => issue.kind === "error");
  }
  return { stage, errors, notices };
}

type IssueGroup = {
  kind: "errors" | "notices";
  label: string;
  total: number;
  items: StageIssue[];
  summary?: string;
};

function noticeSummary(report: StageReport) {
  const notes = [];
  if (report.conflicts) notes.push(migrationText.conflictsLabel + report.conflicts + ")");
  if (report.skipped) notes.push(migrationText.skipped + report.skipped + ")");
  if ("missingCases" in report && report.missingCases)
    notes.push(migrationText.missingTestCase + report.missingCases + ")");
  if ("unlinked" in report && report.unlinked)
    notes.push(migrationText.unlinked + report.unlinked + ")");
  return notes.join(", ");
}

export function stageIssueGroups(
  stage: TestRailJobStage,
  report: StageReport | undefined,
  journal: TestRailJobIssue[],
  batches?: number
) {
  const groups: IssueGroup[] = [];
  if (!report) return groups;
  const { errors, notices } = stageIssues(stage, report, journal, batches);
  if (report.failed)
    groups.push({ kind: "errors", label: commonText.errors, total: report.failed, items: errors });

  // Old jobs have no notice count. Exclude omitted errors, and only fall
  // back to the overlapping object counters when no records are available.
  let total = report.noticeCount;
  if (total === undefined) {
    total = notices.length + Math.max(0, (report.omitted ?? 0) - (report.failed - errors.length));
    if (!total)
      total =
        report.conflicts +
        Math.max(
          report.skipped,
          "missingCases" in report ? report.missingCases : 0,
          "unlinked" in report ? report.unlinked : 0
        );
  }
  if (total || (!report.failed && report.status === "partial"))
    groups.push({
      kind: "notices",
      label: migrationText.warnings,
      total,
      items: notices,
      summary: noticeSummary(report)
    });
  return groups;
}

function IssuePanel({
  stage,
  group,
  id,
  open
}: {
  stage: TestRailJobStage;
  group: IssueGroup;
  id: string;
  open: boolean;
}) {
  const { kind, total, items, summary } = group;
  return (
    <div id={id} className={"rail-stage-issues rail-stage-" + kind} hidden={!open}>
      {open && (
        <>
          {summary && <strong>{summary}</strong>}
          {(!items.length || items.length < total) && (
            <p>
              {items.length
                ? migrationText.detailsAvailableLog +
                  items.length.toLocaleString(locale) +
                  (" " + commonText.of + " ") +
                  total.toLocaleString(locale) +
                  ")."
                : kind === "errors"
                  ? migrationText.logNoDetailsAboutErrors
                  : migrationText.logNoDetailsAboutWarnings}
            </p>
          )}
        </>
      )}
      <IssueList items={open ? items : []} stage={stage} toggleId={id + "-toggle"} />
    </div>
  );
}

export function StageStatus({
  stage,
  labelId,
  groups,
  status
}: {
  stage: TestRailJobStage;
  labelId: string;
  groups: IssueGroup[];
  status: string | undefined;
}) {
  const [expanded, setExpanded] = useState({ errors: false, notices: false });
  return (
    <>
      <strong aria-live="polite">
        {status}
        {groups.map(({ kind, label, total }) => {
          const id = labelId + "-" + kind;
          return (
            <button
              key={kind}
              id={id + "-toggle"}
              className={"rail-scope-toggle rail-issues-toggle rail-" + kind + "-toggle"}
              type="button"
              aria-describedby={labelId}
              aria-expanded={expanded[kind]}
              aria-controls={id}
              onClick={() => setExpanded((current) => ({ ...current, [kind]: !current[kind] }))}
            >
              {label} ({total ? total.toLocaleString(locale) : "—"})
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          );
        })}
      </strong>
      {groups.map((group) => (
        <IssuePanel
          key={group.kind}
          stage={stage}
          group={group}
          id={labelId + "-" + group.kind}
          open={expanded[group.kind]}
        />
      ))}
    </>
  );
}
