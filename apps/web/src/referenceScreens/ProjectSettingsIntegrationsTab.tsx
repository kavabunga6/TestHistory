import { Link2, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { ConfirmDeleteDialog, useModalDialog } from "../AppDialogs.js";
import type {
  IntegrationLinkProvider,
  LinkProviderSourceKind,
  ProjectSettings
} from "../projectSettings.js";
import { Badge, PanelTitle, SwitchControl } from "./ProjectSettingsReferenceCommon.js";
import {
  getProviderLinkTemplate,
  patchProviderLinkTemplate
} from "./ProjectSettingsReferenceModel.js";

export function IntegrationsTab({
  canEdit,
  onSave,
  settings
}: {
  canEdit: boolean;
  settings: ProjectSettings;
  onSave: (settings: ProjectSettings) => void;
}) {
  const [providers, setProviders] = useState(settings.integrationProviders);
  const [editingProvider, setEditingProvider] = useState<IntegrationLinkProvider | undefined>();
  const [deletingProvider, setDeletingProvider] = useState<IntegrationLinkProvider | undefined>();
  const exampleProvider = providers.find((provider) => provider.enabled) ?? providers[0];
  useEffect(() => {
    setProviders(settings.integrationProviders);
    setEditingProvider(undefined);
    setDeletingProvider(undefined);
  }, [settings.integrationProviders]);

  const persistProviders = (nextProviders: IntegrationLinkProvider[]) => {
    setProviders(nextProviders);
    onSave({ ...settings, integrationProviders: nextProviders });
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
    <section className="project-settings__panel">
      <div className="project-settings__panel-row">
        <PanelTitle icon={<Link2 size={18} />} title="Провайдеры ссылок" />
        {canEdit ? (
          <div className="project-settings__actions">
            <button className="project-settings__button" type="button" onClick={addProvider}>
              <Plus aria-hidden="true" size={16} />
              <span>Добавить</span>
            </button>
          </div>
        ) : null}
      </div>
      {exampleProvider ? (
        <div className="project-settings__integration-example">
          <span>В результате теста:</span>
          <code>
            {formatProviderSource(exampleProvider)} = {exampleProvider.previewValue}
          </code>
          <span>Ссылка:</span>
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
        aria-label="Провайдеры ссылок"
      >
        <div className="project-settings__integrations-table-head" role="row">
          <span role="columnheader">Название</span>
          <span role="columnheader">Источник</span>
          <span role="columnheader">Шаблон ссылки</span>
          <span role="columnheader">Статус</span>
          {canEdit ? <span role="columnheader">Действия</span> : null}
        </div>
        {providers.length === 0 ? (
          <div className="project-settings__empty-row" role="row">
            <span role="cell">Провайдеры ссылок ещё не настроены</span>
          </div>
        ) : null}
        {providers.map((provider) => (
          <div className="project-settings__integrations-table-row" key={provider.id} role="row">
            <div className="project-settings__provider-row-main" role="cell">
              <strong>{provider.name}</strong>
            </div>
            <div className="project-settings__provider-row-value" role="cell">
              <code>{formatProviderSource(provider)}</code>
            </div>
            <div className="project-settings__provider-row-template" role="cell">
              <code>{getProviderLinkTemplate(provider)}</code>
            </div>
            <div className="project-settings__provider-row-check" role="cell">
              {canEdit ? (
                <SwitchControl
                  checked={provider.enabled}
                  accessibleName={`Интеграция ${provider.name}`}
                  label={provider.enabled ? "Активна" : "Выключена"}
                  onChange={() => toggleProvider(provider)}
                />
              ) : (
                <Badge tone={provider.enabled ? "green" : "gray"}>
                  {provider.enabled ? "Активна" : "Выключена"}
                </Badge>
              )}
            </div>
            {canEdit ? (
              <div className="project-settings__provider-row-actions" role="cell">
                <button
                  aria-label={`Редактировать интеграцию ${provider.name}`}
                  className="project-settings__icon-button"
                  title="Редактировать интеграцию"
                  type="button"
                  onClick={() => setEditingProvider({ ...provider })}
                >
                  <Pencil aria-hidden="true" size={15} />
                </button>
                <button
                  aria-label={`Удалить интеграцию ${provider.name}`}
                  className="project-settings__icon-button danger"
                  title="Удалить интеграцию"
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
                body: `Провайдер «${deletingProvider.name}» будет удалён из настроек проекта.`,
                confirmLabel: "Удалить",
                title: "Удалить интеграцию?",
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
  const title = isNew ? "Добавление интеграции" : "Редактирование интеграции";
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
            aria-label={`Закрыть ${title.toLocaleLowerCase()}`}
            className="project-settings__icon-button"
            type="button"
            onClick={onClose}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <div className="project-settings__dialog-body">
          <label>
            <span>Название *</span>
            <input
              required
              {...fieldProps("name")}
              placeholder="Например, Jira"
              value={provider.name}
              onChange={(event) => onChange({ name: event.target.value })}
            />
            {fieldError("name")}
          </label>
          <label>
            <span>Тип источника</span>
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
              Имя источника
              {provider.source.kind === "label" || provider.source.kind === "customField"
                ? " *"
                : ""}
            </span>
            <input
              required={provider.source.kind === "label" || provider.source.kind === "customField"}
              {...fieldProps("source")}
              placeholder="Например, JIRA_ISSUE"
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
            <small>Для лейбла укажите ключ из allure-results, например JIRA_ISSUE.</small>
            {fieldError("source")}
          </label>
          <label>
            <span>Шаблон ссылки *</span>
            <input
              required
              {...fieldProps("template")}
              placeholder="https://tracker.example/browse/{value}"
              value={getProviderLinkTemplate(provider)}
              onChange={(event) => onChange(patchProviderLinkTemplate(event.target.value))}
            />
            <small>Укажите полный адрес с {"{value}"} в месте идентификатора задачи.</small>
            {fieldError("template")}
          </label>
          <label>
            <span>Пример значения</span>
            <input
              placeholder="Например, EXAMPLE-123"
              value={provider.previewValue}
              onChange={(event) => onChange({ previewValue: event.target.value })}
            />
          </label>
          <div className="project-settings__dialog-check-row">
            <SwitchControl
              checked={provider.enabled}
              label="Интеграция включена"
              onChange={() => onChange({ enabled: !provider.enabled })}
            />
          </div>
        </div>
        <footer>
          <button className="project-settings__button" type="button" onClick={onClose}>
            <span>Отмена</span>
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
            <span>{isNew ? "Добавить" : "Сохранить"}</span>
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
    return { field: "name", message: "Укажите название интеграции." };
  }
  if (
    (provider.source.kind === "label" || provider.source.kind === "customField") &&
    !provider.source.name?.trim()
  ) {
    return { field: "source", message: "Укажите имя источника значения." };
  }
  if (!provider.suffixTemplate.includes("{value}")) {
    return { field: "template", message: "Добавьте {value} в шаблон ссылки." };
  }
  try {
    const url = new URL(provider.baseUrl);
    if (url.username || url.password) {
      return { field: "template", message: "Уберите логин и пароль из адреса интеграции." };
    }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      return { field: "template", message: "Используйте адрес HTTPS." };
    }
    if (/token|secret|signature|password|api[-_]?key/i.test(url.search)) {
      return { field: "template", message: "Уберите секрет из параметров ссылки." };
    }
    return undefined;
  } catch {
    return { field: "template", message: "Укажите корректный полный адрес ссылки." };
  }
}

const providerSourceLabels: Record<LinkProviderSourceKind, string> = {
  label: "Лейбл Allure",
  customField: "Кастомное поле",
  issue: "Задача",
  testKey: "Ключ теста",
  link: "Ссылка",
  testCaseId: "ID тест-кейса",
  historyId: "ID истории",
  fullName: "Полное имя теста",
  name: "Название теста"
};

function formatProviderSource(provider: IntegrationLinkProvider): string {
  const kind = providerSourceLabels[provider.source.kind];
  return provider.source.name ? `${kind}: ${provider.source.name}` : kind;
}
