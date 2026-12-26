import { caseCommonText } from "../i18n/caseCommonText.js";
import { caseText } from "../i18n/caseText.js";
import { commonText } from "../i18n/commonText.js";
import type { ResultAttachment, ScenarioStep, TestResult } from "../m1Workspace.js";
import { filterResultsByQuery } from "../analyticsQuery.js";
import { isLikelyThqlQuery } from "../thqlQueryDetection.js";

export function collectAttachments(
  result: TestResult
): Array<{ attachment: ResultAttachment; ownerPath: string }> {
  const resultAttachments = (result.attachments ?? []).map((attachment) => ({
    attachment,
    ownerPath: commonText.result
  }));

  return [...resultAttachments, ...collectStepAttachments(result.steps)];
}

function collectStepAttachments(
  steps: ScenarioStep[],
  parentPath = ""
): Array<{ attachment: ResultAttachment; ownerPath: string }> {
  return steps.flatMap((step, index) => {
    const path = parentPath ? `${parentPath}.${index + 1}` : `${index + 1}`;
    const own = (step.attachments ?? []).map((attachment) => ({
      attachment,
      ownerPath: caseCommonText.step(path)
    }));

    return [...own, ...collectStepAttachments(step.steps ?? [], path)];
  });
}

export function filterResults(results: TestResult[], query: string): TestResult[] {
  const normalizedQuery = query.trim().toLowerCase();

  if (normalizedQuery.length > 0 && isLikelyThqlQuery(normalizedQuery)) {
    try {
      return filterResultsByQuery(results, query);
    } catch {
      return [];
    }
  }

  return results.filter((result) => {
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [result.name, result.id, result.allureId, result.owner, result.suite, ...result.tags]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);

    return matchesQuery;
  });
}

export function getTestCaseState(result: TestResult): { className: string; label: string } {
  if (result.workflow === "Deprecated") {
    return { className: "archived", label: caseText.archived };
  }
  if (result.deletedAt !== undefined) {
    return { className: "deleted", label: caseText.deleted };
  }
  if (result.workflow === "Draft") {
    return { className: "draft", label: commonText.draft };
  }
  if (result.workflow === "Review") {
    return { className: "review", label: caseText.inReview };
  }
  return { className: "active", label: commonText.active };
}
