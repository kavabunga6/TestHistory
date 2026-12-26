import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import { Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import type {
  CustomFieldMapping,
  ProjectAccessChange,
  ProjectSettings
} from "../projectSettings.js";
import { PanelTitle } from "./ProjectSettingsReferenceCommon.js";

export function FieldsTab({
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
  const [mappings, setMappings] = useState(settings.customFieldMappings);
  useEffect(() => {
    setMappings(settings.customFieldMappings);
  }, [settings.customFieldMappings]);
  const hasChanges = JSON.stringify(mappings) !== JSON.stringify(settings.customFieldMappings);

  const updateMapping = (id: string, patch: Partial<CustomFieldMapping>) => {
    setMappings((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };
  const addMapping = () => {
    setMappings((items) => [
      ...items,
      {
        fallback: "",
        field: "custom_field",
        id: `field-${Date.now()}`,
        required: false,
        source: "label:custom"
      }
    ]);
  };

  return (
    <section className="project-settings__panel" aria-busy={saving} inert={saving}>
      <div className="project-settings__panel-row">
        <PanelTitle
          icon={<SlidersHorizontal size={18} />}
          title={settingsText.customFieldMappings}
        />
        {canEdit ? (
          <div className="project-settings__actions">
            <button className="project-settings__button" type="button" onClick={addMapping}>
              <Plus aria-hidden="true" size={16} />
              <span>{commonText.add}</span>
            </button>
            <button
              className="project-settings__button project-settings__button--primary"
              disabled={!hasChanges}
              type="button"
              onClick={() =>
                onSave({ section: "customFieldMappings", customFieldMappings: mappings })
              }
            >
              <span>{commonText.save}</span>
            </button>
          </div>
        ) : null}
      </div>
      <div
        className="project-settings__table project-settings__table--fields"
        role="table"
        aria-label={settingsText.customFieldMappings}
      >
        <div className="project-settings__table-head" role="row">
          <span role="columnheader">{commonText.field}</span>
          <span role="columnheader">{commonText.source}</span>
          <span role="columnheader">{settingsText.defaultValue}</span>
          <span role="columnheader">{settingsText.required}</span>
          {canEdit ? <span role="columnheader">{commonText.actions}</span> : null}
        </div>
        {mappings.length === 0 ? (
          <div className="project-settings__empty-row" role="row">
            <span role="cell">
              {canEdit
                ? settingsText.noMappingsYetAddField
                : settingsText.noFieldMappingsConfiguredYet}
            </span>
          </div>
        ) : null}
        {mappings.map((mapping) => (
          <div className="project-settings__table-row" key={mapping.id} role="row">
            <span data-label={commonText.field} role="cell">
              {canEdit ? (
                <input
                  aria-label={commonText.fieldName}
                  value={mapping.field}
                  onChange={(event) => updateMapping(mapping.id, { field: event.target.value })}
                />
              ) : (
                <strong>{mapping.field}</strong>
              )}
            </span>
            <span data-label={commonText.source} role="cell">
              {canEdit ? (
                <input
                  aria-label={settingsText.fieldSource}
                  value={mapping.source}
                  onChange={(event) => updateMapping(mapping.id, { source: event.target.value })}
                />
              ) : (
                mapping.source
              )}
            </span>
            <span data-label={commonText.resetToDefaults} role="cell">
              {canEdit ? (
                <input
                  aria-label={settingsText.defaultFieldValue}
                  value={mapping.fallback}
                  onChange={(event) => updateMapping(mapping.id, { fallback: event.target.value })}
                />
              ) : (
                mapping.fallback
              )}
            </span>
            <span data-label={settingsText.required} role="cell">
              {canEdit ? (
                <label className="project-settings__checkbox-line">
                  <input
                    aria-label={settingsText.requiredField(mapping.field)}
                    checked={mapping.required}
                    type="checkbox"
                    onChange={(event) =>
                      updateMapping(mapping.id, { required: event.target.checked })
                    }
                  />
                  <span>{mapping.required ? commonText.yes : commonText.no}</span>
                </label>
              ) : mapping.required ? (
                commonText.yes
              ) : (
                commonText.no
              )}
            </span>
            {canEdit ? (
              <span className="project-settings__actions" role="cell">
                <button
                  aria-label={settingsText.deleteMappingFor(mapping.field)}
                  className="project-settings__icon-button danger"
                  title={settingsText.deleteMapping}
                  type="button"
                  onClick={() =>
                    setMappings((items) => items.filter((item) => item.id !== mapping.id))
                  }
                >
                  <Trash2 aria-hidden="true" size={15} />
                </button>
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
