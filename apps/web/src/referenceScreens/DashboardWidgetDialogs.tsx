import { uiExamples, uiTerms } from "../i18n/interfaceTerms.js";
import { commonText } from "../i18n/commonText.js";
import { dashboardText } from "../i18n/dashboardText.js";
import { locale } from "../i18n/language.js";
import { storedResultsEntity, storedMetrics } from "./dashboardStorageValues.js";
import { widgetTitle } from "./dashboardDisplay.js";
import { Trash2 } from "lucide-react";
import { ModalCloseButton } from "../ModalDialog.js";
import { useEffect, useRef, useState } from "react";
import { toUserErrorMessage } from "../userFacingErrors.js";
import { DashboardDialogShell } from "./DashboardDialogShell.js";
import { useDashboardStorage } from "./useDashboardPreferences.js";
import {
  widgetTypes,
  type SavedDashboardWidget,
  type WidgetDraft,
  type WidgetTypeOption
} from "./DashboardReferenceModel.js";
import { updateWidgetDraft, widgetUnavailableReason } from "./DashboardReferenceQuery.js";
import { loadLaunchDashboardAggregate } from "./DashboardReferenceAggregateData.js";

export function DashboardWidgetComposerDialog({
  launchId,
  draft,
  isEditing,
  onBack,
  onClose,
  onDraftChange,
  onSave,
  onSelect,
  selectedWidgetType
}: {
  draft: WidgetDraft;
  launchId?: string | undefined;
  isEditing: boolean;
  onBack: () => void;
  onClose: () => void;
  onDraftChange: (draft: WidgetDraft) => void;
  onSave: () => void;
  onSelect: (type: WidgetTypeOption) => void;
  selectedWidgetType: WidgetTypeOption | null;
}) {
  const eyebrow = isEditing
    ? dashboardText.editing
    : selectedWidgetType
      ? dashboardText.step2Of2
      : dashboardText.step1Of2;
  const title = isEditing
    ? dashboardText.editWidget
    : selectedWidgetType
      ? commonText.configureWidget
      : dashboardText.selectAWidgetType;

  return (
    <DashboardDialogShell labelledBy="dashboard-reference-composer-title" onClose={onClose}>
      <header className="dashboard-reference-modal-head">
        <div>
          <span>{eyebrow}</span>
          <h2 id="dashboard-reference-composer-title">{title}</h2>
        </div>
        <ModalCloseButton label={dashboardText.closeWidgetDialog} onClose={onClose} />
      </header>

      {selectedWidgetType ? (
        <WidgetThqlForm
          launchId={launchId}
          draft={draft}
          isEditing={isEditing}
          onBack={onBack}
          onCancel={onClose}
          onDraftChange={onDraftChange}
          onSave={onSave}
          selectedWidgetType={selectedWidgetType}
        />
      ) : (
        <>
          <div className="modal-dialog__body dashboard-reference-modal-body dashboard-reference-picker-body">
            <WidgetTypePicker onSelect={onSelect} />
          </div>
          <footer className="dashboard-reference-modal-footer">
            <button
              className="dashboard-reference-secondary-button"
              onClick={onClose}
              type="button"
            >
              {commonText.cancel}
            </button>
          </footer>
        </>
      )}
    </DashboardDialogShell>
  );
}

export function DashboardDeleteWidgetDialog({
  onCancel,
  onConfirm,
  widget
}: {
  onCancel: () => void;
  onConfirm: () => void;
  widget: SavedDashboardWidget;
}) {
  return (
    <DashboardDialogShell
      className="dashboard-reference-delete-dialog"
      describedBy="dashboard-reference-delete-description"
      labelledBy="dashboard-reference-delete-title"
      onClose={onCancel}
    >
      <header className="dashboard-reference-modal-head">
        <div>
          <span>{dashboardText.confirmation}</span>
          <h2 id="dashboard-reference-delete-title">{dashboardText.deleteWidget}</h2>
        </div>
        <ModalCloseButton label={dashboardText.closeWidgetDeletionDialog} onClose={onCancel} />
      </header>
      <div className="modal-dialog__body dashboard-reference-modal-body dashboard-reference-delete-body">
        <strong>{widgetTitle(widget)}</strong>
        <p id="dashboard-reference-delete-description">{dashboardText.widgetWillBeRemovedFrom}</p>
      </div>
      <footer className="dashboard-reference-modal-footer">
        <button
          className="dashboard-reference-secondary-button"
          data-dialog-initial-focus="true"
          onClick={onCancel}
          type="button"
        >
          {commonText.cancel}
        </button>
        <button className="dashboard-reference-danger-button" onClick={onConfirm} type="button">
          <Trash2 aria-hidden="true" size={15} />
          {commonText.delete}
        </button>
      </footer>
    </DashboardDialogShell>
  );
}

