import { commonText } from "../i18n/commonText.js";
import { integrationsText } from "../i18n/integrationsText.js";
import { Link2, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { ConfirmDeleteDialog, useModalDialog } from "../AppDialogs.js";
import type {
  IntegrationLinkProvider,
  LinkProviderSourceKind,
  ProjectAccessChange,
  ProjectSettings
} from "../projectSettings.js";
import { Badge, PanelTitle, SwitchControl } from "./ProjectSettingsReferenceCommon.js";
import {
  getProviderLinkTemplate,
  patchProviderLinkTemplate
} from "./ProjectSettingsReferenceModel.js";

export function IntegrationsTab({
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
  const providers = settings.integrationProviders;
  const [editingProvider, setEditingProvider] = useState<IntegrationLinkProvider | undefined>();
  const [deletingProvider, setDeletingProvider] = useState<IntegrationLinkProvider | undefined>();
  const exampleProvider = providers.find((provider) => provider.enabled) ?? providers[0];
  useEffect(() => {
    setEditingProvider(undefined);
    setDeletingProvider(undefined);
  }, [settings.integrationProviders]);

  const persistProviders = (nextProviders: IntegrationLinkProvider[]) => {
    onSave({ section: "integrationProviders", integrationProviders: nextProviders });
  };
  const addProvider = () => {
    const id = `provider-${Date.now()}`;
    setEditingProvider({
      baseUrl: "",
      enabled: true,
      encodeSuffix: true,
      id,
      name: "",
      preset: "custom",
      previewValue: "",
      source: { kind: "label", matchMode: "first", name: "" },
      suffixTemplate: ""
    });
  };
  const deleteProvider = (id: string) => {
    const nextProviders = providers.filter((provider) => provider.id !== id);
    persistProviders(nextProviders);
  };
  const saveProvider = (provider: IntegrationLinkProvider) => {
    const exists = providers.some((item) => item.id === provider.id);
    const nextProviders = exists
      ? providers.map((item) => (item.id === provider.id ? provider : item))
      : [...providers, provider];
    persistProviders(nextProviders);
    setEditingProvider(undefined);
  };
  const toggleProvider = (provider: IntegrationLinkProvider) => {
    const nextProviders = providers.map((item) =>
      item.id === provider.id ? { ...item, enabled: !item.enabled } : item
    );
    persistProviders(nextProviders);
  };

  return (
    <section className="project-settings__panel" aria-busy={saving} inert={saving}>
      <div className="project-settings__panel-row">
        <PanelTitle icon={<Link2 size={18} />} title={integrationsText.linkProviders} />
        {canEdit ? (
          <div className="project-settings__actions">
            <button className="project-settings__button" type="button" onClick={addProvider}>
              <Plus aria-hidden="true" size={16} />
              <span>{commonText.add}</span>
            </button>
          </div>
        ) : null}
      </div>
      {exampleProvider ? (
        <div className="project-settings__integration-example">
          <span>{integrationsText.inTheTestResult}</span>
          <code>
            {formatProviderSource(exampleProvider)} = {exampleProvider.previewValue}
          </code>
          <span>{integrationsText.link}</span>
          <code>
            {getProviderLinkTemplate(exampleProvider).replace(
              "{value}",
              exampleProvider.previewValue
            )}
          </code>
        </div>
      ) : null}
      <div
        className={`project-settings__integrations-table ${
          canEdit ? "" : "project-settings__integrations-table--readonly"
        }`}
        role="table"
        aria-label={integrationsText.linkProviders}
      >
        <div className="project-settings__integrations-table-head" role="row">
          <span role="columnheader">{commonText.title}</span>
          <span role="columnheader">{commonText.source}</span>
          <span role="columnheader">{integrationsText.linkTemplate}</span>
          <span role="columnheader">{commonText.status}</span>
          {canEdit ? <span role="columnheader">{commonText.actions}</span> : null}
        </div>
        {providers.length === 0 ? (
          <div className="project-settings__empty-row" role="row">
            <span role="cell">{integrationsText.noLinkProvidersConfiguredYet}</span>
          </div>
        ) : null}
        {providers.map((provider) => (
          <div className="project-settings__integrations-table-row" key={provider.id} role="row">
            <div className="project-settings__provider-row-main" role="cell">
              <strong>{provider.name}</strong>
            </div>
            <div
              data-label={commonText.source}
              className="project-settings__provider-row-value"
              role="cell"
            >
              <code>{formatProviderSource(provider)}</code>
            </div>
            <div
              data-label={integrationsText.linkTemplate}
              className="project-settings__provider-row-template"
              role="cell"
            >
              <code>{getProviderLinkTemplate(provider)}</code>
            </div>
            <div
              data-label={commonText.status}
              className="project-settings__provider-row-check"
              role="cell"
            >
              {canEdit ? (
                <SwitchControl
                  checked={provider.enabled}
                  accessibleName={integrationsText.integration(provider.name)}
                  label={provider.enabled ? integrationsText.active : integrationsText.disabled}
                  onChange={() => toggleProvider(provider)}
                />
              ) : (
                <Badge tone={provider.enabled ? "green" : "gray"}>
                  {provider.enabled ? integrationsText.active : integrationsText.disabled}
                </Badge>
              )}
            </div>
            {canEdit ? (
              <div className="project-settings__provider-row-actions" role="cell">
                <button
                  aria-label={integrationsText.editNamedIntegration(provider.name)}
                  className="project-settings__icon-button"
                  title={integrationsText.editIntegration}
                  type="button"
                  onClick={() => setEditingProvider({ ...provider })}
                >
                  <Pencil aria-hidden="true" size={15} />
                </button>
                <button
                  aria-label={integrationsText.deleteNamedIntegration(provider.name)}
                  className="project-settings__icon-button danger"
                  title={integrationsText.deleteIntegration}
                  type="button"
                  onClick={() => setDeletingProvider(provider)}
                >
                  <Trash2 aria-hidden="true" size={15} />
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {editingProvider !== undefined ? (
        <ProviderDialog
          provider={editingProvider}
          isNew={!providers.some((provider) => provider.id === editingProvider.id)}
          onChange={(patch) => setEditingProvider({ ...editingProvider, ...patch })}
          onClose={() => setEditingProvider(undefined)}
          onSave={() => saveProvider(editingProvider)}
        />
      ) : null}
      <ConfirmDeleteDialog
        request={
          deletingProvider === undefined
            ? undefined
            : {
                body: integrationsText.willRemoveProviderFromProject(deletingProvider.name),
                confirmLabel: commonText.delete,
                title: integrationsText.confirmDeleteIntegration,
                onConfirm: () => deleteProvider(deletingProvider.id)
              }
        }
        onCancel={() => setDeletingProvider(undefined)}
        onConfirm={() => {
          if (deletingProvider !== undefined) {
            deleteProvider(deletingProvider.id);
            setDeletingProvider(undefined);
          }
        }}
      />
    </section>
  );
}

function ProviderDialog({
  isNew,
  onChange,
  onClose,
  onSave,
  provider
}: {
  isNew: boolean;
  onChange: (patch: Partial<IntegrationLinkProvider>) => void;
  onClose: () => void;
  onSave: () => void;
  provider: IntegrationLinkProvider;
}) {
  const dialogRef = useModalDialog<HTMLElement>(onClose);
  const [submitted, setSubmitted] = useState(false);
  const validationError = getProviderValidationError(provider);
  const title = isNew ? integrationsText.addIntegration : integrationsText.editIntegrationTitle;
  const invalid = submitted ? validationError?.field : undefined;
  const fieldProps = (field: ProviderField) => ({
    name: field,
    "aria-invalid": invalid === field,
    "aria-describedby": invalid === field ? "provider-error" : undefined
  });
  const fieldError = (field: ProviderField) =>
    field === invalid && validationError ? (
      <span className="project-settings__dialog-validation" role="alert" id="provider-error">
        {validationError.message}
      </span>
    ) : null;

  return (
    <div className="project-settings__dialog-backdrop" role="presentation">
      <section
        ref={dialogRef}
        aria-labelledby="provider-dialog-title"
        aria-modal="true"
        className="project-settings__dialog"
        role="dialog"
        tabIndex={-1}
      >
        <header>
          <h2 id="provider-dialog-title">{title}</h2>
          <button
            aria-label={integrationsText.close(title.toLocaleLowerCase())}
            className="project-settings__icon-button"
            type="button"
            onClick={onClose}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <div className="project-settings__dialog-body">
          <label>
            <span>{integrationsText.name}</span>
            <input
              required
              {...fieldProps("name")}
              placeholder={integrationsText.eGJira}
              value={provider.name}
              onChange={(event) => onChange({ name: event.target.value })}
            />
            {fieldError("name")}
          </label>
          <label>
            <span>{integrationsText.sourceType}</span>
            <select
              value={provider.source.kind}
              onChange={(event) =>
                onChange({
                  source: {
                    ...provider.source,
                    kind: event.target.value as LinkProviderSourceKind
                  }
                })
              }
            >
              {Object.entries(providerSourceLabels).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              {integrationsText.sourceName}
              {provider.source.kind === "label" || provider.source.kind === "customField"
                ? " *"
                : ""}
            </span>
            <input
              required={provider.source.kind === "label" || provider.source.kind === "customField"}
              {...fieldProps("source")}
              placeholder={integrationsText.eGJiraIssue}
              value={provider.source.name ?? ""}
              onChange={(event) =>
                onChange({
                  source: {
                    ...provider.source,
                    name: event.target.value
                  }
                })
              }
            />
            <small>{integrationsText.labelEnterKeyFromAllure}</small>
            {fieldError("source")}
          </label>
          <label>
            <span>{integrationsText.requiredLinkTemplate}</span>
            <input
              required
              {...fieldProps("template")}
              placeholder="https://tracker.example/browse/{value}"
              value={getProviderLinkTemplate(provider)}
              onChange={(event) => onChange(patchProviderLinkTemplate(event.target.value))}
            />
            <small>
              {integrationsText.enterFullUrl} {"{value}"} {integrationsText.placeIssueId}
            </small>
            {fieldError("template")}
          </label>
          <label>
            <span>{integrationsText.sampleValue}</span>
            <input
              placeholder={integrationsText.eGExample123}
              value={provider.previewValue}
              onChange={(event) => onChange({ previewValue: event.target.value })}
            />
          </label>
          <div className="project-settings__dialog-check-row">
            <SwitchControl
              checked={provider.enabled}
              label={integrationsText.integrationEnabled}
              onChange={() => onChange({ enabled: !provider.enabled })}
            />
          </div>
        </div>
        <footer>
          <button className="project-settings__button" type="button" onClick={onClose}>
            <span>{commonText.cancel}</span>
          </button>
          <button
            className="project-settings__button project-settings__button--primary"
            type="button"
            onClick={() => {
              if (validationError) {
                setSubmitted(true);
                const field = dialogRef.current?.querySelector<HTMLInputElement>(
                  `input[name="${validationError.field}"]`
                );
                field?.focus({ preventScroll: true });
                field?.scrollIntoView?.({ block: "center" });
                return;
              }
              onSave();
            }}
          >
            <span>{isNew ? commonText.add : commonText.save}</span>
          </button>
        </footer>
      </section>
    </div>
  );
}

type ProviderField = "name" | "source" | "template";

function getProviderValidationError(
  provider: IntegrationLinkProvider
): { field: ProviderField; message: string } | undefined {
  if (!provider.name.trim()) {
    return { field: "name", message: integrationsText.enterAnIntegrationName };
  }
  if (
    (provider.source.kind === "label" || provider.source.kind === "customField") &&
    !provider.source.name?.trim()
  ) {
    return { field: "source", message: integrationsText.enterNameValueSource };
  }
  if (!provider.suffixTemplate.includes("{value}")) {
    return { field: "template", message: integrationsText.addLinkTemplate };
  }
  try {
    const url = new URL(provider.baseUrl);
    if (url.username || url.password) {
      return { field: "template", message: integrationsText.removeUsernamePasswordFromIntegration };
    }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      return { field: "template", message: integrationsText.useAnHttpsUrl };
    }
    if (/token|secret|signature|password|api[-_]?key/i.test(url.search)) {
      return { field: "template", message: integrationsText.removeSecretFromUrlParameters };
    }
    return undefined;
  } catch {
    return { field: "template", message: integrationsText.enterValidCompleteUrl };
  }
}

const providerSourceLabels: Record<LinkProviderSourceKind, string> = {
  label: integrationsText.allureLabel,
  customField: integrationsText.customField,
  issue: commonText.issue,
  testKey: integrationsText.testKey,
  link: commonText.link,
  testCaseId: commonText.testCaseId,
  historyId: integrationsText.historyId,
  fullName: integrationsText.fullTestName,
  name: commonText.testName
};

function formatProviderSource(provider: IntegrationLinkProvider): string {
  const kind = providerSourceLabels[provider.source.kind];
  return provider.source.name ? `${kind}: ${provider.source.name}` : kind;
}
