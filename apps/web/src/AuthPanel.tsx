import { uiTerms } from "./i18n/interfaceTerms.js";
import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { Eye, EyeOff, KeyRound, LogIn, UserPlus } from "lucide-react";
import { useState } from "react";
import { loginUser, registerUser, storeSessionToken } from "./auth.js";
import { UserFacingRequestError, toUserErrorMessage } from "./userFacingErrors.js";
import { LanguagePicker } from "./LanguagePicker.js";
import { ScreenTabs } from "./ScreenTabs.js";
import "./AuthPanel.css";

const authTabs = [
  {
    id: "login",
    tabId: "auth-login-tab",
    panelId: "auth-form-panel",
    label: accountText.signInTab,
    icon: LogIn
  },
  {
    id: "register",
    tabId: "auth-register-tab",
    panelId: "auth-form-panel",
    label: accountText.signUp,
    icon: UserPlus
  }
] as const;
type AuthMode = (typeof authTabs)[number]["id"];
type AuthMessage = {
  kind: "error" | "success";
  text: string;
};

export function AuthPanel() {
  const [mode, setMode] = useState<AuthMode>("login");
  const [message, setMessage] = useState<AuthMessage | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [form, setForm] = useState({
    email: "",
    name: "",
    password: ""
  });

  const submit = async () => {
    if (submitting) {
      return;
    }

    setSubmitting(true);
    setMessage(undefined);
    try {
      const response =
        mode === "register"
          ? await registerUser(form)
          : await loginUser({ email: form.email, password: form.password });
      storeSessionToken(response.session.token);
      setForm((current) => ({ ...current, password: "" }));
      setPasswordVisible(false);
      globalThis.localStorage?.setItem("testhistory.actorId", response.user.email);
      globalThis.localStorage?.setItem("testhistory.userRole", response.user.role);
      dispatchAuthStateChanged();
      setMessage({
        kind: "success",
        text: mode === "register" ? accountText.userCreated : accountText.signedIn
      });
    } catch (error) {
      setMessage({
        kind: "error",
        text: authErrorMessage(error, mode)
      });
    } finally {
      setSubmitting(false);
    }
  };

  const selectMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setMessage(undefined);
    setPasswordVisible(false);
  };

  return (
    <section className="auth-panel auth-login" aria-labelledby="auth-login-title">
      <header className="auth-login__header">
        <span className="auth-login__mark" aria-hidden="true">
          {uiTerms.monogram}
        </span>
        <div>
          <h1 id="auth-login-title">{uiTerms.product}</h1>
          <p>{mode === "register" ? accountText.createAnAccount : accountText.signWorkspace}</p>
        </div>
      </header>
      <ScreenTabs
        className="auth-login__switch"
        mode="tablist"
        label={accountText.authenticationMode}
        activeId={mode}
        items={authTabs}
        onSelect={selectMode}
      />
      <form
        className="auth-login__form"
        id="auth-form-panel"
        role="tabpanel"
        aria-labelledby={`auth-${mode}-tab`}
        aria-busy={submitting}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {mode === "register" ? (
          <label className="auth-login__field" htmlFor="auth-name">
            <span>{commonText.name}</span>
            <input
              id="auth-name"
              name="name"
              autoComplete="name"
              required
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
        ) : null}
        <label className="auth-login__field" htmlFor="auth-email">
          <span>{accountText.emailOrUsername}</span>
          <input
            id="auth-email"
            name="username"
            autoComplete="username"
            required
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
        </label>
        <div className="auth-login__field">
          <label htmlFor="auth-password">{accountText.password}</label>
          <div className="auth-login__password-control">
            <input
              id="auth-password"
              name="password"
              type={passwordVisible ? "text" : "password"}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              required
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
            />
            <button
              aria-label={passwordVisible ? accountText.hidePassword : accountText.showPassword}
              aria-pressed={passwordVisible}
              className="auth-login__password-toggle"
              type="button"
              onClick={() => setPasswordVisible((visible) => !visible)}
            >
              {passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>
        <button className="auth-login__submit" type="submit" disabled={submitting}>
          <KeyRound size={16} aria-hidden="true" />
          <span>
            {submitting
              ? accountText.pleaseWait
              : mode === "register"
                ? accountText.createUser
                : accountText.signIn}
          </span>
        </button>
        {message !== undefined ? (
          <p
            className={`auth-login__feedback auth-login__feedback--${message.kind}`}
            role={message.kind === "error" ? "alert" : "status"}
            aria-live="polite"
            aria-atomic="true"
          >
            {message.text}
          </p>
        ) : null}
      </form>
      <LanguagePicker disabled={submitting} />
    </section>
  );
}

function dispatchAuthStateChanged(): void {
  globalThis.dispatchEvent?.(new CustomEvent("testhistory-auth-changed"));
}

function authErrorMessage(error: unknown, mode: AuthMode): string {
  if (error instanceof UserFacingRequestError && error.kind === "http") {
    if (mode === "login" && error.status === 401) {
      return accountText.invalidCredentials;
    }
    if (mode === "register" && error.status === 409) {
      return accountText.accountAlreadyExistsSignOr;
    }
    if (mode === "register" && error.status === 403) {
      return accountText.registrationUnavailableContactAdministrator;
    }
    if (mode === "register" && error.status === 400) {
      return accountText.checkNameEmailPasswordTry;
    }
    if (error.status !== undefined && error.status >= 500) {
      return mode === "login"
        ? accountText.couldntSignTryAgainLater
        : accountText.couldntCreateAccountTryAgain;
    }
  }

  return toUserErrorMessage(
    error,
    mode === "login"
      ? accountText.couldntSignTryAgain
      : accountText.couldntCreateAccountTryAgainLabel
  );
}
