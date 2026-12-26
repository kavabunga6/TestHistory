import { commonText } from "../i18n/commonText.js";
import { launchCommonText } from "../i18n/launchCommonText.js";
import { launchText } from "../i18n/launchText.js";
import {
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  GitCompareArrows,
  LayoutDashboard,
  ListChecks,
  RefreshCw,
  Trash2,
  TriangleAlert
} from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { LaunchListItem } from "../m1Workspace.js";

import { formatHistoryDate } from "../resultFormatters.js";
import { launchStateLabels, launchTabs, type LaunchTab } from "./LaunchesReferenceModel.js";

import { ResultIdCopy } from "./ResultIdCopy.js";

const tabIcons = {
  overview: LayoutDashboard,
  results: ListChecks,
  errors: TriangleAlert,
  charts: ChartColumn,
  comparison: GitCompareArrows
};

type NavigationProps = { activeTab: LaunchTab; openLaunchSection: (tab: LaunchTab) => void };
export function LaunchHeader({
  activeTab,
  openLaunchSection,
  selectedLaunch,
  openLaunchList,
  onRefresh,
  onDeleteLaunch
}: NavigationProps & {
  selectedLaunch: LaunchListItem;
  openLaunchList: () => void;
  onRefresh: (() => void) | undefined;
  onDeleteLaunch: ((id: string) => void) | undefined;
}) {
  return (
    <header className="launches-reference-crumbs">
      <nav className="launches-reference-crumbs-nav" aria-label={launchText.launchBreadcrumbs}>
        <a href="#launch" onClick={openLaunchList}>
          <span>{commonText.launches}</span>
        </a>
        <ChevronRight aria-hidden="true" size={16} />
        {activeTab === "overview" ? (
          <span
            className="launches-reference-crumbs-current launches-reference-crumbs-launch"
            aria-current="page"
          >
            {commonText.overview}
          </span>
        ) : (
          <>
            <button
              className="launches-reference-crumbs-launch-link"
              type="button"
              title={launchText.launchOverview(selectedLaunch.name)}
              onClick={() => openLaunchSection("overview")}
            >
              {selectedLaunch.name}
            </button>
            <ChevronRight aria-hidden="true" size={16} />
            <span className="launches-reference-crumbs-current" aria-current="page">
              {launchTabs.find((tab) => tab.id === activeTab)?.label}
            </span>
          </>
        )}
      </nav>

      <div className="launches-reference-heading-row">
        <div className="launches-reference-heading">
          <div className="launches-reference-heading-title">
            <h1 title={selectedLaunch.name}>{selectedLaunch.name}</h1>
            <span className={`launches-reference-state state-${selectedLaunch.state}`}>
              {launchStateLabels[selectedLaunch.state] ?? selectedLaunch.state}
            </span>
          </div>
          <div className="launches-reference-heading-meta">
            <ResultIdCopy compact label="ID" resultId={selectedLaunch.id} />
            {selectedLaunch.createdAt ? (
              <>
                <span className="launches-reference-heading-separator" aria-hidden="true">
                  ·
                </span>
                <time dateTime={selectedLaunch.createdAt}>
                  {launchText.created} {formatHistoryDate(selectedLaunch.createdAt)}
                </time>
              </>
            ) : null}
          </div>
        </div>

        <div className="launches-reference-status-tools">
          {onRefresh !== undefined ? (
            <button
              className="launches-reference-secondary-action"
              type="button"
              title={launchText.refreshLaunchDataAfterExternal}
              onClick={onRefresh}
            >
              <RefreshCw aria-hidden="true" focusable="false" size={15} strokeWidth={2.2} />
              <span>{commonText.refresh}</span>
            </button>
          ) : null}
          {onDeleteLaunch !== undefined ? (
            <button
              className="launches-reference-danger-action"
              type="button"
              title={launchText.deleteLaunchAllResultsAttachments}
              onClick={() => onDeleteLaunch(selectedLaunch.id)}
            >
              <Trash2 aria-hidden="true" focusable="false" size={15} strokeWidth={2.2} />
              <span>{commonText.delete}</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
export function LaunchSections({ activeTab, openLaunchSection }: NavigationProps) {
  const launchTabsRef = useRef<HTMLElement | null>(null);
  const [launchTabEdges, setLaunchTabEdges] = useState({
    left: false,
    right: false
  });
  const updateLaunchTabEdges = useCallback(() => {
    const tabs = launchTabsRef.current;
    const buttons = tabs?.querySelectorAll<HTMLButtonElement>("button");
    if (!tabs || !buttons || buttons.length === 0) return;
    const viewport = tabs.getBoundingClientRect();
    const left = buttons[0]!.getBoundingClientRect().left < viewport.left - 2;
    const right = buttons[buttons.length - 1]!.getBoundingClientRect().right > viewport.right + 2;
    setLaunchTabEdges((current) =>
      current.left === left && current.right === right ? current : { left, right }
    );
  }, []);

  useLayoutEffect(() => {
    const tabs = launchTabsRef.current;
    const active = tabs?.querySelector<HTMLElement>('button[aria-current="page"]');
    if (!tabs || !active) return;

    const alignActiveTab = () => {
      const tabsRect = tabs.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const activeLeft = tabs.scrollLeft + activeRect.left - tabsRect.left;
      tabs.scrollLeft = activeLeft - (tabs.clientWidth - activeRect.width) / 2;
      updateLaunchTabEdges();
    };
    alignActiveTab();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", alignActiveTab);
      return () => window.removeEventListener("resize", alignActiveTab);
    }
    const observer = new ResizeObserver(alignActiveTab);
    observer.observe(tabs);
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeTab, updateLaunchTabEdges]);

  const primaryTabs = launchTabs;
  const scrollTabs = (direction: -1 | 1) => {
    const tabs = launchTabsRef.current;
    if (tabs) tabs.scrollBy({ left: direction * tabs.clientWidth * 0.6 });
  };
  return (
    <div className="launches-reference-section-bar">
      {launchTabEdges.left ? (
        <button
          type="button"
          className="launches-reference-tab-edge is-left"
          aria-label={launchCommonText.scrollTabsLeft}
          onClick={() => scrollTabs(-1)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      ) : null}
      <nav
        className="launches-reference-tabs launches-reference-tabs--top"
        aria-label={launchText.launchSections}
        ref={launchTabsRef}
        onScroll={updateLaunchTabEdges}
      >
        {primaryTabs.map((tab) => {
          const active = activeTab === tab.id;
          const Icon = tabIcons[tab.id];

          return (
            <button
              aria-current={active ? "page" : undefined}
              data-tab-id={tab.id}
              key={tab.id}
              type="button"
              onClick={() => openLaunchSection(tab.id)}
            >
              <Icon aria-hidden="true" size={16} />
              {tab.label}
            </button>
          );
        })}
      </nav>
      {launchTabEdges.right ? (
        <button
          type="button"
          className="launches-reference-tab-edge is-right"
          aria-label={launchCommonText.scrollTabsRight}
          onClick={() => scrollTabs(1)}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
