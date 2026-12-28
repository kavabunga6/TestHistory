import {
  integrationEnvNamePattern,
  notificationEvents,
  notificationProviders,
  stabilityOwnerMaxLength,
  type OutboundIntegrationEvent
} from "@testhistory/contracts";
import {
  deliveryEventLabels,
  integrationExamples,
  notificationProviderLabels
} from "../i18n/integrationLabels.js";
import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { useState, type FormEvent } from "react";
import { createNotificationIntegration } from "../automationApi.js";
import { AutomationFormError } from "./AutomationPanel.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";

export function NotificationIntegrationForm({
  projectId,
  onCancel,
  onCreated
}: {
  projectId: string;
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const { busy, error, submit } = useAutomationFormSubmit();
  const [selectedEvents, setSelectedEvents] = useState<OutboundIntegrationEvent[]>([
    "automation-job.failed",
    "automation-job.succeeded"
  ]);
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedEvents.length === 0) return;
    const form = new FormData(event.currentTarget);
    const secretEnvVar = String(form.get("secretEnvVar") ?? "").trim();
    await submit(async () => {
      await createNotificationIntegration(projectId, {
        name: String(form.get("name")),
        provider: String(form.get("provider")),
        endpointUrl: String(form.get("endpointUrl")),
        events: selectedEvents,
        ...(selectedEvents.includes("test-stability.regression")
          ? { stabilityOwner: String(form.get("stabilityOwner") ?? "").trim() }
          : {}),
        ...(secretEnvVar ? { secretEnvVar } : {})
      });
      await onCreated();
      onCancel();
    });
  };
  return (
    <form
      aria-busy={busy}
      className="automation-form"
      onSubmit={(event) => void handleSubmit(event)}
    >
      <label>
        {commonText.title}
        <input name="name" required />
      </label>
      <label>
        {commonText.type}
        <select className="th-select" name="provider">
          {notificationProviders.map((provider) => (
            <option key={provider} value={provider}>
              {notificationProviderLabels[provider]}
            </option>
          ))}
        </select>
      </label>
      <label className="automation-form-wide">
        {automationText.httpsUrl}
        <input name="endpointUrl" type="url" required />
      </label>
      <label>
        {automationText.signingSecretEnvironmentVariable}
        <input
          name="secretEnvVar"
          pattern={integrationEnvNamePattern}
          placeholder={integrationExamples.signingSecret}
        />
      </label>
      <fieldset
        aria-describedby={selectedEvents.length === 0 ? "automation-events-hint" : undefined}
        className="automation-events automation-form-wide"
      >
        <legend>{automationText.notificationEvents}</legend>
        <div className="automation-events-options">
          {notificationEvents.map((eventName) => (
            <label key={eventName}>
              <input
                checked={selectedEvents.includes(eventName)}
                type="checkbox"
                value={eventName}
                onChange={(event) =>
                  setSelectedEvents((current) =>
                    event.target.checked
                      ? [...current, eventName]
                      : current.filter((item) => item !== eventName)
                  )
                }
              />
              <span>{deliveryEventLabels[eventName]}</span>
            </label>
          ))}
        </div>
        {selectedEvents.length === 0 ? (
          <p className="automation-events-hint" id="automation-events-hint" role="status">
            {automationText.selectLeastOneEventSave}
          </p>
        ) : null}
      </fieldset>
      {selectedEvents.includes("test-stability.regression") && (
        <label className="automation-form-wide">
          {automationText.stabilityOwner}
          <input
            required
            name="stabilityOwner"
            maxLength={stabilityOwnerMaxLength}
            pattern={".*\\S.*"}
            aria-describedby="stability-owner-help"
          />
          <small id="stability-owner-help">{automationText.stabilityOwnerHelp}</small>
        </label>
      )}
      <AutomationFormError error={error} />
      <div className="automation-form-actions">
        <button disabled={busy} type="button" onClick={onCancel}>
          {commonText.cancel}
        </button>
        <button
          className="reference-primary-action"
          disabled={busy || selectedEvents.length === 0}
          type="submit"
        >
          {busy ? commonText.saving : commonText.save}
        </button>
      </div>
    </form>
  );
}
