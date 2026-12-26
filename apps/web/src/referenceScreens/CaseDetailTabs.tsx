import {
  Bug,
  FileClock,
  History,
  LayoutGrid,
  Paperclip,
  Repeat2,
  ShieldAlert,
  type LucideIcon
} from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { caseText } from "../i18n/caseText.js";
import { locale } from "../i18n/language.js";
import type { TestResult } from "../m1Workspace.js";
import { uniqueStrings } from "../resultFormatters.js";
import { collapseHistoryToFinalRunResults, getCurrentRunRetryCount } from "../resultHistory.js";
import { isResultQuarantined } from "../resultQuarantine.js";
import type { TestCaseDetailTab as DetailTab } from "../workspaceRouting.js";
import { collectAttachments } from "./TestCaseDetailReferenceUtils.js";

const tabIcons = {
  overview: LayoutGrid,
  history: History,
  retries: Repeat2,
  changelog: FileClock,
  attachments: Paperclip,
  defects: Bug,
  quarantine: ShieldAlert
} satisfies Record<DetailTab, LucideIcon>;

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
  const navRef = useRef<HTMLElement>(null);
  const isQuarantined = isResultQuarantined(result);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('button[aria-current="page"]');
    if (!nav || !active) return;

    const alignTabs = () => {
      const bar = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      nav.scrollLeft += tab.left - bar.left - (bar.width - tab.width) / 2;
      nav.parentElement?.style.setProperty("--case-tabs-height", `${bar.height}px`);
    };
    alignTabs();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(alignTabs);
    observer.observe(nav);
    nav.querySelectorAll("button").forEach((tab) => observer.observe(tab));
    return () => observer.disconnect();
  }, [activeTab, result.id, tabs.length, isQuarantined]);

  return (
    <nav ref={navRef} className="tc-detail-reference-tabs" aria-label={caseText.testCaseTabs}>
      {tabs.map(({ id, label }) => {
        const Icon = tabIcons[id];
        const count = tabCounts[id]?.(result);
        const disabled = id === "quarantine" && !isQuarantined;
        const selected = id === activeTab && !disabled;

        return (
          <button
            key={id}
            type="button"
            className={selected ? "active" : ""}
            aria-current={selected ? "page" : undefined}
            disabled={disabled}
            title={
              disabled
                ? result.latestResultUnavailable
                  ? caseText.cannotCheckWhetherLatestResult
                  : caseText.latestResultNotQuarantine
                : undefined
            }
            onClick={() => onSelect(id)}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
            {count !== undefined && count > 0 ? (
              <span className="typography-role-meta">{count.toLocaleString(locale)}</span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
