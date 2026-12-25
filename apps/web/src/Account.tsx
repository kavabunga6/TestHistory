import { createContext, useContext, useState, useCallback, useMemo, type ReactNode } from "react";
import { ChevronRight, LogOut } from "lucide-react";
import { clearSessionToken, endSessions, getStoredSessionToken, type CurrentUser } from "./auth.js";
import { ProfileDialog, type ProfileTab } from "./ProfileDialog.js";

const AccountContext = createContext<
  | {
      user: CurrentUser;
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
  onUserChange
}: {
  children: ReactNode;
  user: CurrentUser;
  onUserChange: (user: CurrentUser) => void;
}) {
  const [tab, open] = useState<ProfileTab>();
  const [session] = useState(getStoredSessionToken);
  const signOut = useCallback(() => {
    if (getStoredSessionToken() === session) clearSessionToken();
  }, [session]);
  const account = useMemo(() => ({ user, open, signOut }), [user, signOut]);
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
    <section className="auth-panel" aria-label="Текущий пользователь">
      <button
        className="auth-panel__user-card"
        type="button"
        aria-label="Мой профиль"
        aria-haspopup="dialog"
        title="Мой профиль"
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
          <small>{user.role === "admin" ? "Администратор" : "Пользователь"}</small>
        </span>
        <ChevronRight className="auth-panel__arrow" aria-hidden="true" size={16} />
      </button>
      <div className="auth-panel__actions">
        {onOpenTypographySettings && (
          <button
            className="auth-panel__button"
            type="button"
            title="Шрифт"
            onClick={onOpenTypographySettings}
          >
            <span aria-hidden="true">Aa</span>
            <span>Шрифт</span>
          </button>
        )}
        <button
          className="auth-panel__button"
          type="button"
          title="Выйти"
          onClick={() => void logout()}
          disabled={leaving}
        >
          <LogOut size={14} />
          <span>Выйти</span>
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
