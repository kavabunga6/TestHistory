import { integrationEnvNamePattern, issueTrackerProviders } from "@testhistory/contracts";
import {
  deliveryEventLabels,
  integrationExamples,
  issueTrackerLabels,
  notificationProviderLabels
} from "../i18n/integrationLabels.js";
import { automationText } from "../i18n/automationText.js";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { useState, type FormEvent } from "react";
import { CopyButton } from "../CopyButton.js";
import { BellRing, Bug, ExternalLink } from "lucide-react";
import {
  createIssueTrackerIntegration,
  setOutboundIntegrationEnabled,
  type AutomationWorkspaceData
} from "../automationApi.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import { AutomationFormError, EmptyAutomation, StatusChip } from "./AutomationPanel.js";
import { useAutomationFormSubmit } from "./useAutomationFormSubmit.js";
import { NotificationIntegrationForm } from "./NotificationIntegrationForm.js";

function integrationAddressLabel(value: string): string {
  try {
    const url = new URL(value);
    return `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return automationText.integrationUrl;
  }
}

function useIntegrationActions(projectId: string, onChanged: () => Promise<void>) {
  const [pendingIntegrationId, setPendingIntegrationId] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const toggle = async (kind: "notifications" | "issue-trackers", id: string, enabled: boolean) => {
    setPendingIntegrationId(id);
    setActionError(undefined);
    try {
      await setOutboundIntegrationEnabled(projectId, kind, id, enabled);
      await onChanged();
    } catch (error) {
      setActionError(toUserErrorMessage(error, automationText.cannotUpdateIntegration));
    } finally {
      setPendingIntegrationId(undefined);
    }
  };
  return { pendingIntegrationId, actionError, toggle };
}

function IntegrationActions({
  item,
  address,
  kind,
  actions
}: {
  item: { id: string; name: string; enabled: boolean };
  address: string;
  kind: "notifications" | "issue-trackers";
  actions: ReturnType<typeof useIntegrationActions>;
}) {
  const { pendingIntegrationId, toggle } = actions;
  return (
    <div className="automation-integration-actions">
      <a href={address} target="_blank" rel="noreferrer" title={address}>
        <span>{integrationAddressLabel(address)}</span>
        <ExternalLink size={13} />
      </a>
      <CopyButton
        value={address}
        label={automationText.copyUrlFor(item.name)}
        title={automationText.copyUrl}
        success={automationText.urlCopied}
        failure={automationText.cannotCopyIntegrationUrl}
      />
      <button
        disabled={pendingIntegrationId !== undefined}
        type="button"
        onClick={() => void toggle(kind, item.id, !item.enabled)}
      >
        {pendingIntegrationId === item.id
          ? commonText.saving
          : item.enabled
            ? automationText.disable
            : commonText.enable}
      </button>
    </div>
  );
}

export function IntegrationsPanel({
  data,
  onChanged
}: {
  data: AutomationWorkspaceData;
  onChanged: () => Promise<void>;
}) {
  const [form, setForm] = useState<"notification" | "issue" | undefined>();
  const actions = useIntegrationActions(data.projectId, onChanged);
  const { actionError } = actions;
  return (
    <div className="automation-content automation-integrations">
      <div className="automation-toolbar">
        <div>
          <strong>{automationText.outboundIntegrations}</strong>
          <span>{automationText.serverSideAdaptersSendSigned}</span>
        </div>
        <div className="automation-toolbar-actions">
          <button
            type="button"
            onClick={() => setForm(form === "notification" ? undefined : "notification")}
          >
            <BellRing size={16} /> {automationText.notification}
          </button>
          <button
            className="reference-primary-action"
            type="button"
            onClick={() => setForm(form === "issue" ? undefined : "issue")}
          >
            <Bug size={16} /> {automationText.issueTracker}
          </button>
        </div>
      </div>
      {actionError ? (
        <div className="automation-notice automation-notice--error" role="alert">
          {actionError}
        </div>
      ) : null}
      {form === "notification" ? (
        <NotificationIntegrationForm
          projectId={data.projectId}
          onCancel={() => setForm(undefined)}
          onCreated={onChanged}
        />
      ) : null}
      {form === "issue" ? (
        <IssueTrackerIntegrationForm
          projectId={data.projectId}
          onCancel={() => setForm(undefined)}
          onCreated={onChanged}
        />
      ) : null}
      <div className="automation-integration-columns">
        <section className="automation-integration-section">
          <h2>
            <BellRing size={17} /> {automationText.notifications}{" "}
            <span>{data.notifications.length}</span>
          </h2>
          {data.notifications.map((item) => (
            <article className="automation-card automation-integration-card" key={item.id}>
              <div className="automation-card-heading">
                <strong>{item.name}</strong>
                <StatusChip status={item.enabled ? "active" : "disabled"} />
              </div>
              <p>
                {notificationProviderLabels[item.provider]} · {item.events.length}{" "}
                {automationText.eventsSigning}{" "}
                {item.signingSecretConfigured
                  ? automationText.configured
                  : automationText.notConfigured}
              </p>
              {item.stabilityOwner && (
                <p>
                  {automationText.stabilityOwner} · {item.stabilityOwner}
                </p>
              )}
              <IntegrationActions
                item={item}
                address={item.endpointUrl}
                kind="notifications"
                actions={actions}
              />
            </article>
          ))}
          {data.notifications.length === 0 ? (
            <EmptyAutomation
              icon={<BellRing />}
              title={automationText.noNotificationsConfigured}
              copy={automationText.addWebhookOrConnectSlack}
            />
          ) : null}
        </section>
        <section className="automation-integration-section">
          <h2>
            <Bug size={17} /> {automationText.issueTrackers}{" "}
            <span>{data.issueTrackers.length}</span>
          </h2>
          {data.issueTrackers.map((item) => (
            <article className="automation-card automation-integration-card" key={item.id}>
              <div className="automation-card-heading">
                <strong>{item.name}</strong>
                <StatusChip status={item.enabled ? "active" : "disabled"} />
              </div>
              <p>
                {issueTrackerLabels[item.provider]} · {item.projectKey} {automationText.token}{" "}
                {item.credentialConfigured
                  ? automationText.configuredLowercase
                  : automationText.notConfiguredLowercase}
              </p>
              <IntegrationActions
                item={item}
                address={item.baseUrl}
                kind="issue-trackers"
                actions={actions}
              />
            </article>
          ))}
          {data.issueTrackers.length === 0 ? (
            <EmptyAutomation
              icon={<Bug />}
              title={automationText.noIssueTrackersConfigured}
              copy={automationText.connectJiraYoutrackGithubIssues}
            />
          ) : null}
        </section>
      </div>
      <section className="automation-deliveries">
        <h2>
          {automationText.recentDeliveries} <span>{data.deliveries.length}</span>
        </h2>
        <div
          className="automation-table"
          role="table"
          aria-label={automationText.integrationDeliveries}
        >
          <div className="automation-table-row automation-table-head">
            <span>{commonText.event}</span>
            <span>{commonText.type}</span>
            <span>{commonText.attempts}</span>
            <span>{commonText.status}</span>
            <span />
          </div>
          {data.deliveries.slice(0, 20).map((delivery) => (
            <div className="automation-table-row" key={delivery.id}>
              <span>
                <strong>{deliveryEventLabels[delivery.event] ?? delivery.event}</strong>
                <small>
                  {delivery.event} · {new Date(delivery.updatedAt).toLocaleString(locale)}
                </small>
              </span>
              <span data-label={commonText.type}>
                {delivery.kind === "notification" ? automationText.notification : commonText.issue}
              </span>
              <span data-label={commonText.attempts}>
                {delivery.attempts}/{delivery.status === "dead" ? delivery.attempts : 5}
              </span>
              <span data-label={commonText.status}>
                <StatusChip status={delivery.status} />
              </span>
              <span>
                {delivery.externalReference ? (
                  <a
                    aria-label={automationText.openExternalLinkDelivery(delivery.event)}
                    href={delivery.externalReference}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} />
                  </a>
                ) : null}
              </span>
            </div>
          ))}
          {data.deliveries.length === 0 ? (
            <EmptyAutomation
              icon={<BellRing />}
              title={automationText.noDeliveriesYet}
              copy={automationText.eventsWillAppearHereWhen}
            />
          ) : null}
        </div>
      </section>
    </div>
  );
}

function IssueTrackerIntegrationForm({
  projectId,
  onCancel,
  onCreated
}: {
  projectId: string;
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const { busy, error, submit } = useAutomationFormSubmit();
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await submit(async () => {
      await createIssueTrackerIntegration(projectId, {
        name: String(form.get("name")),
        provider: String(form.get("provider")),
        baseUrl: String(form.get("baseUrl")),
        projectKey: String(form.get("projectKey")),
        credentialEnvVar: String(form.get("credentialEnvVar"))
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
        {automationText.provider}
        <select className="th-select" name="provider">
          {issueTrackerProviders.map((provider) => (
            <option key={provider} value={provider}>
              {issueTrackerLabels[provider]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {automationText.baseHttpsUrl}
        <input name="baseUrl" type="url" required />
      </label>
      <label>
        {automationText.projectOrRepositoryKey}
        <input name="projectKey" required />
      </label>
      <label>
        {automationText.tokenEnvironmentVariable}
        <input
          name="credentialEnvVar"
          required
          pattern={integrationEnvNamePattern}
          placeholder={integrationExamples.credential}
        />
      </label>
      <AutomationFormError error={error} />
      <div className="automation-form-actions">
        <button disabled={busy} type="button" onClick={onCancel}>
          {commonText.cancel}
        </button>
        <button className="reference-primary-action" disabled={busy} type="submit">
          {busy ? commonText.saving : commonText.save}
        </button>
      </div>
    </form>
  );
}
