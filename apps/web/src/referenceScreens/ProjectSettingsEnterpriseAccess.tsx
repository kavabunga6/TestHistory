import { uiExamples, uiTerms } from "../i18n/interfaceTerms.js";
import { commonText } from "../i18n/commonText.js";
import { integrationsText } from "../i18n/integrationsText.js";
import { KeyRound, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  createOidcProvider,
  discoverOidcProvider,
  loadEnterpriseAccess,
  rotateScimToken,
  toggleOidcProvider,
  type EnterpriseAccessRead,
  type EnterpriseRole,
  type OidcProviderInput
} from "../enterpriseAccessApi.js";
import { toUserErrorMessage } from "../userFacingErrors.js";
import { Badge } from "./ProjectSettingsReferenceCommon.js";

const roleLabels: Record<EnterpriseRole, string> = {
  owner: commonText.owner,
  maintainer: integrationsText.projectAdministrator,
  editor: commonText.editor,
  viewer: commonText.viewer,
  ci: "CI"
};

const emptyProvider: OidcProviderInput = {
  name: "",
  issuer: "",
  clientId: "",
  clientSecretEnvVar: "TESTHISTORY_OIDC_CLIENT_SECRET",
  defaultRole: "viewer"
};

export function EnterpriseAccessPanel({
  canEdit,
  projectId
}: {
  canEdit: boolean;
  projectId: string;
}) {
  return <EnterpriseAccessProjectPanel canEdit={canEdit} key={projectId} projectId={projectId} />;
}