function WidgetTypePicker({ onSelect }: { onSelect: (type: WidgetTypeOption) => void }) {
  return (
    <div className="dashboard-reference-type-grid" aria-label={dashboardText.widgetTypes}>
      {widgetTypes
        .filter((type) => type.id !== "line")
        .map((type) => {
          const Icon = type.icon;

          return (
            <button
              className="dashboard-reference-type-card"
              data-dialog-initial-focus={type === widgetTypes[0] ? "true" : undefined}
              key={type.id}
              onClick={() => onSelect(type)}
              type="button"
            >
              <span>
                <Icon aria-hidden="true" size={22} />
              </span>
              <strong>{type.title}</strong>
              <small>{type.description}</small>
            </button>
          );
        })}
    </div>
  );
}

function WidgetThqlForm({
  launchId,
  draft,
  isEditing,
  onBack,
  onCancel,
  onDraftChange,
  onSave,
  selectedWidgetType
}: {
  draft: WidgetDraft;
  launchId?: string | undefined;
  isEditing: boolean;
  onBack: () => void;
  onCancel: () => void;
  onDraftChange: (draft: WidgetDraft) => void;
  onSave: () => void;
  selectedWidgetType: WidgetTypeOption;
}) {
  const Icon = selectedWidgetType.icon;
  const storage = useDashboardStorage();
  const queryError = widgetUnavailableReason({ ...draft, kind: selectedWidgetType.id });
  const [check, setCheck] = useState<{ status: "pending" | "ok" | "error"; message: string }>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const pending = check?.status === "pending";
  const validQuery = draft.thql.trim().length > 0 && draft.thql.length <= 2000 && !queryError;
  const canSave = draft.title.trim().length > 0 && validQuery && !pending;
  const validate = async (save: boolean) => {
    if (!validQuery || pending || (save && !canSave) || !storage.checkSession()) return;
    if (save && (!launchId || check?.status === "ok")) {
      onSave();
      return;
    }
    if (!launchId) return;
    const controller = new AbortController();
    request.current = controller;
    setCheck({ status: "pending", message: commonText.checkingQuery });
    try {
      const result = await loadLaunchDashboardAggregate(
        launchId,
        [{ ...draft, id: "widget-preview", kind: selectedWidgetType.id }],
        controller.signal
      );
      if (controller.signal.aborted) return;
      const preview = result.widgets[0];
      if (preview?.status !== "ready") {
        setCheck({ status: "error", message: preview?.reason ?? dashboardText.checkTheThqlSyntax });
        return;
      }
      setCheck({
        status: "ok",
        message: dashboardText.matchingResults + " " + preview.filteredCount.toLocaleString(locale)
      });
      if (save) onSave();
    } catch (error) {
      if (!controller.signal.aborted)
        setCheck({
          status: "error",
          message: toUserErrorMessage(error, dashboardText.couldntValidateTheQuery)
        });
    }
  };
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [selectedWidgetType.id]);

  const updateDraft = (patch: Partial<WidgetDraft>) => {
    request.current?.abort();
    setCheck(undefined);
    onDraftChange(updateWidgetDraft(draft, patch));
  };

  return (
    <form
      className="modal-dialog__form dashboard-reference-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void validate(true);
      }}
    >
      <div className="modal-dialog__body dashboard-reference-modal-body dashboard-reference-composer-grid">
        <aside className="dashboard-reference-selected-type">
          <span>
            <Icon aria-hidden="true" size={24} />
          </span>
          <strong>{selectedWidgetType.title}</strong>
          <p>{selectedWidgetType.description}</p>
        </aside>

        <div className="dashboard-reference-form">
          <label className="dashboard-reference-field">
            <span>{commonText.title}</span>
            <input
              data-dialog-initial-focus="true"
              onChange={(event) => updateDraft({ title: event.target.value })}
              maxLength={200}
              placeholder={dashboardText.eGFailuresByComponent}
              ref={titleInputRef}
              type="text"
              value={draft.title}
            />
          </label>

          <div className="dashboard-reference-form-row">
            <label className="dashboard-reference-field">
              <span>{dashboardText.entity}</span>
              <select
                onChange={(event) => updateDraft({ entity: event.target.value })}
                value={draft.entity}
              >
                <option value={storedResultsEntity}>{commonText.testResults}</option>
                {draft.entity !== storedResultsEntity ? (
                  <option disabled>{draft.entity}</option>
                ) : null}
              </select>
            </label>

            {selectedWidgetType.id === "metric" ? (
              <label className="dashboard-reference-field">
                <span>{dashboardText.metric}</span>
                <select
                  onChange={(event) => updateDraft({ metric: event.target.value })}
                  value={draft.metric}
                >
                  <option value={storedMetrics.count}>{commonText.count}</option>
                  <option value={storedMetrics.passRate}>{dashboardText.passRate}</option>
                  <option value={storedMetrics.averageDuration}>
                    {commonText.averageDuration}
                  </option>
                  {draft.metric === storedMetrics.retryCount ? (
                    <option disabled value={storedMetrics.retryCount}>
                      {dashboardText.retryCount}
                    </option>
                  ) : null}
                </select>
              </label>
            ) : selectedWidgetType.id === "bar" || selectedWidgetType.id === "donut" ? (
              <label className="dashboard-reference-field">
                <span>{dashboardText.groupBy}</span>
                <input
                  onChange={(event) => updateDraft({ groupBy: event.target.value })}
                  maxLength={120}
                  placeholder={uiExamples.dashboardFields}
                  list="dashboard-group-fields"
                  type="text"
                  value={draft.groupBy}
                />
                <datalist id="dashboard-group-fields">
                  {["status", "tag", "owner", "severity", "layer", "suite"].map((field) => (
                    <option key={field} value={field} />
                  ))}
                </datalist>
              </label>
            ) : (
              <label className="dashboard-reference-field">
                <span>{dashboardText.dataScope}</span>
                <input
                  aria-readonly="true"
                  readOnly
                  type="text"
                  value={dashboardText.entireSelectedLaunch}
                />
              </label>
            )}
          </div>

          <label className="dashboard-reference-field dashboard-reference-field--thql">
            <span>{uiTerms.queryLanguage}</span>
            <textarea
              maxLength={2000}
              onChange={(event) => updateDraft({ thql: event.target.value })}
              spellCheck={false}
              value={draft.thql}
            />
          </label>
          {launchId && (
            <div className="board-edit-actions">
              <button
                type="button"
                className="dashboard-reference-secondary-button"
                disabled={!validQuery || pending}
                onClick={() => void validate(false)}
              >
                {commonText.checkQuery}
              </button>
              {check && (
                <span role={check.status === "error" ? "alert" : "status"}>{check.message}</span>
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="dashboard-reference-modal-footer dashboard-reference-composer-footer">
        <button className="dashboard-reference-secondary-button" onClick={onBack} type="button">
          {dashboardText.backToWidgetTypes}
        </button>
        <span
          className="dashboard-reference-form-hint"
          id="dashboard-reference-form-hint"
          role="status"
        >
          {queryError ??
            (draft.thql.length > 2000
              ? dashboardText.queryExceeds2000Characters
              : canSave || pending
                ? ""
                : dashboardText.enterTitleThqlQuery)}
        </span>
        <div className="dashboard-reference-footer-actions">
          <button className="dashboard-reference-secondary-button" onClick={onCancel} type="button">
            {commonText.cancel}
          </button>
          <button
            aria-describedby="dashboard-reference-form-hint"
            className="dashboard-reference-primary-button"
            disabled={!canSave}
            type="submit"
          >
            {isEditing ? commonText.saveChanges : dashboardText.saveWidget}
          </button>
        </div>
      </footer>
    </form>
  );
}
