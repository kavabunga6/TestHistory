import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { locale } from "./i18n/language.js";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, LogOut, Monitor } from "lucide-react";
import {
  changePassword,
  endSessions,
  loadAccountUsers,
  loadSessions,
  type AccountSession,
  type CurrentUser
} from "./auth.js";
import type { ProfileActions } from "./ProfileDialog.js";
import { useAccountList } from "./useAccountList.js";
import { UserFacingRequestError, toUserErrorMessage } from "./userFacingErrors.js";

function PasswordField({
  name,
  label,
  disabled
}: {
  name: string;
  label: string;
  disabled: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="account-field">
      <label htmlFor={"profile-" + name}>{label}</label>
      <div className="account-password">
        <input
          id={"profile-" + name}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={name === "currentPassword" ? "current-password" : "new-password"}
          disabled={disabled}
          maxLength={name === "currentPassword" ? undefined : 256}
          required
        />
        <button
          className="account-icon"
          type="button"
          disabled={disabled}
          onClick={() => setVisible(!visible)}
          aria-label={(visible ? accountText.hide : commonText.show) + " «" + label + "»"}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  );
}

export function PasswordForm({
  busy,
  onBusyChange,
  onUnauthorized,
  target,
  onBack
}: ProfileActions & { target?: CurrentUser; onBack?: () => void }) {
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const current = String(fields.get("currentPassword"));
    const next = String(fields.get("newPassword"));
    if (next.length < 8 || !next.trim()) return setError(accountText.enterNewPassword8256);
    if (next !== fields.get("repeatPassword")) return setError(accountText.passwordsDontMatch);
    if (current === next)
      return setError(
        target ? accountText.dontUseOwnPasswordAnother : accountText.newPasswordMustBeDifferent
      );
    onBusyChange(true);
    setError("");
    try {
      await changePassword(current, next, target?.id);
      form.reset();
      setSaved(true);
    } catch (cause) {
      if (cause instanceof UserFacingRequestError) {
        if (cause.status === 401) return onUnauthorized();
        if (cause.status === 422)
          return setError(
            target
              ? accountText.incorrectAdministratorPassword
              : accountText.incorrectCurrentPassword
          );
        if (cause.status === 404) return setError(accountText.userNoLongerAvailable);
      }
      setError(toUserErrorMessage(cause, accountText.couldntChangeThePassword));
    } finally {
      onBusyChange(false);
    }
  }
  return (
    <form className="account-panel" onSubmit={(e) => void submit(e)} onInput={() => setError("")}>
      {target && (
        <div>
          <button className="account-button" type="button" onClick={onBack} disabled={busy}>
            <ArrowLeft size={16} />
            {accountText.backToUsers}
          </button>
        </div>
      )}
      <div className="account-intro">
        <h3 className="account-section-title">
          {target ? commonText.resetPassword : accountText.passwordChange}
        </h3>
        {target && (
          <strong>
            {target.name} · {target.email}
          </strong>
        )}
        {!saved && (
          <p className="account-note">
            {target ? accountText.willEndAllSessionsUser : accountText.youllStaySignedHereAfter}
          </p>
        )}
      </div>
      {saved ? (
        <p className="account-success" role="status">
          {target
            ? accountText.passwordChangedAllSessionsUser
            : accountText.passwordChangedAllOtherSessions}
        </p>
      ) : (
        <>
          <PasswordField
            name="currentPassword"
            label={target ? accountText.yourAdministratorPassword : accountText.currentPassword}
            disabled={busy}
          />
          <div className="account-intro">
            <PasswordField name="newPassword" label={accountText.newPassword} disabled={busy} />
            <p className="account-note">{accountText.value8To256Characters}</p>
          </div>
          <PasswordField
            name="repeatPassword"
            label={accountText.confirmNewPassword}
            disabled={busy}
          />
          {error && (
            <p role="alert" className="account-error">
              {error}
            </p>
          )}
          <div className="account-actions">
            <button
              className={"account-button " + (target ? "danger" : "primary")}
              disabled={busy}
              type="submit"
            >
              {busy
                ? commonText.saving
                : target
                  ? accountText.resetPassword
                  : accountText.changePassword}
            </button>
          </div>
        </>
      )}
    </form>
  );
}

