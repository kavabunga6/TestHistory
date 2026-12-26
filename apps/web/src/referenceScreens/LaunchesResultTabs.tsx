import { resultText } from "../i18n/resultText.js";
import type { TestResult } from "../m1Workspace.js";
import { resultTabIcons } from "../resultTabIcons.js";
import { ScreenTabs } from "../ScreenTabs.js";
import { resultReportTabs, type ResultReportTab } from "./LaunchesReferenceModel.js";

export function ResultTabs({
  activeTab,
  isQuarantined,
  onSelectTab,
  result
}: {
  activeTab: ResultReportTab;
  isQuarantined: boolean;
  onSelectTab: (tab: ResultReportTab) => void;
  result: TestResult;
}) {
  return (
    <ScreenTabs
      key={result.id}
      className="launches-reference-result-tabs"
      wrapperClassName="launches-reference-result-tabs-wrap"
      label={resultText.testResultTabs}
      activeId={activeTab === "quarantine" && !isQuarantined ? "overview" : activeTab}
      picker={{ label: resultText.allResultTabs, title: resultText.showAllResultTabs }}
      onSelect={onSelectTab}
      items={resultReportTabs.map((tab) => {
        const total = tab.count?.(result) ?? 0;
        const disabled = tab.id === "quarantine" && !isQuarantined;
        return {
          id: tab.id,
          icon: resultTabIcons[tab.id],
          label: tab.id === "history" ? resultText.history : tab.label,
          pickerLabel: tab.label,
          count: total > 0 ? total : undefined,
          disabled,
          ariaLabel: disabled ? resultText.namedResultOutsideQuarantine(tab.label) : undefined,
          title: disabled
            ? resultText.resultNotQuarantine
            : tab.id === "attachments" && total > 0
              ? resultText.attachmentsAcrossResultSteps(total)
              : tab.label
        };
      })}
    />
  );
}
