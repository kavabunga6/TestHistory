import { Copy, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  createPersonalToken,
  loadPersonalTokens,
  personalTokenStatus,
  revokePersonalToken,
  type PersonalApiToken
} from "./auth.js";
import { copyText } from "./copyText.js";
import { formatSettingsDate } from "./referenceScreens/ProjectSettingsReferenceCommon.js";
import { toUserErrorMessage, UserFacingRequestError } from "./userFacingErrors.js";
import type { ProfileActions } from "./ProfileDialog.js";
import { useAccountList } from "./useAccountList.js";
import "./ProfileTokens.css";

type TokenAction =
  | { kind: "create" }
  | { kind: "revoke"; token: PersonalApiToken }
  | { kind: "created"; secret: string };

export function ProfileTokens({ busy, onBusyChange, onUnauthorized }: ProfileActions) {
  const {
    items: tokens,
    setItems: setTokens,
    placeholder,
    invalidate
  } = useAccountList(loadPersonalTokens, onUnauthorized);
  const [action, setAction] = useState<TokenAction>();
  const [error, setError] = useState("");

  function changeAction(next?: TokenAction) {
    setAction(next);
    setError("");
  }

  async function mutate(submit: () => Promise<void>) {
    if (busy) return;
    setError("");
    onBusyChange(true);
    try {
      await submit();
      window.dispatchEvent(new Event("testhistory-personal-tokens-changed"));
    } catch (cause) {
      if (cause instanceof UserFacingRequestError && cause.status === 401) return onUnauthorized();
      if (cause instanceof UserFacingRequestError && cause.kind !== "http") {
        // A lost response can mean a token was issued without delivering the secret.
        changeAction();
        invalidate(
          "Сервер не подтвердил операцию. Обновите список. Если токен создан, но вы не получили его значение, отзовите его."
        );
        return;
      }
      setError(toUserErrorMessage(cause, "Не удалось изменить список токенов."));
    } finally {
      onBusyChange(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) return setError("Укажите название токена.");
    const until = String(form.get("expiresAt") ?? "");
    const expiresAt = until ? new Date(until) : undefined;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) {
      return setError("Укажите дату и время в будущем.");
    }
    void mutate(async () => {
      const { token, secret } = await createPersonalToken({
        name,
        scopes: ["profile:read", ...form.getAll("scope").map(String)],
        ...(expiresAt && { expiresAt: expiresAt.toISOString() })
      });
      setTokens((items) => [token, ...(items ?? [])]);
      changeAction({ kind: "created", secret });
    });
  }

  function revoke(id: string) {
    void mutate(async () => {
      const revoked = await revokePersonalToken(id);
      setTokens((items) => items?.map((item) => (item.id === id ? revoked : item)));
      changeAction();
    });
  }

  if (!tokens) return <div className="account-panel">{placeholder}</div>;

  if (action?.kind === "created") {
    return <TokenSecret secret={action.secret} onDone={() => changeAction()} />;
  }

  if (action?.kind === "create") {
    return (
      <form className="account-panel profile-tokens" onSubmit={create}>
        <h3 className="account-section-title">Новый токен</h3>
        <div className="profile-tokens__fields">
          <label className="account-field">
            Название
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
            Действует до
            <input type="datetime-local" name="expiresAt" disabled={busy} />
          </label>
          <p className="account-note">Оставьте дату пустой, чтобы создать бессрочный токен.</p>
        </div>
        <fieldset className="profile-tokens__scopes" disabled={busy}>
          <legend>Права доступа</legend>
          <label>
            <input type="checkbox" checked readOnly disabled />
            Просмотр профиля
          </label>
          <label>
            <input type="checkbox" name="scope" value="tokens:read" />
            Просмотр списка токенов
          </label>
          <label>
            <input type="checkbox" name="scope" value="tokens:write" />
            Создание и отзыв токенов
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
            Отмена
          </button>
          <button type="submit" className="account-button primary" disabled={busy}>
            {busy ? "Создаём…" : "Создать"}
          </button>
        </div>
      </form>
    );
  }

  if (action?.kind === "revoke") {
    return (
      <div className="account-panel profile-tokens">
        <h3 className="account-section-title">Отозвать токен «{action.token.name}»?</h3>
        <p className="account-note">
          Приложения с этим токеном потеряют доступ. Восстановить токен нельзя.
        </p>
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
            Отмена
          </button>
          <button
            type="button"
            className="account-button danger"
            disabled={busy}
            onClick={() => revoke(action.token.id)}
          >
            {busy ? "Отзываем…" : "Отозвать"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="account-panel profile-tokens">
      <div className="profile-tokens__heading">
        <h3 className="account-section-title">Личные токены ({tokens.length})</h3>
        <button
          type="button"
          className="account-button primary"
          onClick={() => changeAction({ kind: "create" })}
        >
          <Plus aria-hidden="true" size={16} /> Создать токен
        </button>
      </div>
      {tokens.length === 0 && <p className="account-note">Личных токенов пока нет.</p>}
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
                  {revoked ? "Отозван" : expired ? "Истёк" : "Активен"}
                </span>
              </div>
              <span className="account-note">
                <code>{token.prefix}…</code> · Создан {formatSettingsDate(token.createdAt)}
                {token.lastUsedAt &&
                  ` · Последнее использование ${formatSettingsDate(token.lastUsedAt)}`}
              </span>
              {revoked ? (
                token.revokedAt && (
                  <span className="account-note">
                    Дата отзыва {formatSettingsDate(token.revokedAt)}
                  </span>
                )
              ) : (
                <span className="account-note">
                  {token.expiresAt
                    ? `Срок действия до ${formatSettingsDate(token.expiresAt)}`
                    : "Без срока действия"}
                </span>
              )}
              <code className="account-note">{token.scopes.join(", ")}</code>
            </div>
            {active && (
              <button
                type="button"
                className="account-button danger"
                aria-label={`Отозвать токен ${token.name}`}
                onClick={() => changeAction({ kind: "revoke", token })}
              >
                Отозвать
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
      <h3 className="account-section-title">Токен создан</h3>
      <p className="account-note">
        Сохраните токен сейчас. После закрытия его нельзя будет посмотреть снова.
      </p>
      <code className="profile-tokens__secret">{secret}</code>
      {copied === false && (
        <p className="account-error" role="alert">
          Не удалось скопировать. Выделите токен и скопируйте вручную.
        </p>
      )}
      <div className="account-actions">
        <button className="account-button" type="button" autoFocus onClick={() => void copy()}>
          <Copy aria-hidden="true" size={16} />
          {copied ? "Скопировано" : "Скопировать токен"}
        </button>
        <button className="account-button primary" type="button" onClick={onDone}>
          Готово
        </button>
      </div>
    </div>
  );
}
