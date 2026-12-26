import { accountText } from "../i18n/accountText.js";
import { commonText } from "../i18n/commonText.js";
import { Copy, KeyRound, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useAccount } from "../Account.js";
import { personalTokenStatus } from "../auth.js";
import { copyText } from "../copyText.js";
import {
  createProjectSettingsApiToken,
  revokeProjectSettingsApiToken,
  type ProjectApiToken,
  type ProjectSettings
} from "../projectSettings.js";
import { usePersonalTokens } from "../usePersonalTokens.js";
import { useTokenActions } from "../useTokenActions.js";
import {
  Badge,
  formatSettingsDate,
  PanelTitle,
  SettingsErrorState
} from "./ProjectSettingsReferenceCommon.js";
import { defaultTokenDraft } from "./ProjectSettingsReferenceModel.js";
import { TokenDialog } from "./ProjectSettingsTokenDialog.js";

export function projectTokenValidity(token: ProjectApiToken, now = Date.now()) {
  if (token.status === "revoked") {
    return { status: "revoked" as const, label: accountText.revoked, detail: "" };
  }
  const expiresAt = Date.parse(token.expiresAt);
  if (token.status === "expired" || (Number.isFinite(expiresAt) && expiresAt <= now)) {
    return {
      status: "expired" as const,
      label: accountText.expired,
      detail: formatSettingsDate(token.expiresAt, "")
    };
  }
  return {
    status: "active" as const,
    label: commonText.enabled,
    detail: Number.isFinite(expiresAt)
      ? accountText.until(formatSettingsDate(token.expiresAt))
      : token.expiresAt
  };
}