function EnterpriseAccessProjectPanel({
  canEdit,
  projectId
}: {
  canEdit: boolean;
  projectId: string;
}) {
  const [read, setRead] = useState<EnterpriseAccessRead>();
  const [draft, setDraft] = useState<OidcProviderInput>(emptyProvider);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [scimRole, setScimRole] = useState<EnterpriseRole>("viewer");
  const [scimSecret, setScimSecret] = useState<string>();
  const [rotating, setRotating] = useState(false);
  const active = useRef(false);
  const requestSequence = useRef(0);
  const rotationPending = useRef(false);

  const reload = async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setMessage("");
    try {
      const value = await loadEnterpriseAccess(projectId);
      if (!active.current || sequence !== requestSequence.current) return false;
      setRead(value);
      setScimRole(value.scimProvisioning?.defaultRole ?? "viewer");
      return true;
    } catch (error) {
      if (!active.current || sequence !== requestSequence.current) return false;
      setMessage(toUserErrorMessage(error, integrationsText.couldntLoadSsoScimSettings));
      return false;
    } finally {
      if (active.current && sequence === requestSequence.current) setLoading(false);
    }
  };

  useEffect(() => {
    active.current = true;
    void reload();
    return () => {
      active.current = false;
      requestSequence.current += 1;
    };
  }, [projectId]);

  const addProvider = async () => {
    try {
      await createOidcProvider(projectId, draft);
      if (!active.current) return;
      setDraft(emptyProvider);
      setFormOpen(false);
      if (await reload()) {
        setMessage(integrationsText.oidcProviderAdded);
      }
    } catch (error) {
      if (active.current) {
        setMessage(toUserErrorMessage(error, integrationsText.couldntAddOidcProviderTry));
      }
    }
  };

  const rotateToken = async () => {
    if (rotationPending.current) return;
    rotationPending.current = true;
    setRotating(true);
    try {
      const receipt = await rotateScimToken(projectId, scimRole);
      if (!active.current) return;
      setScimSecret(receipt.secret);
      if (await reload()) {
        setMessage(integrationsText.scimTokenCreatedDisplayedOnce);
      }
    } catch (error) {
      if (active.current) {
        setScimSecret(undefined);
        setMessage(toUserErrorMessage(error, integrationsText.couldntCreateScimTokenTry));
      }
    } finally {
      rotationPending.current = false;
      if (active.current) setRotating(false);
    }
  };

  const toggleProvider = async (providerId: string, enabled: boolean) => {
    try {
      await toggleOidcProvider(projectId, providerId, enabled);
      if (!active.current) return;
      if (await reload()) {
        setMessage(
          enabled ? integrationsText.oidcProviderEnabled : integrationsText.oidcProviderDisabled
        );
      }
    } catch (error) {
      if (active.current) {
        setMessage(toUserErrorMessage(error, integrationsText.couldntUpdateOidcProviderTry));
      }
    }
  };

  return (
    <section className="project-settings__panel project-settings__enterprise-panel">
      <div className="project-settings__panel-row">
        <div className="project-settings__panel-title">
          <ShieldCheck aria-hidden="true" size={18} />
          <h2>{integrationsText.ssoAndAutomaticProvisioning}</h2>
        </div>
        {canEdit ? (
          <button
            className="project-settings__button"
            type="button"
            onClick={() => setFormOpen((value) => !value)}
          >
            <Plus aria-hidden="true" size={16} />
            <span>{uiTerms.oidc}</span>
          </button>
        ) : null}
      </div>

      {formOpen ? (
        <div className="project-settings__enterprise-form">
          <label>
            <span>{commonText.title}</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            <span>{integrationsText.issuerHttps}</span>
            <input
              placeholder={uiExamples.identityProvider}
              value={draft.issuer}
              onChange={(event) => setDraft({ ...draft, issuer: event.target.value })}
            />
          </label>
          <label>
            <span>{integrationsText.clientId}</span>
            <input
              value={draft.clientId}
              onChange={(event) => setDraft({ ...draft, clientId: event.target.value })}
            />
          </label>
          <label>
            <span>{integrationsText.clientSecretEnvironmentVariable}</span>
            <input
              value={draft.clientSecretEnvVar}
              onChange={(event) => setDraft({ ...draft, clientSecretEnvVar: event.target.value })}
            />
          </label>
          <label>
            <span>{integrationsText.defaultRole}</span>
            <RoleSelect
              value={draft.defaultRole}
              onChange={(value) => setDraft({ ...draft, defaultRole: value })}
            />
          </label>
          <button
            className="project-settings__button project-settings__button--primary"
            disabled={!draft.name.trim() || !draft.issuer.trim() || !draft.clientId.trim()}
            type="button"
            onClick={() => void addProvider()}
          >
            {commonText.save}
          </button>
        </div>
      ) : null}

      <div className="project-settings__enterprise-grid">
        <div className="project-settings__enterprise-column">
          <h3>{integrationsText.oidcProviders}</h3>
          {(read?.oidcProviders ?? []).map((provider) => (
            <article className="project-settings__enterprise-card" key={provider.id}>
              <div>
                <strong>{provider.name}</strong>
                <span>{provider.issuer}</span>
                <small>
                  {provider.clientId} · {provider.clientSecretEnvVar}
                </small>
              </div>
              <Badge tone={provider.enabled ? "green" : "gray"}>
                {provider.enabled ? commonText.activeLowercase : integrationsText.disabledLowercase}
              </Badge>
              <button
                aria-label={integrationsText.verifyOidcDiscoveryFor(provider.name)}
                className="project-settings__icon-button"
                title={integrationsText.verifyOidcDiscovery}
                type="button"
                onClick={() =>
                  void discoverOidcProvider(projectId, provider.id)
                    .then(() => {
                      if (active.current) setMessage(integrationsText.oidcDiscoveryVerified);
                    })
                    .catch((error: unknown) => {
                      if (active.current) {
                        setMessage(
                          toUserErrorMessage(error, integrationsText.couldntVerifyOidcDiscoveryTry)
                        );
                      }
                    })
                }
              >
                <RefreshCw aria-hidden="true" size={15} />
              </button>
              {canEdit ? (
                <button
                  className="project-settings__button"
                  type="button"
                  onClick={() => void toggleProvider(provider.id, !provider.enabled)}
                >
                  {provider.enabled ? commonText.disable : commonText.enable}
                </button>
              ) : null}
            </article>
          ))}
          {read !== undefined && (read.oidcProviders?.length ?? 0) === 0 ? (
            <p className="project-settings__enterprise-empty">
              {integrationsText.noOidcProvidersConfigured}
            </p>
          ) : null}
          {read === undefined ? (
            <p className="project-settings__enterprise-empty">
              {loading ? integrationsText.loadingProviders : integrationsText.providersUnavailable}
            </p>
          ) : null}
        </div>

        <div className="project-settings__enterprise-column">
          <h3>{uiTerms.scim}</h3>
          {read === undefined ? (
            <p className="project-settings__enterprise-empty">
              {loading
                ? integrationsText.loadingScimSettings
                : integrationsText.scimSettingsUnavailable}
            </p>
          ) : (
            <article className="project-settings__enterprise-card project-settings__enterprise-card--scim">
              <KeyRound aria-hidden="true" size={20} />
              <div>
                <strong>
                  {read?.scimProvisioning?.enabled
                    ? integrationsText.provisioningEnabled
                    : integrationsText.noTokenCreated}
                </strong>
                <span>
                  {read?.scimProvisioning?.tokenPrefix ??
                    integrationsText.scimEndpointWillAppearOnce}
                </span>
                <small>
                  {integrationsText.scimUsers} {read?.scimUsers ?? 0}
                </small>
              </div>
              <div className="project-settings__enterprise-actions">
                <label className="project-settings__enterprise-role">
                  <span>{integrationsText.roleForNewUsers}</span>
                  <RoleSelect disabled={!canEdit} value={scimRole} onChange={setScimRole} />
                </label>
                {canEdit ? (
                  <button
                    className="project-settings__button"
                    disabled={rotating}
                    type="button"
                    onClick={() => void rotateToken()}
                  >
                    {rotating
                      ? integrationsText.creatingToken
                      : read?.scimProvisioning
                        ? integrationsText.rotate
                        : commonText.createToken}
                  </button>
                ) : null}
              </div>
            </article>
          )}
          {scimSecret !== undefined ? (
            <code className="project-settings__enterprise-secret">{scimSecret}</code>
          ) : null}
        </div>
      </div>
      {message ? (
        <p className="project-settings__enterprise-message" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}

function RoleSelect({
  disabled = false,
  onChange,
  value
}: {
  disabled?: boolean;
  onChange: (value: EnterpriseRole) => void;
  value: EnterpriseRole;
}) {
  return (
    <select
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value as EnterpriseRole)}
    >
      {Object.entries(roleLabels).map(([role, label]) => (
        <option key={role} value={role}>
          {label}
        </option>
      ))}
    </select>
  );
}
