import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { useState, type FormEvent } from "react";
import { KeyRound, LockKeyhole, Monitor, ShieldCheck, UserRound } from "lucide-react";
import { ModalCloseButton, ModalDialog } from "./ModalDialog.js";
import { updateProfileName, type CurrentUser } from "./auth.js";
import { toUserErrorMessage, UserFacingRequestError } from "./userFacingErrors.js";
import { ProfileTokens } from "./ProfileTokens.js";
import { AccountUsers, PasswordForm, SessionList } from "./ProfileSecurity.js";
import { LanguagePicker } from "./LanguagePicker.js";
import { ScreenTabs } from "./ScreenTabs.js";
import "./ProfileDialog.css";

const sections = [
  { id: "profile", label: accountText.personalInformation, icon: UserRound },
  { id: "password", label: accountText.password, icon: LockKeyhole },
  { id: "sessions", label: accountText.sessions, icon: Monitor },
  { id: "tokens", label: accountText.apiTokens, icon: KeyRound },
  { id: "users", label: commonText.users, icon: ShieldCheck }
] as const;
export type ProfileTab = (typeof sections)[number]["id"];

export type ProfileActions = {
  busy: boolean;
  onBusyChange: (value: boolean) => void;
  onUnauthorized: () => void;
};

export function ProfileDialog({
  user,
  tab,
  onSelect,
  onClose,
  onUserChange,
  onUnauthorized
}: {
  user: CurrentUser;
  tab: ProfileTab;
  onSelect: (tab: ProfileTab) => void;
  onClose: () => void;
  onUserChange: (user: CurrentUser) => void;
  onUnauthorized: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const visible = sections.filter((s) => s.id !== "users" || user.role === "admin");
  const props = { busy, onBusyChange: setBusy, onUnauthorized };
  return (
    <ModalDialog
      className="account-dialog"
      backdropClassName="account-backdrop"
      labelledBy="profile-title"
      onClose={onClose}
      busy={busy}
    >
      <header className="account-header">
        <h2 className="typography-role-title" id="profile-title">
          {accountText.myProfile}
        </h2>
        <ModalCloseButton label={accountText.closeProfile} disabled={busy} onClose={onClose} />
      </header>
      <div className="account-body">
        <ScreenTabs
          mode="pressed"
          className="account-nav"
          wrapperClassName="account-tabs"
          label={accountText.profileSections}
          activeId={tab}
          items={visible.map((section) => ({ ...section, disabled: busy }))}
          onSelect={onSelect}
        />
        <div key={tab} className="modal-dialog__body account-content" aria-busy={busy}>
          {tab === "profile" && (
            <PersonalDetails
              {...props}
              user={user}
              onUserChange={onUserChange}
              onPassword={() => onSelect("password")}
            />
          )}
          {tab === "password" && <PasswordForm {...props} />}
          {tab === "sessions" && <SessionList {...props} />}
          {tab === "tokens" && <ProfileTokens {...props} />}
          {tab === "users" && user.role === "admin" && <AccountUsers {...props} />}
        </div>
      </div>
    </ModalDialog>
  );
}

function PersonalDetails({
  user,
  onUserChange,
  onPassword,
  busy,
  onBusyChange,
  onUnauthorized
}: ProfileActions & {
  user: CurrentUser;
  onUserChange: (user: CurrentUser) => void;
  onPassword: () => void;
}) {
  const [name, setName] = useState(user.name);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || name.trim() === user.name) return;
    if (name.trim().length < 2) return setError(accountText.nameMustBeLeastTwo);
    onBusyChange(true);
    setError("");
    try {
      const updated = await updateProfileName(name.trim());
      onUserChange(updated);
      setName(updated.name);
      setSaved(true);
    } catch (cause) {
      if (cause instanceof UserFacingRequestError && cause.status === 401) onUnauthorized();
      else setError(toUserErrorMessage(cause, accountText.couldntUpdateYourName));
    } finally {
      onBusyChange(false);
    }
  }
  return (
    <form className="account-panel" onSubmit={(event) => void save(event)}>
      <div className="account-identity">
        <span className="account-initial" aria-hidden="true">
          {(user.name || user.email).slice(0, 1).toUpperCase()}
        </span>
        <div>
          <h3 className="account-section-title">{user.name || user.email}</h3>
          <span className="account-note">
            {user.role === "admin" ? accountText.administrator : commonText.user}
          </span>
        </div>
      </div>
      <label className="account-field">
        {commonText.name}
        <input
          autoComplete="name"
          disabled={busy}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
            setError("");
          }}
          maxLength={100}
          required
        />
      </label>
      <label className="account-field">
        {commonText.emailOrUsername}
        <input autoComplete="username" value={user.email} readOnly />
      </label>
      <LanguagePicker disabled={busy} />
      {error && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="account-success">
          {accountText.nameSaved}
        </p>
      )}
      <div className="account-actions split">
        <button className="account-button" type="button" disabled={busy} onClick={onPassword}>
          <LockKeyhole size={16} />
          {accountText.changePassword}
        </button>
        <button
          className="account-button primary"
          disabled={busy || name.trim() === user.name}
          type="submit"
        >
          {busy ? commonText.saving : commonText.save}
        </button>
      </div>
    </form>
  );
}
