import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import { ChevronDown, ChevronRight, Paperclip } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { ResultTrace, ScenarioStep, TestResult } from "../m1Workspace.js";
import { formatStatus } from "../resultStatus.js";
import { collectTerminalFailurePaths, shouldExpandScenarioStep } from "../scenarioStepTree.js";
import { StepAttachmentRow } from "./CaseResultAttachments.js";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { StatusIcon } from "./LaunchesStatusIcon.js";

export function CaseResultSteps({
  result,
  failureJump,
  failurePath
}: {
  result: TestResult;
  failureJump: number;
  failurePath: string | undefined;
}) {
  const scenarioRef = useRef<HTMLDivElement>(null);
  const terminalFailurePaths = collectTerminalFailurePaths(result.steps);
  const fallbackPath =
    (result.status === "failed" || result.status === "broken") && terminalFailurePaths.length === 1
      ? terminalFailurePaths[0]
      : undefined;

  useLayoutEffect(() => {
    if (failureJump === 0 || failurePath === undefined) return;
    const step = scenarioRef.current?.querySelector<HTMLElement>(
      `[data-failure-step-path="${failurePath}"]`
    );
    if (!step) return;
    step.focus({ preventScroll: true });
    step.querySelector(".tc-detail-reference-step-line")?.scrollIntoView?.({ block: "center" });
  }, [failureJump, failurePath]);

  return result.steps.length === 0 ? (
    <p className="muted">{caseText.resultIncludedNoSteps}</p>
  ) : (
    <div
      className="tc-detail-reference-steps"
      key={`${result.id}-${failureJump}`}
      ref={scenarioRef}
      role="tree"
    >
      {result.steps.map((step, index) => (
        <StepTreeItem
          fallbackPath={fallbackPath}
          fallbackTrace={result.trace}
          index={index}
          key={`${result.id}-${step.name}-${index}`}
          path={`${index + 1}`}
          step={step}
        />
      ))}
    </div>
  );
}

function StepTreeItem({
  depth = 0,
  fallbackPath,
  fallbackTrace,
  index,
  path,
  step
}: {
  depth?: number;
  fallbackPath: string | undefined;
  fallbackTrace: ResultTrace | undefined;
  index: number;
  path: string;
  step: ScenarioStep;
}) {
  const childSteps = step.steps ?? [];
  const attachments = step.attachments ?? [];
  const hasChildren = childSteps.length > 0 || attachments.length > 0;
  const [expanded, setExpanded] = useState(() => shouldExpandScenarioStep(step));
  const trace = step.trace ?? (path === fallbackPath ? fallbackTrace : undefined);
  const hasFailure =
    (step.status === "failed" || step.status === "broken") &&
    (trace?.message.trim() || trace?.stack.some((line) => line.trim()));
  const failure =
    hasFailure && trace ? <StepFailure path={path} status={step.status} trace={trace} /> : null;

  return (
    <div
      className="tc-detail-reference-step-node"
      role="treeitem"
      aria-expanded={hasChildren ? expanded : undefined}
      data-failure-step-path={path}
      tabIndex={-1}
    >
      <div className={`tc-detail-reference-step-line ${step.status}`}>
        {hasChildren ? (
          <button
            className="tc-detail-reference-step-expander"
            type="button"
            aria-label={expanded ? commonText.collapseStep : caseText.expandStep}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
        ) : (
          <span className="tc-detail-reference-step-expander" aria-hidden="true" />
        )}
        <span className="tc-detail-reference-step-index" aria-label={caseCommonText.step(path)}>
          <span className="tc-detail-reference-step-index-full">
            {depth <= 1 ? path : index + 1}
          </span>
          <span className="tc-detail-reference-step-index-compact" aria-hidden="true">
            {index + 1}
          </span>
        </span>
        <span
          className={`tc-detail-reference-status-mark ${step.status}`}
          title={formatStatus(step.status)}
        >
          <StatusIcon status={step.status} />
        </span>
        <span className="tc-detail-reference-step-copy">
          <strong>{step.name}</strong>
        </span>
        {attachments.length > 0 ? (
          <span className="tc-detail-reference-step-attachments">
            <Paperclip size={13} />
            {attachments.length}
          </span>
        ) : null}
        <span className="tc-detail-reference-step-duration">
          {formatResultDuration(step.duration)}
        </span>
      </div>

      {expanded ? (
        <div className="tc-detail-reference-step-children" role="group">
          {failure}
          {childSteps.map((child, childIndex) => (
            <StepTreeItem
              depth={depth + 1}
              fallbackPath={fallbackPath}
              fallbackTrace={fallbackTrace}
              index={childIndex}
              key={`${child.name}-${childIndex}`}
              path={`${path}.${childIndex + 1}`}
              step={child}
            />
          ))}
          {attachments.map((attachment) => (
            <StepAttachmentRow
              attachment={attachment}
              key={`${step.name}-${attachment.source}-${attachment.name}`}
            />
          ))}
        </div>
      ) : null}
      {!hasChildren ? failure : null}
    </div>
  );
}

export function findFirstFailedStep(
  steps: ScenarioStep[],
  parentPath = ""
): { path: string; step: ScenarioStep } | undefined {
  for (const [index, step] of steps.entries()) {
    const path = parentPath ? `${parentPath}.${index + 1}` : `${index + 1}`;
    const childFailure = findFirstFailedStep(step.steps ?? [], path);
    if (childFailure) return childFailure;
    if (step.status === "failed" || step.status === "broken") return { path, step };
  }
  return undefined;
}

export function firstTraceLine(value: string | undefined): string | undefined {
  return value
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
}

function StepFailure({
  path,
  status,
  trace
}: {
  path: string;
  status: ScenarioStep["status"];
  trace: ResultTrace;
}) {
  const message = trace.message.trim();
  const stack = trace.stack.map((line) => line.trim()).filter(Boolean);
  const exception = stack.find((line) => /(?:Error|Exception|Failure)(?::|$)/i.test(line));

  return (
    <div
      aria-label={commonText.stepDiagnostics(path)}
      className={`tc-detail-reference-step-failure ${status}`}
      role="group"
    >
      <strong>{status === "broken" ? commonText.stepFailure : commonText.stepError}</strong>
      {exception && exception !== message ? <code>{exception}</code> : null}
      {message ? <p>{message}</p> : null}
      {stack.length > 0 ? (
        <details>
          <summary>{commonText.stackTrace}</summary>
          <pre>{stack.join("\n")}</pre>
        </details>
      ) : null}
    </div>
  );
}
