import { uiTerms } from "../i18n/interfaceTerms.js";
import {
  ChartColumn,
  ChevronRight,
  GitCompareArrows,
  ListChecks,
  RefreshCw,
  Trash2,
  TriangleAlert
} from "lucide-react";

import { commonText } from "../i18n/commonText.js";
import { launchText } from "../i18n/launchText.js";
import type { LaunchListItem } from "../m1Workspace.js";
import { formatHistoryDate } from "../resultFormatters.js";
import { resultTabIcons } from "../resultTabIcons.js";
import { ScreenTabs } from "../ScreenTabs.js";
import { launchStateLabels, launchTabs, type LaunchTab } from "./LaunchesReferenceModel.js";
import { ResultIdCopy } from "./ResultIdCopy.js";

const tabIcons = {
  overview: resultTabIcons.overview,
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
              <span>{selectedLaunch.name}</span>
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
            <ResultIdCopy compact label={uiTerms.id} resultId={selectedLaunch.id} />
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
  return (
    <ScreenTabs
      className="launches-reference-tabs launches-reference-tabs--top"
      wrapperClassName="launches-reference-section-bar"
      label={launchText.launchSections}
      activeId={activeTab}
      items={launchTabs.map((tab) => ({ ...tab, icon: tabIcons[tab.id] }))}
      onSelect={openLaunchSection}
    />
  );
}
