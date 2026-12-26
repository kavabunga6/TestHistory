import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { useState, type KeyboardEvent } from "react";
import { BellRing, ListFilter, RefreshCw, Workflow } from "lucide-react";
import { IntegrationsPanel } from "./AutomationIntegrationsPanel.js";
import { JobsPanel } from "./AutomationJobsPanel.js";
import { PlansPanel } from "./AutomationPlansPanel.js";
import { useAutomationWorkspace } from "./useAutomationWorkspace.js";

import "./AutomationReferenceScreen.css";

type AutomationTab = "plans" | "jobs" | "integrations";
const automationTabs: AutomationTab[] = ["plans", "jobs", "integrations"];

export function AutomationReferenceScreen({ projectId }: { projectId?: string | undefined }) {
  const [tab, setTab] = useState<AutomationTab>("plans");
  const [creating, setCreating] = useState(false);
  const { data, loading, error, refresh } = useAutomationWorkspace(projectId);

  const selectTab = (nextTab: AutomationTab) => {
    setCreating(false);
    setTab(nextTab);
  };
  const onTabsKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const currentIndex = automationTabs.indexOf(tab);
    const nextTab =
      event.key === "ArrowRight"
        ? automationTabs[(currentIndex + 1) % automationTabs.length]
        : event.key === "ArrowLeft"
          ? automationTabs[(currentIndex - 1 + automationTabs.length) % automationTabs.length]
          : event.key === "Home"
            ? automationTabs[0]
            : event.key === "End"
              ? automationTabs[automationTabs.length - 1]
              : undefined;
    if (nextTab === undefined) {
      return;
    }
    event.preventDefault();
    selectTab(nextTab);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${nextTab}"]`)?.focus();
  };

  return (
    <section className="automation-screen" aria-busy={loading}>
      <header className="automation-header">
        <div>
          <span className="reference-eyebrow">{commonText.automation}</span>
          <h1>{automationText.plansAndCiJobs}</h1>
          <p>{automationText.selectAutomatedTestsViewHistory}</p>
        </div>
        <button
          className="reference-action"
          disabled={loading}
          type="button"
          onClick={() => void refresh()}
        >
          <RefreshCw size={16} aria-hidden="true" />{" "}
          {loading ? automationText.refreshing : commonText.refresh}
        </button>
      </header>

      <nav
        className="automation-tabs"
        aria-label={automationText.automationSections}
        role="tablist"
        onKeyDown={onTabsKeyDown}
      >
        <button
          aria-controls="automation-panel-plans"
          aria-selected={tab === "plans"}
          className={tab === "plans" ? "active" : ""}
          data-tab="plans"
          id="automation-tab-plans"
          role="tab"
          tabIndex={tab === "plans" ? 0 : -1}
          type="button"
          onClick={() => selectTab("plans")}
        >
          <ListFilter aria-hidden="true" size={16} /> {commonText.testPlans}{" "}
          <span className="typography-role-meta">{data?.plans.length ?? 0}</span>
        </button>
        <button
          aria-controls="automation-panel-jobs"
          aria-selected={tab === "jobs"}
          className={tab === "jobs" ? "active" : ""}
          data-tab="jobs"
          id="automation-tab-jobs"
          role="tab"
          tabIndex={tab === "jobs" ? 0 : -1}
          type="button"
          onClick={() => selectTab("jobs")}
        >
          <Workflow aria-hidden="true" size={16} /> {automationText.ciJobs}{" "}
          <span className="typography-role-meta">{data?.jobs.length ?? 0}</span>
        </button>
        <button
          aria-controls="automation-panel-integrations"
          aria-selected={tab === "integrations"}
          className={tab === "integrations" ? "active" : ""}
          data-tab="integrations"
          id="automation-tab-integrations"
          role="tab"
          tabIndex={tab === "integrations" ? 0 : -1}
          type="button"
          onClick={() => selectTab("integrations")}
        >
          <BellRing aria-hidden="true" size={16} /> {commonText.integrations}{" "}
          <span className="typography-role-meta">
            {(data?.notifications.length ?? 0) + (data?.issueTrackers.length ?? 0)}
          </span>
        </button>
      </nav>

      {error ? (
        <div className="automation-notice automation-notice--error" role="alert">
          {error}
        </div>
      ) : null}
      {loading && data === undefined ? (
        <div className="automation-notice">{automationText.loadingAutomation}</div>
      ) : null}

      {data !== undefined && tab === "plans" ? (
        <div aria-labelledby="automation-tab-plans" id="automation-panel-plans" role="tabpanel">
          <PlansPanel
            data={data}
            creating={creating}
            setCreating={setCreating}
            onChanged={refresh}
          />
        </div>
      ) : null}
      {data !== undefined && tab === "jobs" ? (
        <div aria-labelledby="automation-tab-jobs" id="automation-panel-jobs" role="tabpanel">
          <JobsPanel
            data={data}
            creating={creating}
            setCreating={setCreating}
            onChanged={refresh}
          />
        </div>
      ) : null}
      {data !== undefined && tab === "integrations" ? (
        <div
          aria-labelledby="automation-tab-integrations"
          id="automation-panel-integrations"
          role="tabpanel"
        >
          <IntegrationsPanel data={data} onChanged={refresh} />
        </div>
      ) : null}
    </section>
  );
}
