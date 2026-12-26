import { caseText } from "../i18n/caseText.js";
import { ScreenTabs } from "../ScreenTabs.js";
import { resultTabIcons } from "../resultTabIcons.js";
import type { TestResult } from "../m1Workspace.js";
import { uniqueStrings } from "../resultFormatters.js";
import { collapseHistoryToFinalRunResults, getCurrentRunRetryCount } from "../resultHistory.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import type { TestCaseDetailTab as DetailTab } from "../workspaceRouting.js";
import { collectAttachments } from "./TestCaseDetailReferenceUtils.js";

const tabCounts: Partial<Record<DetailTab, (result: TestResult) => number>> = {
  history: (result) =>
    collapseHistoryToFinalRunResults(result.historyPoints ?? []).length || result.history.length,
  retries: getCurrentRunRetryCount,
  attachments: (result) => collectAttachments(result).length + (result.caseFiles?.length ?? 0),
  defects: (result) =>
    uniqueStrings([result.defect, ...result.issues]).length + (result.defectHistory?.length ?? 0),
  quarantine: (result) => (isResultQuarantined(result) ? 1 : 0)
};

export function CaseDetailTabs({
  activeTab,
  onSelect,
  result,
  tabs
}: {
  activeTab: DetailTab;
  onSelect: (tab: DetailTab) => void;
  result: TestResult;
  tabs: readonly { id: DetailTab; label: string }[];
}) {
  const isQuarantined = isResultQuarantined(result);
  return (
    <ScreenTabs
      sticky
      className="tc-detail-reference-tabs"
      wrapperClassName="case-detail-tabs"
      label={caseText.testCaseTabs}
      activeId={activeTab === "quarantine" && !isQuarantined ? "overview" : activeTab}
      onSelect={onSelect}
      items={tabs.map(({ id, label }) => {
        const count = tabCounts[id]?.(result);
        const disabled = id === "quarantine" && !isQuarantined;
        return {
          id,
          label,
          icon: resultTabIcons[id],
          disabled,
          count: count || undefined,
          title: disabled
            ? result.latestResultUnavailable
              ? caseText.cannotCheckWhetherLatestResult
              : caseText.latestResultNotQuarantine
            : undefined
        };
      })}
    />
  );
}
