import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import { CopyButton } from "../CopyButton.js";
import { useMemo } from "react";
import { formatSteps } from "./caseStepClipboard.js";
import {
  ArrowUpRight,
  ClipboardCheck,
  Clock3,
  Flag,
  Layers,
  Link2,
  ListOrdered,
  SlidersHorizontal,
  Square,
  UserRound
} from "lucide-react";
import { formatResultDuration } from "./LaunchesResultDuration.js";
import { CaseFileList } from "./CaseFiles.js";
import { CaseAutomationLinks } from "./CaseAutomationLinks.js";
import type { TestResult } from "../m1Workspace.js";

export function CaseFacts({ result }: { result: TestResult }) {
  const facts = [
    {
      label: commonText.duration,
      icon: Clock3,
      value:
        result.duration && result.duration !== "n/a"
          ? formatResultDuration(result.duration)
          : undefined
    },
    {
      label: commonText.layer,
      icon: Layers,
      value: result.caseType !== "manual" ? result.layer : undefined
    },
    {
      label: commonText.owner,
      icon: UserRound,
      value: result.owner !== "Unassigned" ? result.owner : undefined
    }
  ].filter((fact) => fact.value);
  if (!facts.length) return null;
  return (
    <dl className="tc-detail-reference-highlights" aria-label={caseText.testCaseDetails}>
      {facts.map(({ icon: Icon, label, value }) => (
        <div key={label} title={label}>
          <dt>
            <Icon aria-hidden="true" size={16} />
            <span className="tc-detail-reference-sr-only">{label}</span>
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CaseSpecification({
  result,
  projectId
}: {
  result: TestResult;
  projectId: string;
}) {
  const template = result.caseProperties?.template;
  const source = result.testRailAuthoring;
  const groups = new Map(source?.sharedSteps.map((step) => [step.stepIndex, step]));
  const steps = useMemo(
    () =>
      result.manualSteps?.length
        ? result.manualSteps
        : result.scenario
          ? [{ action: result.scenario, expected: "" }]
          : [],
    [result.manualSteps, result.scenario]
  );
  const clipboardSteps = useMemo(() => formatSteps(steps), [steps]);
  return (
    <>
      {result.precondition && (
        <section>
          <h3>
            <ClipboardCheck aria-hidden="true" size={17} />
            {commonText.preconditions}
          </h3>
          <p>{result.precondition}</p>
        </section>
      )}
      {(steps.length > 0 || result.caseType === "manual" || source?.template) && (
        <section>
          <div className="tc-detail-reference-scenario-heading">
            <h3>
              <ListOrdered aria-hidden="true" size={17} />
              {template === "text"
                ? caseCommonText.scenario
                : template === "checklist"
                  ? caseCommonText.checklist
                  : caseText.testCaseSteps}
            </h3>
            {steps.length > 0 && (
              <CopyButton
                value={clipboardSteps}
                label={caseText.copySteps}
                caption={caseText.copySteps}
                success={caseText.stepsCopied}
                manualHint={caseText.pressCtrlCOrC}
              />
            )}
          </div>
          {source?.template && (
            <p className="muted">
              {caseText.testrailTemplate}
              {source.template.templateId} · {source.template.name}
            </p>
          )}
          {steps.length > 0 ? (
            <ol className="case-specification" data-template={template}>
              {steps.map(({ action, expected }, index) => {
                const group = groups.get(index);
                return (
                  <li key={index}>
                    <span aria-hidden="true">
                      {template === "checklist" ? <Square size={15} /> : index + 1}
                    </span>
                    <div>
                      {group && (
                        <p className="muted">
                          {caseText.testrailSharedStep}
                          {group.sharedStepId} · {group.name}
                          {group.count > 1 &&
                            " " + caseText.steps + " " + (index + 1) + "–" + (index + group.count)}
                        </p>
                      )}
                      <p>{action}</p>
                      {expected && (
                        <p className="case-expectation">
                          <strong>{commonText.expectedResult}</strong> {expected}
                        </p>
                      )}
                      <CaseFileList
                        projectId={projectId}
                        testCaseId={result.id}
                        stepIndex={index}
                        caseFiles={result.caseFiles?.filter((file) => file.stepIndex === index)}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="muted">{caseText.noStepsAddedYet}</p>
          )}
        </section>
      )}
      {result.expectedResult && (
        <section>
          <h3>
            <Flag aria-hidden="true" size={17} />
            {caseCommonText.expectedResult}
          </h3>
          <p>{result.expectedResult}</p>
        </section>
      )}
    </>
  );
}

export function ParametersSection({ result }: { result: TestResult }) {
  const parameters = result.parameters ?? [];

  if (parameters.length === 0) {
    return null;
  }

  return (
    <section>
      <h3>
        <SlidersHorizontal aria-hidden="true" size={17} />
        {commonText.parameters}
      </h3>
      <dl className="tc-detail-reference-parameter-list">
        {parameters.map((parameter) => (
          <div key={`${parameter.name}-${parameter.value}`}>
            <dt>
              {parameter.name}
              {parameter.excluded ? <em>{caseText.excluded}</em> : null}
            </dt>
            <dd className={parameter.masked ? "masked" : undefined}>
              {parameter.masked ? caseText.valueHidden : parameter.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export type OpenCase = (id: string, view?: "archived") => void;

export function CaseLinks({
  result,
  onOpenCase,
  onEdit
}: {
  result: TestResult;
  onOpenCase: OpenCase | undefined;
  onEdit: (() => void) | undefined;
}) {
  const manual = result.caseType === "manual";
  if (manual && result.automations?.length) {
    return <CaseAutomationLinks items={result.automations} onOpenCase={onOpenCase} />;
  }
  const linked = manual
    ? result.automation
      ? [result.automation]
      : []
    : (result.linkedCases ?? []);
  const missingTarget = manual && result.automationId && !result.automation;
  if (!manual && !linked.length) return null;
  return (
    <section className="case-links">
      <h3>
        <Link2 aria-hidden="true" size={17} />
        {manual ? commonText.linkedAutomatedTest : caseText.relatedTestCases}
      </h3>
      {linked.length > 0 ? (
        <div>
          {linked.map((item) => {
            const archived = ["archived", "deprecated"].includes(item.workflowStatus);
            return (
              <button
                type="button"
                key={item.id}
                disabled={!onOpenCase}
                title={item.id}
                onClick={() => onOpenCase?.(item.id, archived ? "archived" : undefined)}
              >
                {manual && item.id !== item.name ? item.id + " · " : ""}
                {item.name}
                {archived ? " " + commonText.archivedSuffix : ""}
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : (
        <div>
          {onEdit && (
            <button type="button" onClick={onEdit}>
              <Link2 size={15} aria-hidden="true" />
              {missingTarget ? caseText.changeLink : caseText.linkAutomatedTest}
            </button>
          )}
          <p className="muted">
            {missingTarget
              ? caseText.automatedTestCurrentlyUnavailable(result.automationId)
              : onEdit
                ? caseText.launchResultsWillAppearHere
                : caseText.noAutomatedTestLinked}
          </p>
        </div>
      )}
    </section>
  );
}