export function AccountUsers(props: ProfileActions) {
  const { items, placeholder } = useAccountList(loadAccountUsers, props.onUnauthorized);
  const [selected, setSelected] = useState<CurrentUser>();
  const [query, setQuery] = useState("");
  if (selected)
    return <PasswordForm {...props} target={selected} onBack={() => setSelected(undefined)} />;
  const filtered = items?.filter((user) =>
    (user.name + " " + user.email).toLowerCase().includes(query.trim().toLowerCase())
  );
  return (
    <section className="account-panel">
      <div className="account-intro">
        <h3 className="account-section-title">
          {accountText.testhistoryUsers}
          {items && " (" + items.length + ")"}
        </h3>
        <p className="account-note">{accountText.administratorsCanResetPasswordAnother}</p>
      </div>
      {!items ? (
        placeholder
      ) : !items.length ? (
        <p className="account-note">{accountText.noOtherActiveUsers}</p>
      ) : (
        <>
          <label className="account-field">
            {accountText.searchByNameOrEmail}
            <input type="search" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
          </label>
          {filtered?.length === 0 && <p role="status">{accountText.noResultsFound}</p>}
          {filtered?.map((user) => (
            <div key={user.id} className="account-row">
              <div className="account-intro">
                <strong>{user.name}</strong>
                <span className="account-note">{user.email}</span>
              </div>
              <button className="account-button" type="button" onClick={() => setSelected(user)}>
                {accountText.resetPassword}
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

const formatDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
function sessionDate(value: string) {
  return formatDate.format(new Date(value));
}
export function SessionList({ busy, onBusyChange, onUnauthorized }: ProfileActions) {
  const { items, setItems, placeholder } = useAccountList(loadSessions, onUnauthorized);
  const [confirm, setConfirm] = useState<"all" | AccountSession>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function revoke() {
    if (!confirm || busy) return;
    onBusyChange(true);
    setError("");
    setMessage("");
    try {
      const all = confirm === "all";
      await endSessions(all ? undefined : confirm.id);
      if (all || confirm.current) return onUnauthorized();
      setItems((list) => list?.filter((s) => s.id !== confirm.id));
      setConfirm(undefined);
      setMessage(accountText.sessionEnded);
    } catch (cause) {
      if (cause instanceof UserFacingRequestError && cause.status === 401) return onUnauthorized();
      if (cause instanceof UserFacingRequestError && cause.status === 404 && confirm !== "all") {
        setItems((list) => list?.filter((s) => s.id !== confirm.id));
        setConfirm(undefined);
        return setMessage(accountText.sessionAlreadyEnded);
      }
      setError(toUserErrorMessage(cause, accountText.couldntEndTheSession));
    } finally {
      onBusyChange(false);
    }
  }
  return (
    <section className="account-panel">
      <div className="account-intro">
        <h3 className="account-section-title">
          {accountText.activeSessions}
          {items && " (" + items.length + ")"}
        </h3>
        <p className="account-note">{accountText.endingSessionsDoesntRevokeApi}</p>
      </div>
      {!items ? (
        placeholder
      ) : confirm ? (
        <div className="account-panel">
          <strong>
            {confirm === "all"
              ? accountText.confirmSignOutEverywhere
              : confirm.current
                ? accountText.endTheCurrentSession
                : accountText.endSessionStartedOn + " " + sessionDate(confirm.createdAt) + "?"}
          </strong>
          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
          <div className="account-actions">
            <button
              className="account-button"
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirm(undefined);
                setError("");
              }}
            >
              {commonText.cancel}
            </button>
            <button
              className="account-button danger"
              type="button"
              disabled={busy}
              onClick={() => void revoke()}
            >
              {confirm === "all" ? accountText.signOutEverywhere : accountText.endSession}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div>
            <button
              type="button"
              className="account-button danger"
              onClick={() => setConfirm("all")}
            >
              <LogOut size={16} />
              {accountText.signOutOnAllDevices}
            </button>
          </div>
          {message && (
            <p role="status" className="account-success">
              {message}
            </p>
          )}
          {items.map((item) => (
            <div key={item.id} className="account-row">
              <div className="account-intro">
                <strong className="account-session">
                  <Monitor size={16} />
                  {item.current
                    ? accountText.currentSession
                    : accountText.session + " " + item.id.slice(0, 8)}
                </strong>
                <span className="account-note">
                  {accountText.signInTab} {sessionDate(item.createdAt)}
                </span>
                <span className="account-note">
                  {item.lastUsedAt && !item.current
                    ? accountText.activity + " " + sessionDate(item.lastUsedAt)
                    : accountText.expires + " " + sessionDate(item.expiresAt)}
                </span>
              </div>
              <button className="account-button" type="button" onClick={() => setConfirm(item)}>
                {item.current ? accountText.signOut : commonText.finish}
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
