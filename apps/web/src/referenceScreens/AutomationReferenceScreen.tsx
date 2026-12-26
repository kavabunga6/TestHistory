import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { useState } from "react";
import { ScreenTabs } from "../ScreenTabs.js";
import { BellRing, ListFilter, RefreshCw, Workflow } from "lucide-react";
import { IntegrationsPanel } from "./AutomationIntegrationsPanel.js";
import { JobsPanel } from "./AutomationJobsPanel.js";
import { PlansPanel } from "./AutomationPlansPanel.js";
import { useAutomationWorkspace } from "./useAutomationWorkspace.js";

import "./AutomationReferenceScreen.css";

type AutomationTab = "plans" | "jobs" | "integrations";

export function AutomationReferenceScreen({ projectId }: { projectId?: string | undefined }) {
  const [tab, setTab] = useState<AutomationTab>("plans");
  const [creating, setCreating] = useState(false);
  const { data, loading, error, refresh } = useAutomationWorkspace(projectId);

  const selectTab = (nextTab: AutomationTab) => {
    setCreating(false);
    setTab(nextTab);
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

      <ScreenTabs<AutomationTab>
        className="automation-tabs"
        wrapperClassName="automation-tab-bar"
        mode="tablist"
        label={automationText.automationSections}
        activeId={tab}
        onSelect={selectTab}
        items={[
          {
            id: "plans",
            label: commonText.testPlans,
            icon: ListFilter,
            count: data?.plans.length ?? 0,
            tabId: "automation-tab-plans",
            panelId: "automation-panel-plans"
          },
          {
            id: "jobs",
            label: automationText.ciJobs,
            icon: Workflow,
            count: data?.jobs.length ?? 0,
            tabId: "automation-tab-jobs",
            panelId: "automation-panel-jobs"
          },
          {
            id: "integrations",
            label: commonText.integrations,
            icon: BellRing,
            count: (data?.notifications.length ?? 0) + (data?.issueTrackers.length ?? 0),
            tabId: "automation-tab-integrations",
            panelId: "automation-panel-integrations"
          }
        ]}
      />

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
