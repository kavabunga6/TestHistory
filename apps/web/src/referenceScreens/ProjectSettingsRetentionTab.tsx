import { retentionLimits } from "@testhistory/contracts";
import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import { formatDayCount } from "../localizedCounts.js";
import {
  CalendarClock,
  Database,
  File,
  Files,
  FileText,
  Image,
  SlidersHorizontal,
  Video,
  type LucideIcon
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import type { ProjectArtifactRetention, ProjectSettings } from "../projectSettings.js";
import { Badge, PanelTitle, SwitchControl } from "./ProjectSettingsReferenceCommon.js";

const switches = [
  ["compressRetainedTextArtifacts", settingsText.compressStoredTextArtifacts],
  ["deleteBinaryArtifactsAfterRetention", settingsText.deleteBinaryArtifactsWhenRetention]
] as const;

function RetentionGroup({
  icon: Icon,
  title,
  note,
  children
}: {
  icon: LucideIcon;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section className="project-settings__retention-group">
      <h3>
        <Icon size={17} aria-hidden="true" />
        {title}
      </h3>
      <div className="project-settings__settings-list" role="list">
        {children}
      </div>
      <p className="project-settings__retention-note typography-role-meta">{note}</p>
    </section>
  );
}

function DaysInput({
  id,
  label,
  min = 0,
  max = retentionLimits.maxDays,
  value,
  onChange
}: {
  id?: string;
  label?: string;
  min?: number;
  max?: number;
  value: number;
  onChange: (days: number) => void;
}) {
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      min={min}
      max={max}
      required
      value={Number.isNaN(value) ? "" : value}
      onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
    />
  );
}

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
    <form
      className="project-settings__panel project-settings__retention"
      aria-busy={saving}
      inert={saving}
      onSubmit={(event) => {
        event.preventDefault();
        if (canEdit && !saving && hasChanges) onSave(retention);
      }}
    >
      <div className="project-settings__panel-row">
        <PanelTitle icon={<Database size={18} />} title={settingsText.artifactRetention} />
        {canEdit ? (
          <button
            className="project-settings__button project-settings__button--primary"
            disabled={!hasChanges}
            type="submit"
          >
            <span>{commonText.save}</span>
          </button>
        ) : null}
      </div>
      <div className="project-settings__retention-groups">
        <RetentionGroup
          icon={CalendarClock}
          title={settingsText.generalCleanupRules}
          note={settingsText.retentionGracePeriodsBelowApply}
        >
          <div className="project-settings__settings-list-row" role="listitem">
            <label htmlFor="artifact-retention-days">{settingsText.attachmentRetentionDays}</label>
            {canEdit ? (
              <DaysInput
                id="artifact-retention-days"
                min={1}
                value={retention.attachmentRetentionDays}
                onChange={(attachmentRetentionDays) =>
                  setRetention((current) => ({
                    ...current,
                    attachmentRetentionDays
                  }))
                }
              />
            ) : (
              <strong>{retention.attachmentRetentionDays}</strong>
            )}
          </div>
          <div className="project-settings__settings-list-row" role="listitem">
            <label htmlFor="artifact-cleanup-grace-days">
              {settingsText.cleanupGracePeriodDays}
            </label>
            {canEdit ? (
              <DaysInput
                id="artifact-cleanup-grace-days"
                max={retentionLimits.maxGraceDays}
                value={retention.cleanupGraceDays}
                onChange={(cleanupGraceDays) =>
                  setRetention((current) => ({
                    ...current,
                    cleanupGraceDays
                  }))
                }
              />
            ) : (
              <strong>{retention.cleanupGraceDays}</strong>
            )}
          </div>
        </RetentionGroup>
        <RetentionGroup
          icon={SlidersHorizontal}
          title={settingsText.additionalOptions}
          note={settingsText.retentionStorageHelp}
        >
          {switches.map(([field, label]) => (
            <div className="project-settings__settings-list-row" key={field} role="listitem">
              <span>{label}</span>
              {canEdit ? (
                <SwitchControl
                  accessibleName={label}
                  checked={retention[field]}
                  label={retention[field] ? commonText.yes : commonText.no}
                  onChange={() =>
                    setRetention((current) => ({ ...current, [field]: !current[field] }))
                  }
                />
              ) : (
                <Badge tone="gray">{retention[field] ? commonText.yes : commonText.no}</Badge>
              )}
            </div>
          ))}
        </RetentionGroup>
      </div>
      <div className="project-settings__retention-types">
        <h3>
          <Files size={17} aria-hidden="true" />
          {settingsText.retentionByArtifactType}
        </h3>
        <p className="project-settings__retention-note typography-role-meta">
          {settingsText.protectedRetentionHelp}
        </p>
      </div>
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
        {retention.retentionPolicies.map((policy, index) => {
          const type = artifactTypes.get(policy.id);
          const Icon = type?.icon ?? File;
          const name = type?.name.ru === policy.artifact ? type.name.label : policy.artifact;
          return (
            <div className="project-settings__table-row" key={policy.id + "-" + index} role="row">
              <strong role="cell">
                <Icon size={16} aria-hidden="true" />
                {name}
              </strong>
              <span data-label={settingsText.passedDays} role="cell">
                {canEdit && type ? (
                  <DaysInput
                    label={settingsText.passedDaysFor(name)}
                    value={policy.passedDays}
                    onChange={(passedDays) =>
                      setRetention((current) => ({
                        ...current,
                        retentionPolicies: current.retentionPolicies.map((row, i) =>
                          i === index ? { ...row, passedDays } : row
                        )
                      }))
                    }
                  />
                ) : (
                  formatDayCount(policy.passedDays)
                )}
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
          );
        })}
      </div>
    </form>
  );
}

const artifactTypes = new Map([
  ["screenshots", { name: settingsText.screenshots, icon: Image }],
  ["video-trace", { name: settingsText.videosAndTraces, icon: Video }],
  ["logs-json", { name: settingsText.logsAndJson, icon: FileText }]
]);
