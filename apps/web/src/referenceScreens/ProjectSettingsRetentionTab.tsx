import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import { formatDayCount } from "../localizedCounts.js";
import { Database } from "lucide-react";
import { useEffect, useState } from "react";

import type { ProjectArtifactRetention, ProjectSettings } from "../projectSettings.js";
import { Badge, PanelTitle } from "./ProjectSettingsReferenceCommon.js";

export function RetentionTab({
  canEdit,
  saving = false,
  onSave,
  settings
}: {
  canEdit: boolean;
  saving?: boolean;
  settings: ProjectSettings;
  onSave: (retention: ProjectArtifactRetention) => void;
}) {
  const [retention, setRetention] = useState(settings.artifactRetention);
  useEffect(() => {
    setRetention(settings.artifactRetention);
  }, [settings.artifactRetention]);
  const hasChanges = JSON.stringify(retention) !== JSON.stringify(settings.artifactRetention);

  return (
    <section className="project-settings__panel" aria-busy={saving} inert={saving}>
      <div className="project-settings__panel-row">
        <PanelTitle icon={<Database size={18} />} title={settingsText.artifactRetention} />
        {canEdit ? (
          <button
            className="project-settings__button project-settings__button--primary"
            disabled={!hasChanges}
            type="button"
            onClick={() => onSave(retention)}
          >
            <span>{commonText.save}</span>
          </button>
        ) : null}
      </div>
      <div className="project-settings__section-title">{settingsText.generalCleanupRules}</div>
      <p className="project-settings__retention-note">
        {settingsText.retentionGracePeriodsBelowApply}
      </p>
      <div className="project-settings__settings-list" role="list">
        <div className="project-settings__settings-list-row" role="listitem">
          <label htmlFor="artifact-retention-days">{settingsText.attachmentRetentionDays}</label>
          {canEdit ? (
            <input
              id="artifact-retention-days"
              min={1}
              max={3650}
              type="number"
              value={retention.attachmentRetentionDays}
              onChange={(event) =>
                setRetention((current) => ({
                  ...current,
                  attachmentRetentionDays: Number(event.target.value)
                }))
              }
            />
          ) : (
            <strong>{retention.attachmentRetentionDays}</strong>
          )}
        </div>
        <div className="project-settings__settings-list-row" role="listitem">
          <label htmlFor="artifact-cleanup-grace-days">{settingsText.cleanupGracePeriodDays}</label>
          {canEdit ? (
            <input
              id="artifact-cleanup-grace-days"
              min={0}
              max={365}
              type="number"
              value={retention.cleanupGraceDays}
              onChange={(event) =>
                setRetention((current) => ({
                  ...current,
                  cleanupGraceDays: Number(event.target.value)
                }))
              }
            />
          ) : (
            <strong>{retention.cleanupGraceDays}</strong>
          )}
        </div>
      </div>
      <div className="project-settings__section-title">{settingsText.additionalOptions}</div>
      <p className="project-settings__retention-note project-settings__retention-note--inactive">
        {settingsText.serverDoesntYetApplySaved}
      </p>
      <div className="project-settings__settings-list" role="list">
        <div className="project-settings__settings-list-row" role="listitem">
          <span className="project-settings__inactive-setting">
            {settingsText.compressStoredTextArtifacts}
          </span>
          <Badge tone="gray">
            {settingsText.saved}{" "}
            {retention.compressRetainedTextArtifacts
              ? commonText.yesLowercase
              : commonText.noLowercase}
          </Badge>
        </div>
        <div className="project-settings__settings-list-row" role="listitem">
          <span className="project-settings__inactive-setting">
            {settingsText.deleteBinaryArtifactsWhenRetention}
          </span>
          <Badge tone="gray">
            {settingsText.saved}{" "}
            {retention.deleteBinaryArtifactsAfterRetention
              ? commonText.yesLowercase
              : commonText.noLowercase}
          </Badge>
        </div>
      </div>
      <div className="project-settings__section-title">{settingsText.retentionByArtifactType}</div>
      <p className="project-settings__retention-note project-settings__retention-note--inactive">
        {settingsText.sizeLimitsRetentionPeriodsBy}
      </p>
      <div
        className="project-settings__table project-settings__table--retention"
        role="table"
        aria-label={settingsText.retentionPeriodsByArtifactType}
      >
        <div className="project-settings__table-head" role="row">
          <span role="columnheader">{commonText.type}</span>
          <span role="columnheader">{settingsText.passedDaysShort}</span>
          <span role="columnheader">{settingsText.failedDaysShort}</span>
          <span role="columnheader">{settingsText.quarantineDays}</span>
          <span role="columnheader">{settingsText.limitMb}</span>
        </div>
        {retention.retentionPolicies.length === 0 ? (
          <div className="project-settings__empty-row" role="row">
            <span role="cell">{settingsText.noRetentionRulesSetIndividual}</span>
          </div>
        ) : null}
        {retention.retentionPolicies.map((policy) => (
          <div className="project-settings__table-row" key={policy.id} role="row">
            <strong role="cell">{retentionArtifactName(policy.id, policy.artifact)}</strong>
            <span data-label={settingsText.passedDays} role="cell">
              {formatDayCount(policy.passedDays)}
            </span>
            <span data-label={settingsText.failedDays} role="cell">
              {formatDayCount(policy.failedDays)}
            </span>
            <span data-label={settingsText.quarantinedDays} role="cell">
              {formatDayCount(policy.quarantinedDays)}
            </span>
            <span data-label={settingsText.limitMb} role="cell">
              {policy.maxSizeMb} {settingsText.mb}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

const defaultArtifactNames = new Map([
  ["screenshots", settingsText.screenshots],
  ["video-trace", settingsText.videosAndTraces],
  ["logs-json", settingsText.logsAndJson]
]);

function retentionArtifactName(id: string, value: string) {
  const name = defaultArtifactNames.get(id);
  return name?.ru === value ? name.label : value;
}
