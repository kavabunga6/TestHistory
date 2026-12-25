# Auth, Roles, and Project Access

TestHistory authorization is project-scoped. Test-case `owner` and `member` labels remain test
metadata; they are not project access controls.

## Roles

Project memberships use these roles:

- `owner`: manage project settings, members, API tokens, integrations, visibility, defects, quarantine, launches, results, and exports.
- `maintainer`: operate launches/results, defects, quarantine, integrations, and read settings.
- `editor`: upload and edit test results, defects, quarantine, and test-case data.
- `viewer`: read project data allowed by visibility policies.
- `ci`: upload/read CI-owned launch and result data through scoped API tokens.

Project settings access is enforced by both scope and active project membership role for verified
user sessions and project API tokens:

- `settings:read` requires an active `owner` or `maintainer` membership.
- `settings:write` requires an active `owner` membership.
- Bearer API tokens are authorized by token scope/status/expiry and do not inherit a user
  membership role.

## Account and sessions

Select your name or avatar at the bottom of the sidebar to open **Мой профиль**. On a
phone, open the navigation menu first.

- **Личные данные** lets you update your display name (2–100 characters after trimming).
  The email or login is read-only because project memberships can refer to it.
- **Пароль** asks for your current password and the new password twice. Choose a different
  password of 8–256 characters. After you select **Сменить пароль**, the current session
  stays signed in and all your other sessions end.
- **Сессии** lists active sessions and marks the current one. End a single session or
  select **Выйти со всех устройств** to sign out everywhere, including this browser.

If you forget your password, ask another TestHistory administrator to open **Мой профиль →
Пользователи**, select your account and choose **Сбросить пароль**. Administrators with edit
access to project settings can also open **Настройки → Доступ → Сброс пароля**. The list
covers other active accounts across the installation. The administrator confirms with their
own password and sets a new password for you. This ends all your sessions. Exchange the
password privately and change it after signing in. There is no email reset flow.

Changing or resetting a password and signing out leave personal and project API tokens valid.
Revoke any untrusted tokens separately.

### Provisioning and persistence

In production, public registration is disabled by default. Set
`TESTHISTORY_ALLOW_REGISTRATION=true` only when self-registration is intentional.
The API reads `TESTHISTORY_BOOTSTRAP_ADMIN_EMAIL` and `TESTHISTORY_BOOTSTRAP_ADMIN_PASSWORD`
(minimum 12 characters) from deployment secrets to seed an empty account store. Updating these
values does not change an existing administrator's password. Passwords use salted `scrypt`.
The next successful login upgrades a legacy SHA-256 password hash.

File mode persists local accounts, sessions and personal tokens in the snapshot. A failed
snapshot write during a profile update, password change, session revocation or token change
returns HTTP 503 and rolls back that change. Memory mode and the current PostgreSQL adapter
keep local authentication data in the API process. In those modes a restart loses account
changes, and separate API replicas do not share sign-ins.

## API Tokens

Open **Мой профиль → API-токены** to create or revoke personal tokens. Copy the secret when
it appears. List and revoke responses contain only redacted metadata.

The [authentication endpoints](api.md#authentication) accept a user session for all personal
token operations. A personal token needs `profile:read` to authenticate, plus `tokens:read` to
list tokens or `tokens:write` to create or revoke them. A token issued by another token cannot
exceed its parent's scopes or lifetime. If you omit the expiry, it inherits the parent's expiry.
Personal tokens cannot change account settings or grant project access.

Project API tokens are created through:

- `POST /api/v1/projects/{projectId}/settings/access/tokens`

The response returns the raw `secret` once. Subsequent reads return only redacted token metadata:
`id`, `name`, `prefix`, `fingerprint`, `ownerSubject`, `scopes`, `status`, and timestamps.
`secretHash` and the raw secret are never returned by read or revoke endpoints.

Use tokens through the standard header:

```http
Authorization: Bearer th_live_<prefix>_<secret>
```

Tokens are validated against the project access settings by SHA-256 hash, active status, expiry, and
required scope. Invalid tokens and denied responses must not echo the submitted bearer value.

Token creation and revocation append redacted security audit events:

- `auth.token.created`
- `auth.token.revoked`

Audit metadata includes token id, prefix, fingerprint, owner subject, scopes, and status. It does not
include the raw secret or `secretHash`.

## Scopes

Current production scopes:

- `projects:read`, `projects:write`
- `launches:read`, `launches:write`
- `uploads:read`, `uploads:write`
- `results:read`, `results:write`
- `test-cases:read`, `test-cases:write`
- `artifacts:read`, `artifacts:write`
- `analytics:read`
- `dashboards:read`, `dashboards:write`
- `defects:read`, `defects:write`
- `quarantine:write`
- `settings:read`, `settings:write`
- `exports:read`
- `security:audit:read`
- `quality-gates:evaluate`
- `mcp:discover`

## Test management permissions

Case details, files, revisions, the project library, plans, preview, runs and milestones use
`test-cases:read` for reads and `test-cases:write` for changes. Preview is a read even though it
uses POST. For a browser session, project owners, maintainers and editors can make changes.
Administrators have full access. A personal token for profile or token management grants no
case access. Give a project API token the explicit scopes needed for the target project.

Saved THQL filters use separate settings permissions. The [MCP guide](tms-mcp.md) lists the
scopes for each workflow and explains when a tool needs confirmation.

## Visibility

Project visibility has three modes: `private`, `internal`, and `public-demo`.

Authenticated project and launch read APIs apply both scopes and visibility:

- `private`: requires the requested read scope, project scope, and an active project membership
  (`owner`, `maintainer`, `editor`, `viewer`, or `ci`).
- `internal`: requires the requested read scope, project scope, and an authenticated user.
- `public-demo`: still requires authentication in production; development may expose demo-visible
  data through the explicit no-auth fallback.

Fresh projects without saved access settings behave as `private` with the bootstrap
`project-owner` membership.

Production always requires authentication for project-scoped reads and writes. Browser requests use
the verified session bearer token; CI integrations use a scoped project API token. Client-provided
`x-testhistory-actor-id`, `x-testhistory-project-scope`, and `x-testhistory-scopes` headers are
ignored in production. They remain available in development/tests, or behind the explicit
`TESTHISTORY_TRUSTED_HEADER_AUTH=true` opt-in for a trusted identity-aware proxy.

The internal upload queue uses a separate `TESTHISTORY_WORKER_TOKEN`. Configure the same secret on
the API and worker; never reuse a user session or project token for worker polling.

Membership role/status changes append `auth.role.changed` events with previous/next role metadata.

Visibility policies must keep these values out of project UI and normal read models:

- raw API tokens, token hashes, bearer headers, and credentials
- signed URLs, storage keys, and object-storage refs
- local filesystem paths
- raw result payloads and hidden parameters
- token-like query parameters in integration provider URLs

## Link Providers

Integrations are generic link providers. A provider combines:

- `baseUrl`: HTTPS prefix without credentials or token-like query parameters
- `source`: label/custom field/issue/testKey/link/testCaseId/historyId/fullName/name
- `suffixTemplate`: must contain `{value}`
- `matchMode`: `first`, `all`, or `regex`

This makes Jira, YouTrack, GitHub, Linear, TestRail, and custom services presets over one data model.

## Required Evidence

Before merging auth/access changes, run:

```bash
npm run format
npm run lint
npm run test -w @testhistory/api
npm run test -w @testhistory/web
npm run build
npm run openapi:check
```

For UI changes, also run screenshot capture and button overflow guards before publishing evidence.
