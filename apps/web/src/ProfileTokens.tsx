import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { Copy, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { personalTokenStatus, type PersonalApiToken } from "./auth.js";
import { copyText } from "./copyText.js";
import { formatSettingsDate } from "./referenceScreens/ProjectSettingsReferenceCommon.js";
import type { ProfileActions } from "./ProfileDialog.js";
import { usePersonalTokens } from "./usePersonalTokens.js";
import "./ProfileTokens.css";

type TokenAction = { kind: "create" } | { kind: "revoke"; token: PersonalApiToken };

export function ProfileTokens({ busy: profileBusy, onBusyChange, onUnauthorized }: ProfileActions) {
  const personal = usePersonalTokens({ onBusyChange, onUnauthorized });
  const { items: tokens, error, setError, secret, loadError, reload } = personal;
  const busy = profileBusy || personal.busy;
  const [action, setAction] = useState<TokenAction>();

  function changeAction(next?: TokenAction) {
    setAction(next);
    setError("");
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return setError(accountText.enterATokenName);
    const until = String(form.get("expiresAt") ?? "");
    const expiresAt = until ? new Date(until) : undefined;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) {
      return setError(accountText.enterFutureDateTime);
    }
    if (
      await personal.create({
        name,
        scopes: ["profile:read", ...form.getAll("scope").map(String)],
        ...(expiresAt && { expiresAt: expiresAt.toISOString() })
      })
    )
      changeAction();
  }

  async function revoke(id: string) {
    if (!busy && (await personal.revoke(id))) changeAction();
  }

  if (!tokens) {
    return (
      <div className="account-panel">
        {loadError ? (
          <>
            <p role="alert" className="account-error">
              {loadError}
            </p>
            <div>
              <button
                type="button"
                className="account-button"
                onClick={() => {
                  changeAction();
                  reload();
                }}
              >
                {commonText.refreshList}
              </button>
            </div>
          </>
        ) : (
          <p role="status" className="account-note">
            {commonText.loadingProgress}
          </p>
        )}
      </div>
    );
  }

  if (secret) {
    return <TokenSecret secret={secret.value} onDone={personal.dismiss} />;
  }

  if (action?.kind === "create") {
    return (
      <form className="account-panel profile-tokens" onSubmit={(event) => void create(event)}>
        <h3 className="account-section-title">{accountText.newToken}</h3>
        <div className="profile-tokens__fields">
          <label className="account-field">
            {commonText.title}
            <input
              autoFocus
              autoComplete="off"
              name="name"
              required
              maxLength={100}
              disabled={busy}
            />
          </label>
          <label className="account-field">
            {accountText.expires}
            <input type="datetime-local" name="expiresAt" disabled={busy} />
          </label>
          <p className="account-note">{accountText.leaveDateBlankCreateToken}</p>
        </div>
        <fieldset className="profile-tokens__scopes" disabled={busy}>
          <legend>{commonText.accessPermissions}</legend>
          <label>
            <input type="checkbox" checked readOnly disabled />
            {accountText.viewProfile}
          </label>
          <label>
            <input type="checkbox" name="scope" value="tokens:read" />
            {accountText.listTokens}
          </label>
          <label>
            <input type="checkbox" name="scope" value="tokens:write" />
            {accountText.createAndRevokeTokens}
          </label>
        </fieldset>
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
        <div className="account-actions">
          <button
            type="button"
            className="account-button"
            disabled={busy}
            onClick={() => changeAction()}
          >
            {commonText.cancel}
          </button>
          <button type="submit" className="account-button primary" disabled={busy}>
            {busy ? accountText.creating : commonText.create}
          </button>
        </div>
      </form>
    );
  }

  if (action?.kind === "revoke") {
    return (
      <div className="account-panel profile-tokens">
        <h3 className="account-section-title">
          {accountText.revokeTokenPrefix}
          {action.token.name}»?
        </h3>
        <p className="account-note">{accountText.appsUsingTokenWillLose}</p>
        {error && (
          <p role="alert" className="account-error">
            {error}
          </p>
        )}
        <div className="account-actions">
          <button
            type="button"
            className="account-button"
            autoFocus
            disabled={busy}
            onClick={() => changeAction()}
          >
            {commonText.cancel}
          </button>
          <button
            type="button"
            className="account-button danger"
            disabled={busy}
            onClick={() => void revoke(action.token.id)}
          >
            {busy ? accountText.revoking : accountText.revoke}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="account-panel profile-tokens">
      <div className="profile-tokens__heading">
        <h3 className="account-section-title">
          {accountText.personalTokenCount}
          {tokens.length})
        </h3>
        <button
          type="button"
          className="account-button primary"
          disabled={busy}
          onClick={() => changeAction({ kind: "create" })}
        >
          <Plus aria-hidden="true" size={16} /> {commonText.createToken}
        </button>
      </div>
      {tokens.length === 0 && <p className="account-note">{accountText.noPersonalTokensMessage}</p>}
      {tokens.map((token) => {
        const status = personalTokenStatus(token);
        const revoked = status === "revoked";
        const expired = status === "expired";
        const active = status === "active";
        return (
          <div className="account-row" key={token.id}>
            <div className="profile-tokens__details">
              <div className="profile-tokens__name">
                <strong>{token.name}</strong>
                <span className={active ? "is-active" : undefined}>
                  {revoked
                    ? accountText.revoked
                    : expired
                      ? accountText.expired
                      : commonText.enabled}
                </span>
              </div>
              <span className="account-note">
                <code>{token.prefix}…</code> {accountText.created}{" "}
                {formatSettingsDate(token.createdAt)}
                {token.lastUsedAt &&
                  " " + accountText.lastUsedAt(formatSettingsDate(token.lastUsedAt))}
              </span>
              {revoked ? (
                token.revokedAt && (
                  <span className="account-note">
                    {accountText.revokedOn} {formatSettingsDate(token.revokedAt)}
                  </span>
                )
              ) : (
                <span className="account-note">
                  {token.expiresAt
                    ? accountText.expiresWithValue(formatSettingsDate(token.expiresAt))
                    : accountText.neverExpires}
                </span>
              )}
              <code className="account-note">{token.scopes.join(", ")}</code>
            </div>
            {active && (
              <button
                type="button"
                className="account-button danger"
                aria-label={accountText.revokeToken(token.name)}
                disabled={busy}
                onClick={() => changeAction({ kind: "revoke", token })}
              >
                {accountText.revoke}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TokenSecret({ secret, onDone }: { secret: string; onDone: () => void }) {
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
    <div className="account-panel profile-tokens">
      <h3 className="account-section-title">{accountText.tokenCreated}</h3>
      <p className="account-note">{accountText.saveTokenNowYouWont}</p>
      <code className="profile-tokens__secret">{secret}</code>
      {copied === false && (
        <p className="account-error" role="alert">
          {accountText.couldntCopyTokenSelectCopy}
        </p>
      )}
      <div className="account-actions">
        <button className="account-button" type="button" autoFocus onClick={() => void copy()}>
          <Copy aria-hidden="true" size={16} />
          {copied ? commonText.copied : accountText.copyToken}
        </button>
        <button className="account-button primary" type="button" onClick={onDone}>
          {commonText.ready}
        </button>
      </div>
    </div>
  );
}
