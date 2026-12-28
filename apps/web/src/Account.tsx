import { uiTerms } from "./i18n/interfaceTerms.js";
import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { createContext, useContext, useState, useCallback, useMemo, type ReactNode } from "react";
import { ChevronRight, LogOut } from "lucide-react";
import { clearSessionToken, endSessions, getStoredSessionToken, type CurrentUser } from "./auth.js";
import { ProfileDialog, type ProfileTab } from "./ProfileDialog.js";

const AccountContext = createContext<
  | {
      user: CurrentUser;
      ownedProjectId?: string | undefined;
      open: (tab: ProfileTab) => void;
      signOut: () => void;
    }
  | undefined
>(undefined);

export function useAccount() {
  return useContext(AccountContext);
}

export function AccountProvider({
  children,
  user,
  ownedProjectId,
  onUserChange
}: {
  children: ReactNode;
  user: CurrentUser;
  ownedProjectId?: string | undefined;
  onUserChange: (user: CurrentUser) => void;
}) {
  const [tab, open] = useState<ProfileTab>();
  const [session] = useState(getStoredSessionToken);
  const signOut = useCallback(() => {
    if (getStoredSessionToken() === session) clearSessionToken();
  }, [session]);
  const account = useMemo(
    () => ({ user, ownedProjectId, open, signOut }),
    [user, ownedProjectId, signOut]
  );
  return (
    <AccountContext.Provider value={account}>
      {children}
      {tab && (
        <ProfileDialog
          user={user}
          tab={tab}
          onSelect={open}
          onUserChange={onUserChange}
          onClose={() => open(undefined)}
          onUnauthorized={signOut}
        />
      )}
    </AccountContext.Provider>
  );
}

export function AccountMenu({
  onOpenProfile,
  onOpenTypographySettings
}: {
  onOpenProfile: () => void;
  onOpenTypographySettings?: (() => void) | undefined;
}) {
  const account = useAccount();
  const [leaving, setLeaving] = useState(false);
  if (!account) return null;
  const { user, open, signOut } = account;
  const displayName = user.name.trim() || user.email;
  const logout = async () => {
    setLeaving(true);
    try {
      await endSessions("current");
    } catch {
      // Always remove the local session, including when the server is unreachable.
    } finally {
      signOut();
    }
  };
  return (
    <section className="auth-panel" aria-label={accountText.currentUser}>
      <button
        className="auth-panel__user-card"
        type="button"
        aria-label={accountText.myProfile}
        aria-haspopup="dialog"
        title={accountText.myProfile}
        disabled={leaving}
        onClick={() => {
          onOpenProfile();
          open("profile");
        }}
      >
        <span className="auth-panel__avatar" aria-hidden="true">
          {getUserInitials(displayName)}
        </span>
        <span className="auth-panel__user">
          <strong>{displayName}</strong>
          {user.email !== displayName && <span>{user.email}</span>}
          <small>{user.role === "admin" ? accountText.administrator : commonText.user}</small>
        </span>
        <ChevronRight className="auth-panel__arrow" aria-hidden="true" size={16} />
      </button>
      <div className="auth-panel__actions">
        {onOpenTypographySettings && (
          <button
            className="auth-panel__button"
            type="button"
            title={accountText.font}
            onClick={onOpenTypographySettings}
          >
            <span aria-hidden="true">{uiTerms.typeSample}</span>
            <span>{accountText.font}</span>
          </button>
        )}
        <button
          className="auth-panel__button"
          type="button"
          title={accountText.signOut}
          onClick={() => void logout()}
          disabled={leaving}
        >
          <LogOut size={14} />
          <span>{accountText.signOut}</span>
        </button>
      </div>
    </section>
  );
}

function getUserInitials(value: string): string {
  const words = value
    .trim()
    .split(/[\s._@-]+/)
    .filter((word) => word.length > 0);
  const initials = words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  return initials || "U";
}
