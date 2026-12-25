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
          aria-label={(visible ? "Скрыть" : "Показать") + " «" + label + "»"}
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
    if (next.length < 8 || !next.trim())
      return setError("Введите новый пароль длиной от 8 до 256 символов.");
    if (next !== fields.get("repeatPassword")) return setError("Пароли не совпадают.");
    if (current === next)
      return setError(
        target
          ? "Не используйте свой пароль для другого пользователя."
          : "Новый пароль должен отличаться от текущего."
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
          return setError(target ? "Неверный пароль администратора." : "Неверный текущий пароль.");
        if (cause.status === 404) return setError("Пользователь больше недоступен.");
      }
      setError(toUserErrorMessage(cause, "Не удалось изменить пароль."));
    } finally {
      onBusyChange(false);
    }
  }
  return (
    <form className="account-panel" onSubmit={(e) => void submit(e)} onInput={() => setError("")}>
      {target && (
        <div>
          <button className="account-button" type="button" onClick={onBack} disabled={busy}>
            <ArrowLeft size={16} />К пользователям
          </button>
        </div>
      )}
      <div className="account-intro">
        <h3 className="account-section-title">{target ? "Сброс пароля" : "Смена пароля"}</h3>
        {target && (
          <strong>
            {target.name} · {target.email}
          </strong>
        )}
        {!saved && (
          <p className="account-note">
            {target
              ? "Все сессии этого пользователя завершатся. Передайте новый пароль лично."
              : "После смены пароля вы останетесь в этой сессии. На других устройствах потребуется войти заново."}
          </p>
        )}
      </div>
      {saved ? (
        <p className="account-success" role="status">
          {target
            ? "Пароль изменён. Все сессии пользователя завершены."
            : "Пароль изменён. Остальные сессии завершены."}
        </p>
      ) : (
        <>
          <PasswordField
            name="currentPassword"
            label={target ? "Ваш пароль администратора" : "Текущий пароль"}
            disabled={busy}
          />
          <div className="account-intro">
            <PasswordField name="newPassword" label="Новый пароль" disabled={busy} />
            <p className="account-note">От 8 до 256 символов</p>
          </div>
          <PasswordField name="repeatPassword" label="Повторите новый пароль" disabled={busy} />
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
              {busy ? "Сохраняем…" : target ? "Сбросить пароль" : "Сменить пароль"}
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
          Пользователи TestHistory{items && " (" + items.length + ")"}
        </h3>
        <p className="account-note">
          Здесь администратор может сбросить пароль другой активной учётной записи.
        </p>
      </div>
      {!items ? (
        placeholder
      ) : !items.length ? (
        <p className="account-note">Других активных пользователей нет.</p>
      ) : (
        <>
          <label className="account-field">
            Поиск по имени или почте
            <input type="search" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
          </label>
          {filtered?.length === 0 && <p role="status">Ничего не найдено</p>}
          {filtered?.map((user) => (
            <div key={user.id} className="account-row">
              <div className="account-intro">
                <strong>{user.name}</strong>
                <span className="account-note">{user.email}</span>
              </div>
              <button className="account-button" type="button" onClick={() => setSelected(user)}>
                Сбросить пароль
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

const formatDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });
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
      setMessage("Сессия завершена.");
    } catch (cause) {
      if (cause instanceof UserFacingRequestError && cause.status === 401) return onUnauthorized();
      if (cause instanceof UserFacingRequestError && cause.status === 404 && confirm !== "all") {
        setItems((list) => list?.filter((s) => s.id !== confirm.id));
        setConfirm(undefined);
        return setMessage("Сессия уже завершена.");
      }
      setError(toUserErrorMessage(cause, "Не удалось завершить сессию."));
    } finally {
      onBusyChange(false);
    }
  }
  return (
    <section className="account-panel">
      <div className="account-intro">
        <h3 className="account-section-title">
          Активные сессии{items && " (" + items.length + ")"}
        </h3>
        <p className="account-note">Завершение сессий не отзывает API-токены.</p>
      </div>
      {!items ? (
        placeholder
      ) : confirm ? (
        <div className="account-panel">
          <strong>
            {confirm === "all"
              ? "Выйти на всех устройствах, включая это?"
              : confirm.current
                ? "Завершить текущую сессию?"
                : "Завершить сессию от " + sessionDate(confirm.createdAt) + "?"}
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
              Отмена
            </button>
            <button
              className="account-button danger"
              type="button"
              disabled={busy}
              onClick={() => void revoke()}
            >
              {confirm === "all" ? "Выйти везде" : "Завершить сессию"}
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
              Выйти со всех устройств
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
                  {item.current ? "Текущая сессия" : "Сессия " + item.id.slice(0, 8)}
                </strong>
                <span className="account-note">Вход {sessionDate(item.createdAt)}</span>
                <span className="account-note">
                  {item.lastUsedAt && !item.current
                    ? "Активность " + sessionDate(item.lastUsedAt)
                    : "Действует до " + sessionDate(item.expiresAt)}
                </span>
              </div>
              <button className="account-button" type="button" onClick={() => setConfirm(item)}>
                {item.current ? "Выйти" : "Завершить"}
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
