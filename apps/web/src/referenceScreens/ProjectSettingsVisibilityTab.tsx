import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import { Eye } from "lucide-react";
import { useEffect, useState } from "react";

import type { ProjectAccessChange, ProjectSettings } from "../projectSettings.js";
import { Badge, PanelTitle } from "./ProjectSettingsReferenceCommon.js";
import { visibilityLabels } from "./ProjectSettingsReferenceModel.js";

const visibilityPolicyCopy: Record<string, { description: string; label: string }> = {
  "redact-sensitive": {
    description: settingsText.passwordsTokensSignedUrlsStorage,
    label: settingsText.sensitiveDataMasking
  },
  "history-compare": {
    description: settingsText.projectMembersProjectsServiceTokens,
    label: settingsText.resultHistoryAndComparison
  },
  "raw-payloads": {
    description: settingsText.rawDataHiddenProjectInterface,
    label: settingsText.rawDataIsolation
  }
};

export function VisibilityTab({
  canEdit,
  saving = false,
  onSave,
  settings
}: {
  canEdit: boolean;
  saving?: boolean;
  settings: ProjectSettings;
  onSave: (change: ProjectAccessChange) => void;
}) {
  const [draft, setDraft] = useState({
    project: settings.project,
    visibilityPolicies: settings.visibilityPolicies
  });
  useEffect(() => {
    setDraft({ project: settings.project, visibilityPolicies: settings.visibilityPolicies });
  }, [settings.project, settings.visibilityPolicies]);
  const hasChanges =
    draft.project.visibility !== settings.project.visibility ||
    JSON.stringify(draft.visibilityPolicies) !== JSON.stringify(settings.visibilityPolicies);

  return (
    <section className="project-settings__panel" aria-busy={saving} inert={saving}>
      <div className="project-settings__panel-row">
        <PanelTitle icon={<Eye size={18} />} title={settingsText.dataVisibility} />
        {canEdit ? (
          <button
            className="project-settings__button project-settings__button--primary"
            disabled={!hasChanges}
            type="button"
            onClick={() =>
              onSave({
                section: "visibility",
                visibility: draft.project.visibility,
                visibilityPolicies: draft.visibilityPolicies
              })
            }
          >
            <span>{commonText.save}</span>
          </button>
        ) : null}
      </div>
      <div className="project-settings__form-row">
        <label>
          <span>{settingsText.projectVisibility}</span>
          {canEdit ? (
            <select
              value={draft.project.visibility}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  project: {
                    ...current.project,
                    visibility: event.target.value as ProjectSettings["project"]["visibility"]
                  }
                }))
              }
            >
              {Object.entries(visibilityLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ) : (
            <strong>{visibilityLabels[draft.project.visibility]}</strong>
          )}
        </label>
      </div>
      <div className="project-settings__policy-list">
        {draft.visibilityPolicies.length === 0 && (
          <p className="project-settings__policy-empty">
            {settingsText.projectNoAdditionalVisibilityRules}
          </p>
        )}
        {draft.visibilityPolicies.map((policy) => (
          <article className="project-settings__policy" key={policy.id}>
            <div>
              <strong>{visibilityPolicyCopy[policy.id]?.label ?? policy.label}</strong>
              <span>{visibilityPolicyCopy[policy.id]?.description ?? policy.description}</span>
            </div>
            {canEdit ? (
              <select
                aria-label={visibilityPolicyCopy[policy.id]?.label ?? policy.label}
                value={policy.mode}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    visibilityPolicies: current.visibilityPolicies.map((item) =>
                      item.id === policy.id
                        ? {
                            ...item,
                            mode: event.target.value as typeof policy.mode
                          }
                        : item
                    )
                  }))
                }
              >
                <option value="enabled">{settingsText.enabled}</option>
                <option value="limited">{settingsText.restricted}</option>
                <option value="blocked">{settingsText.blocked}</option>
              </select>
            ) : (
              <Badge
                tone={
                  policy.mode === "enabled" ? "green" : policy.mode === "limited" ? "amber" : "red"
                }
              >
                {policy.mode === "enabled"
                  ? settingsText.enabled
                  : policy.mode === "limited"
                    ? settingsText.restricted
                    : settingsText.blocked}
              </Badge>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
