import { accountText } from "./i18n/accountText.js";
import { commonText } from "./i18n/commonText.js";
import { Eye, EyeOff, KeyRound, LogIn, UserPlus } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { loginUser, registerUser, storeSessionToken } from "./auth.js";
import { UserFacingRequestError, toUserErrorMessage } from "./userFacingErrors.js";
import "./AuthPanel.css";
import { LanguagePicker } from "./LanguagePicker.js";

type AuthMode = "login" | "register";
type AuthMessage = {
  kind: "error" | "success";
  text: string;
};

export function AuthPanel() {
  const [mode, setMode] = useState<AuthMode>("login");
  const [message, setMessage] = useState<AuthMessage | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const registerTabRef = useRef<HTMLButtonElement>(null);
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

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      return;
    }

    event.preventDefault();
    const nextMode =
      event.key === "Home"
        ? "login"
        : event.key === "End"
          ? "register"
          : mode === "login"
            ? "register"
            : "login";
    selectMode(nextMode);
    (nextMode === "login" ? loginTabRef : registerTabRef).current?.focus();
  };

  return (
    <section className="auth-panel auth-login" aria-labelledby="auth-login-title">
      <header className="auth-login__header">
        <span className="auth-login__mark" aria-hidden="true">
          TH
        </span>
        <div>
          <h1 id="auth-login-title">TestHistory</h1>
          <p>{mode === "register" ? accountText.createAnAccount : accountText.signWorkspace}</p>
        </div>
      </header>
      <div
        className="auth-login__switch"
        role="tablist"
        aria-label={accountText.authenticationMode}
        onKeyDown={onTabKeyDown}
      >
        <button
          className={`auth-login__tab${mode === "login" ? " auth-login__tab--active" : ""}`}
          type="button"
          role="tab"
          id="auth-login-tab"
          ref={loginTabRef}
          tabIndex={mode === "login" ? 0 : -1}
          aria-controls="auth-form-panel"
          aria-selected={mode === "login"}
          onClick={() => selectMode("login")}
        >
          <LogIn size={16} aria-hidden="true" />
          <span>{accountText.signInTab}</span>
        </button>
        <button
          className={`auth-login__tab${mode === "register" ? " auth-login__tab--active" : ""}`}
          type="button"
          role="tab"
          id="auth-register-tab"
          ref={registerTabRef}
          tabIndex={mode === "register" ? 0 : -1}
          aria-controls="auth-form-panel"
          aria-selected={mode === "register"}
          onClick={() => selectMode("register")}
        >
          <UserPlus size={16} aria-hidden="true" />
          <span>{accountText.signUp}</span>
        </button>
      </div>
      <form
        className="auth-login__form"
        id="auth-form-panel"
        role="tabpanel"
        aria-labelledby={mode === "login" ? "auth-login-tab" : "auth-register-tab"}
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