export function PersonalTokensPanel() {
  const account = useAccount();
  const personal = usePersonalTokens({ onUnauthorized: account?.signOut });
  const [name, setName] = useState(accountText.localConsole);
  const disabled = !personal.items || personal.busy;

  return (
    <section className="project-settings__panel">
      <div className="project-settings__panel-row">
        <PanelTitle icon={<KeyRound size={18} />} title={accountText.personalTokens} />
        <div className="project-settings__inline-form">
          <input
            aria-label={accountText.personalTokenName}
            maxLength={100}
            disabled={disabled}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button
            className="project-settings__button project-settings__button--primary"
            type="button"
            disabled={disabled}
            onClick={() =>
              void personal.create({
                name: name.trim() || accountText.personalToken,
                scopes: ["profile:read", "tokens:read", "tokens:write"]
              })
            }
          >
            <Plus aria-hidden="true" size={16} />
            <span>{commonText.create}</span>
          </button>
        </div>
      </div>

      {personal.error && (
        <p className="account-error" role="alert">
          {personal.error}
        </p>
      )}
      {personal.secret ? (
        <TokenSecretNotice
          label={accountText.personalTokenCreated}
          secret={personal.secret.value}
          onDismiss={personal.dismiss}
        />
      ) : null}

      {personal.loadError ? (
        <SettingsErrorState message={personal.loadError} onRetry={personal.reload} />
      ) : !personal.items ? (
        <p className="account-note" role="status">
          {accountText.loadingPersonalTokens}
        </p>
      ) : (
        <div
          className="project-settings__table project-settings__table--personal-tokens"
          role="table"
          aria-label={accountText.personalTokens}
        >
          <div className="project-settings__table-head" role="row">
            <span role="columnheader">{commonText.token}</span>
            <span role="columnheader">{accountText.permissions}</span>
            <span role="columnheader">{commonText.created}</span>
            <span role="columnheader">{accountText.lastUsed}</span>
            <span role="columnheader">{commonText.status}</span>
            <span role="columnheader">{commonText.actions}</span>
          </div>
          {personal.items.length === 0 ? (
            <div className="project-settings__empty-row" role="row">
              <span role="cell">{accountText.noPersonalTokensYet}</span>
            </div>
          ) : null}
          {personal.items.map((token) => {
            const status = personalTokenStatus(token);
            return (
              <div className="project-settings__table-row" key={token.id} role="row">
                <span className="project-settings__member" role="cell">
                  <strong>{token.name}</strong>
                  <small>{token.prefix}...</small>
                </span>
                <span
                  data-label={accountText.permissions}
                  className="project-settings__scope-list"
                  role="cell"
                >
                  {token.scopes.map((scope) => (
                    <Badge key={scope}>{scope}</Badge>
                  ))}
                </span>
                <span data-label={commonText.created} role="cell">
                  {formatSettingsDate(token.createdAt)}
                </span>
                <span data-label={accountText.lastUsed} role="cell">
                  {formatSettingsDate(token.lastUsedAt)}
                </span>
                <span data-label={commonText.status} role="cell">
                  <Badge tone={status === "active" ? "green" : "red"}>
                    {status === "active"
                      ? commonText.activeLowercase
                      : status === "expired"
                        ? accountText.expiredLowercase
                        : accountText.revokedLowercase}
                  </Badge>
                </span>
                <span className="project-settings__actions" role="cell">
                  <button
                    aria-label={accountText.revokeNamedPersonalToken(token.name)}
                    className="project-settings__icon-button danger"
                    disabled={disabled || status !== "active"}
                    title={accountText.revokePersonalToken}
                    type="button"
                    onClick={() => void personal.revoke(token.id)}
                  >
                    <Trash2 aria-hidden="true" size={15} />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function activeTokenOwners(members: ProjectSettings["members"]) {
  const owners = new Map<string, { name: string; subject: string }>();
  for (const member of members) {
    const subject = member.subject ?? member.email;
    if (member.status === "active" && subject.trim() && !owners.has(subject)) {
      owners.set(subject, { name: member.name, subject });
    }
  }
  return [...owners.values()];
}

export function ProjectTokensPanel({
  settings,
  enabled,
  onChanged,
  onUnconfirmed,
  onBusyChange
}: {
  settings: ProjectSettings;
  enabled: boolean;
  onChanged: (token: ProjectApiToken) => void;
  onUnconfirmed: (message: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const tokens = settings.apiTokens;
  const [dialog, setDialog] = useState(false);
  const owners = useMemo(() => activeTokenOwners(settings.members), [settings.members]);
  const [draft, setDraft] = useState(defaultTokenDraft);
  const actions = useTokenActions<ProjectApiToken>({
    enabled,
    onChanged,
    onBusyChange,
    onUnconfirmed(message) {
      setDialog(false);
      onUnconfirmed(message);
    }
  });
  const disabled = !enabled || actions.busy;

  async function create() {
    if (disabled || !draft.scopes.length || !owners.some((owner) => owner.subject === draft.owner))
      return;
    if (
      await actions.mutate({
        kind: "create",
        submit: () =>
          createProjectSettingsApiToken({
            expiresAt: draft.expiresAt,
            name: draft.name.trim() || commonText.newApiToken,
            ownerSubject: draft.owner,
            projectId: settings.project.id,
            scopes: draft.scopes
          })
      })
    ) {
      setDialog(false);
    }
  }

  return (
    <>
      <section className="project-settings__panel">
        <div className="project-settings__panel-row">
          <PanelTitle icon={<KeyRound size={18} />} title={accountText.projectApiTokens} />
          <button
            className="project-settings__button project-settings__button--primary"
            disabled={disabled || owners.length === 0}
            type="button"
            onClick={() => {
              actions.dismiss();
              actions.setError("");
              setDraft({ ...defaultTokenDraft, owner: owners[0]?.subject ?? "" });
              setDialog(true);
            }}
          >
            <Plus aria-hidden="true" size={16} />
            <span>{commonText.create}</span>
          </button>
        </div>

        {enabled && !owners.length && <p role="status">{accountText.tokenRequiresMember}</p>}
        {actions.error && !dialog && (
          <p className="account-error" role="alert">
            {actions.error}
          </p>
        )}
        {actions.secret ? (
          <TokenSecretNotice
            label={accountText.projectTokenCreated}
            secret={actions.secret.value}
            onDismiss={actions.dismiss}
          />
        ) : null}

        <div
          className="project-settings__table project-settings__table--tokens"
          role="table"
          aria-label={accountText.projectApiTokens}
        >
          <div className="project-settings__table-head" role="row">
            <span role="columnheader">{commonText.token}</span>
            <span role="columnheader">{commonText.owner}</span>
            <span role="columnheader">{accountText.permissions}</span>
            <span role="columnheader">{accountText.lastUsed}</span>
            <span role="columnheader">{accountText.validity}</span>
            <span role="columnheader">{commonText.actions}</span>
          </div>
          {tokens.length === 0 ? (
            <div className="project-settings__empty-row" role="row">
              <span role="cell">{accountText.noProjectTokensYet}</span>
            </div>
          ) : null}
          {tokens.map((token) => {
            const validity = projectTokenValidity(token);
            return (
              <div className="project-settings__table-row" key={token.id} role="row">
                <span className="project-settings__member" role="cell">
                  <strong>{token.name}</strong>
                  <small>{token.prefix}...</small>
                </span>
                <span data-label={commonText.owner} role="cell">
                  {token.owner}
                </span>
                <span
                  data-label={accountText.permissions}
                  className="project-settings__scope-list"
                  role="cell"
                >
                  {token.scopes.slice(0, 3).map((scope) => (
                    <Badge key={scope}>{scope}</Badge>
                  ))}
                  {token.scopes.length > 3 ? <Badge>+{token.scopes.length - 3}</Badge> : null}
                </span>
                <span data-label={accountText.lastUsed} role="cell">
                  {formatSettingsDate(token.lastUsedAt)}
                </span>
                <span
                  data-label={accountText.validity}
                  className="project-settings__token-validity"
                  role="cell"
                >
                  <Badge tone={validity.status === "active" ? "green" : "red"}>
                    {validity.label}
                  </Badge>
                  {validity.detail ? <small>{validity.detail}</small> : null}
                </span>
                <span className="project-settings__actions" role="cell">
                  <button
                    aria-label={accountText.revokeToken(token.name)}
                    className="project-settings__icon-button danger"
                    disabled={disabled || validity.status !== "active"}
                    title={accountText.revokeTokenAction}
                    type="button"
                    onClick={() =>
                      void actions.mutate({
                        kind: "revoke",
                        id: token.id,
                        submit: () => revokeProjectSettingsApiToken(settings.project.id, token.id)
                      })
                    }
                  >
                    <Trash2 aria-hidden="true" size={15} />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </section>
      {dialog && (
        <TokenDialog
          busy={actions.busy}
          error={actions.error}
          draft={draft}
          members={owners}
          onChange={setDraft}
          onClose={() => {
            actions.setError("");
            setDialog(false);
          }}
          onCreate={() => void create()}
        />
      )}
    </>
  );
}

function TokenSecretNotice({
  label,
  secret,
  onDismiss
}: {
  label: string;
  secret: string;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState<boolean>();
  async function copy() {
    try {
      await copyText(secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="project-settings__secret" role="status">
      <strong>{label}</strong>
      <code>{secret}</code>
      {copied === false && <span role="alert">{accountText.copyTheTokenManually}</span>}
      <button className="project-settings__button" type="button" onClick={() => void copy()}>
        <Copy aria-hidden="true" size={16} />
        <span>{copied ? commonText.copied : commonText.copy}</span>
      </button>
      <button
        className="project-settings__icon-button"
        type="button"
        aria-label={accountText.hideTokenValue}
        onClick={onDismiss}
      >
        <X aria-hidden="true" size={16} />
      </button>
    </div>
  );
}
