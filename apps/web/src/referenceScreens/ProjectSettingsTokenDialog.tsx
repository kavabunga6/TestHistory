import { statusText } from "../i18n/statusText.js";
import { accountText } from "../i18n/accountText.js";
import { commonText } from "../i18n/commonText.js";
import { KeyRound, X } from "lucide-react";
import { useModalDialog } from "../AppDialogs.js";
import { tokenScopeLabels, type ApiTokenScope } from "../projectSettings.js";
import type { TokenDraft } from "./ProjectSettingsReferenceModel.js";

export const tokenScopeGroups: ReadonlyArray<{
  title: string;
  scopes: ReadonlyArray<ApiTokenScope>;
}> = [
  { title: commonText.launches, scopes: ["launches:read", "launches:write"] },
  { title: commonText.results, scopes: ["results:read", "results:write"] },
  { title: accountText.uploads, scopes: ["uploads:read", "uploads:write"] },
  { title: commonText.defects, scopes: ["defects:read", "defects:write"] },
  { title: commonText.settings, scopes: ["settings:read", "settings:write"] },
  { title: accountText.artifacts, scopes: ["artifacts:read"] },
  { title: statusText.quarantine.label, scopes: ["quarantine:write"] },
  { title: accountText.exports, scopes: ["exports:read"] },
  { title: accountText.auditLog, scopes: ["security:audit:read"] }
];

export function TokenDialog({
  busy = false,
  error,
  draft,
  members,
  onChange,
  onClose,
  onCreate
}: {
  busy?: boolean;
  error?: string;
  draft: TokenDraft;
  members: { name: string; subject: string }[];
  onChange: (draft: TokenDraft) => void;
  onClose: () => void;
  onCreate: () => void;
}) {
  const dialogRef = useModalDialog<HTMLElement>(() => {
    if (!busy) onClose();
  });

  return (
    <div className="project-settings__dialog-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="project-settings__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="token-dialog-title"
        aria-busy={busy}
        tabIndex={-1}
      >
        <header>
          <h2 id="token-dialog-title">{accountText.createApiToken}</h2>
          <button
            aria-label={accountText.closeApiTokenCreationDialog}
            disabled={busy}
            className="project-settings__icon-button"
            type="button"
            onClick={onClose}
          >
            <X aria-hidden="true" size={18} />
          </button>
        </header>

        <div className="project-settings__dialog-body">
          <label>
            <span>{commonText.title}</span>
            <input
              disabled={busy}
              value={draft.name}
              onChange={(event) => onChange({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            <span>{commonText.owner}</span>
            <select
              disabled={busy}
              value={draft.owner}
              onChange={(event) => onChange({ ...draft, owner: event.target.value })}
            >
              {members.map((member) => (
                <option key={member.subject} value={member.subject}>
                  {member.name && member.name !== member.subject ? member.name + " — " : ""}
                  {member.subject}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{accountText.expiration}</span>
            <select
              disabled={busy}
              value={draft.expiresAt}
              onChange={(event) => onChange({ ...draft, expiresAt: event.target.value })}
            >
              <option value="30">{accountText.in30Days}</option>
              <option value="90">{commonText.in90Days}</option>
              <option value="180">{accountText.in180Days}</option>
            </select>
          </label>

          <div
            className="project-settings__scope-grid"
            role="group"
            aria-label={commonText.accessPermissions}
          >
            {tokenScopeGroups.map((group) => (
              <fieldset disabled={busy} className="project-settings__scope-group" key={group.title}>
                <legend>{group.title}</legend>
                <div className="project-settings__scope-actions">
                  {group.scopes.map((scope) => (
                    <label key={scope}>
                      <input
                        aria-label={tokenScopeLabels[scope]}
                        checked={draft.scopes.includes(scope)}
                        type="checkbox"
                        onChange={(event) => {
                          const scopes = event.target.checked
                            ? [...draft.scopes, scope]
                            : draft.scopes.filter((item) => item !== scope);
                          onChange({ ...draft, scopes });
                        }}
                      />
                      <span>{scope.endsWith(":read") ? accountText.read : accountText.write}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer>
          <button
            className="project-settings__button"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            <span>{commonText.cancel}</span>
          </button>
          <button
            className="project-settings__button project-settings__button--primary"
            disabled={
              busy ||
              draft.scopes.length === 0 ||
              !members.some((owner) => owner.subject === draft.owner)
            }
            title={draft.scopes.length === 0 ? accountText.selectLeastOnePermission : undefined}
            type="button"
            onClick={onCreate}
          >
            <KeyRound aria-hidden="true" size={16} />
            <span>{busy ? accountText.creating : commonText.create}</span>
          </button>
        </footer>
      </section>
    </div>
  );
}
