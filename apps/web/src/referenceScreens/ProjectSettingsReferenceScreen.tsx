import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import { ArrowUpRight, Settings2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { type ProjectSettingsAccess, type ProjectSettings } from "../projectSettings.js";
import { useProjectSettings } from "./useProjectSettings.js";
import { ManagementHeader } from "./ManagementHeader.js";
import "./ProjectSettingsReferenceScreen.css";

import { AccessTab } from "./ProjectSettingsAccessTab.js";
import { FieldsTab } from "./ProjectSettingsFieldsTab.js";
import { IntegrationsTab } from "./ProjectSettingsIntegrationsTab.js";
import { TestRailAnalyzer } from "./TestRailAnalyzer.js";
import { RetentionTab } from "./ProjectSettingsRetentionTab.js";
import {
  PersonalTokensPanel,
  projectTokenValidity,
  ProjectTokensPanel
} from "./ProjectSettingsTokensTab.js";
import { VisibilityTab } from "./ProjectSettingsVisibilityTab.js";
import {
  SettingsAccessState,
  SettingsErrorState,
  SummaryMetric
} from "./ProjectSettingsReferenceCommon.js";
import { parseSettingsTab, tabs, type SettingsTab } from "./ProjectSettingsReferenceModel.js";

type ProjectSettingsReferenceScreenProps = {
  onOpenTab?: ((tab: string) => void) | undefined;
  projectId?: string | undefined;
  routeTab?: string | undefined;
  settings?: ProjectSettings;
};

export function ProjectSettingsReferenceScreen(props: ProjectSettingsReferenceScreenProps) {
  return <ProjectSettingsProjectScreen key={props.projectId ?? "default"} {...props} />;
}

function ProjectSettingsProjectScreen({
  onOpenTab,
  projectId,
  routeTab,
  settings
}: ProjectSettingsReferenceScreenProps) {
  const state = useProjectSettings(projectId, settings);
  const { apiStatus, apiMessage } = state;
  if (!state.settings || !state.access) {
    return (
      <main className="project-settings management-page" aria-label={settingsText.projectSettings}>
        <section
          className="project-settings__workspace management-layout"
          aria-labelledby="project-settings-title"
        >
          <ManagementHeader
            titleId="project-settings-title"
            title={settingsText.projectSettings}
            icon={Settings2}
            description={
              apiStatus === "error" ? settingsText.settingsUnavailable : settingsText.loadingProject
            }
          />
          {apiStatus === "error" ? (
            <SettingsErrorState message={apiMessage} onRetry={state.reload} />
          ) : (
            <p role="status">{settingsText.loadingSettingsSelectedProject}</p>
          )}
          {state.denied && <PersonalTokensPanel />}
        </section>
      </main>
    );
  }

  return (
    <ProjectSettingsContent
      state={state}
      settings={state.settings}
      settingsAccess={state.access}
      onOpenTab={onOpenTab}
      routeTab={routeTab}
    />
  );
}

function ProjectSettingsContent({
  onOpenTab,
  routeTab,
  settings: effectiveSettings,
  settingsAccess,
  state
}: Pick<ProjectSettingsReferenceScreenProps, "onOpenTab" | "routeTab"> & {
  state: ReturnType<typeof useProjectSettings>;
  settings: ProjectSettings;
  settingsAccess: ProjectSettingsAccess;
}) {
  const { apiStatus, apiMessage } = state;
  const [activeTab, setActiveTab] = useState<SettingsTab>(parseSettingsTab(routeTab));
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const activeMembers = useMemo(
    () => effectiveSettings.members.filter((member) => member.status === "active"),
    [effectiveSettings.members]
  );
  const activeTokenCount = effectiveSettings.apiTokens.filter(
    (token) => projectTokenValidity(token).status === "active"
  ).length;
  const enabledProviderCount = effectiveSettings.integrationProviders.filter(
    (provider) => provider.enabled
  ).length;
  const visibleTabs = useMemo(
    () => tabs.filter((tab) => isSettingsTabVisible(tab.id, settingsAccess)),
    [settingsAccess]
  );
  const visibleActiveTab = visibleTabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : (visibleTabs[0]?.id ?? "tokens");
  useEffect(() => {
    const tab = activeTabRef.current;
    const tabs = tab?.parentElement;
    if (!tab || !tabs) {
      return;
    }
    const revealActiveTab = () => {
      if (tabs.scrollWidth <= tabs.clientWidth) {
        return;
      }
      const tabBounds = tab.getBoundingClientRect();
      const tabsBounds = tabs.getBoundingClientRect();
      const inset = 12;
      if (tabBounds.left < tabsBounds.left + inset) {
        tabs.scrollLeft += tabBounds.left - tabsBounds.left - inset;
      } else if (tabBounds.right > tabsBounds.right - inset) {
        tabs.scrollLeft += tabBounds.right - tabsBounds.right + inset;
      }
    };
    revealActiveTab();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(revealActiveTab);
    observer.observe(tabs);
    for (const button of Array.from(tabs.querySelectorAll("button"))) {
      observer.observe(button);
    }
    return () => observer.disconnect();
  }, [apiStatus, visibleActiveTab]);
  useEffect(() => {
    const routedTab = parseSettingsTab(routeTab);
    setActiveTab(routedTab);
  }, [routeTab]);
  useEffect(() => {
    if (!visibleTabs.some((tab) => tab.id === activeTab)) {
      const fallback = visibleTabs[0]?.id ?? "tokens";
      setActiveTab(fallback);
      onOpenTab?.(fallback);
    }
  }, [activeTab, onOpenTab, visibleTabs]);

  const section = {
    settings: effectiveSettings,
    canEdit: settingsAccess.canWriteSettings && apiStatus !== "error",
    saving: state.saving,
    onSave: state.save
  };

  return (
    <main className="project-settings management-page" aria-label={settingsText.projectSettings}>
      <section
        className="project-settings__workspace management-layout"
        aria-labelledby="project-settings-title"
      >
        <ManagementHeader
          titleId="project-settings-title"
          title={settingsText.projectSettings}
          icon={Settings2}
          badge={
            <a
              href="#projects"
              className="management-badge project-settings__project"
              title={effectiveSettings.project.name}
            >
              <span>{effectiveSettings.project.name}</span>
              <ArrowUpRight aria-hidden="true" size={14} />
            </a>
          }
          description={settingsText.accessIntegrationsDataRetentionPolicies}
        >
          <div className="project-settings__summary" aria-label={settingsText.settingsOverview}>
            <SummaryMetric label={settingsText.members} value={String(activeMembers.length)} />
            <SummaryMetric label={settingsText.tokens} value={String(activeTokenCount)} />
            <SummaryMetric label={commonText.integrations} value={String(enabledProviderCount)} />
          </div>
        </ManagementHeader>
        <span
          className={`management-sr-only project-settings__api-status--${apiStatus}`}
          role="status"
        >
          {apiStatus === "loading" ? settingsText.loadingSettings : apiMessage}
        </span>

        <nav className="project-settings__tabs" aria-label={settingsText.settingsSections}>
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;

            return (
              <button
                aria-pressed={visibleActiveTab === tab.id}
                aria-current={visibleActiveTab === tab.id ? "page" : undefined}
                className={visibleActiveTab === tab.id ? "active" : ""}
                key={tab.id}
                ref={visibleActiveTab === tab.id ? activeTabRef : undefined}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  onOpenTab?.(tab.id);
                }}
              >
                <Icon aria-hidden="true" size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
        <label className="project-settings__mobile-tab-picker">
          <span>{settingsText.settingsSection}</span>
          <select
            value={visibleActiveTab}
            onChange={(event) => {
              const nextTab = event.target.value as SettingsTab;
              setActiveTab(nextTab);
              onOpenTab?.(nextTab);
            }}
          >
            {visibleTabs.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label}
              </option>
            ))}
          </select>
        </label>

        {apiStatus === "error" ? (
          <SettingsErrorState message={apiMessage} onRetry={state.reload} />
        ) : null}
        {settingsAccess.state !== "write" ? <SettingsAccessState access={settingsAccess} /> : null}

        {visibleActiveTab === "access" && (
          <AccessTab {...section} enterpriseReady={apiStatus === "ready"} />
        )}
        {visibleActiveTab === "tokens" && (
          <>
            <PersonalTokensPanel />
            {settingsAccess.canManageTokens && (
              <ProjectTokensPanel
                settings={effectiveSettings}
                enabled={apiStatus === "ready" && !state.saving}
                onChanged={state.tokenChanged}
                onUnconfirmed={state.fail}
                onBusyChange={state.setBusy}
              />
            )}
          </>
        )}
        {visibleActiveTab === "visibility" && <VisibilityTab {...section} />}
        {visibleActiveTab === "integrations" &&
          apiStatus === "ready" &&
          settingsAccess.canWriteSettings && (
            <TestRailAnalyzer projectId={effectiveSettings.project.id} />
          )}
        {visibleActiveTab === "integrations" && <IntegrationsTab {...section} />}
        {visibleActiveTab === "retention" && <RetentionTab {...section} />}
        {visibleActiveTab === "fields" && <FieldsTab {...section} />}
      </section>
    </main>
  );
}

function isSettingsTabVisible(tab: SettingsTab, access: ProjectSettingsAccess): boolean {
  if (tab === "tokens") {
    return true;
  }
  if (access.canWriteSettings) {
    return true;
  }
  if (access.canReadSettings) {
    return (
      tab === "access" || tab === "visibility" || tab === "integrations" || tab === "retention"
    );
  }
  return false;
}
