# API Documentation

TestHistory serves live Swagger documentation from the API process and keeps a committed OpenAPI
spec for review and CI parity.

See the [resumable uploader](cli.md#recovery-and-read-checks), [job and storage controls](operations.md#operations-in-the-application)
and [recovery procedure](backup-recovery.md). Administrator operations require a signed-in user
session. The project stability endpoint groups the last 20 closed launches by branch, case
and compared parameters. It uses the last attempt per launch for duration. A slow variant
requires at least three prior positive passing durations and an increase of both 50% and
100 ms over their median. Two outcome transitions, an explicit flaky marker or recovery
within a launch flag instability. Configure the `test-stability.regression` event with a
`stabilityOwner` on a notification integration to opt in to owner-specific summaries.

## Server backup controls

Use an administrator session on the API instance with the backup volume. Read
`GET /api/v1/operations/metrics` and take `backup.schedule.revision` from the response.
Send the full schedule to `PUT /api/v1/operations/backups/schedule`. Replace the example
revision with the value you just read.

```json
{
  "revision": "env-0",
  "timing": { "kind": "weekly", "weekday": 1, "time": "03:00", "timeZone": "Europe/Moscow" },
  "retentionDays": 30
}
```

Monday is 1 and Sunday is 7. Use `daily` without `weekday`, `interval` with only `minutes`
(1 to 44640), or `manual` with no other timing fields. Set `retentionDays` to null to keep
all copies or to 1 through 3650 to expire [scheduled copies](backup-recovery.md#schedule-backups-and-expire-old-copies).
Success returns the new revision. For HTTP 409, read the current schedule and operation
before deciding whether to submit again.

For [cron schedules](backup-recovery.md#cron-expressions), send the timing object alone
to `POST /api/v1/operations/backups/cron/preview` using the same administrator session.

```json
{ "kind": "cron", "expression": "0 3 * * 1-5", "timeZone": "Europe/Moscow" }
```

The preview returns HTTP 200 with either `calculatedAt` (server time) and `runs` (the next three UTC timestamps) or
`issue` (the invalid field, `syntax`, or `date` for an impossible date). It has no side
effects. To apply the expression, put the same object in `timing` in the full schedule
above. Saving revalidates the input and returns HTTP 400 for an invalid schedule.
For cron, use `backup.nextAt` for the next run. The legacy `backup.intervalMinutes` is zero.

`POST /api/v1/operations/backups` creates a manual copy. Send an empty JSON object to
`POST /api/v1/operations/backups/verify` to repeat the latest restore test. Both return
HTTP 202 on acceptance. Poll `backup.status` and `backup.progress` in operations metrics
for completion. The original check is in `backup.last.verifiedAt`. The repeat check of the
latest copy is in `backup.drill`. The API accepts no restore target, key or archive path from clients.

Use `GET /api/v1/operations/backups?offset=0&limit=25` for the
[backup history](backup-recovery.md#manage-saved-backups). Pages cover up to 100 managed
directories, newest first. `total` includes all directories in scope. Only completed copies
appear in `items`. Unreadable or incomplete entries on this page count toward `unavailable`.
Use the full `items[].id` in place of `{backupId}` below. The id changes when the
archive is replaced. Refresh the list on HTTP 409 and after a change to `backup.historyRevision`.

- `POST /api/v1/operations/backups/{backupId}/verify` with `{}` starts the selected test.
  A 202 response includes `checkingId`. Follow progress in metrics and read `items[].drill`
  on the matching history entry after completion.
- `GET /api/v1/operations/backups/{backupId}/download` with the administrator session bearer
  streams an encrypted TAR. For browser navigation, first POST `{}` to the same URL with the
  session. The response sets an HttpOnly cookie for one GET within 60 seconds. Both requests
  must reach the same API instance. Never put credentials in the URL.
- `DELETE /api/v1/operations/backups/{backupId}` requires
  `{"confirmed":true,"confirmation":"<full backup id>"}`. Success returns the removed id.
  If the response is lost, inspect the history before deciding whether to retry.

## Entry Points

- Swagger UI: `http://127.0.0.1:18080/docs`
- OpenAPI JSON: `http://127.0.0.1:18080/docs/json`
- Web docs proxy: `http://127.0.0.1:5173/docs`
- Committed spec: `docs/openapi/openapi.yaml`
- Endpoint catalog generator: `npm run api:docs:catalog`
- Parity check: `npm run openapi:check`

The committed OpenAPI document lists the host-facing local server (`127.0.0.1:18080`) first for
Swagger/client generation, and the container or in-cluster server (`localhost:8080`) second for
internal runs.

`npm run openapi:check` is bidirectional: runtime routes must be documented, and static-only paths
fail unless they are explicitly allowlisted docs endpoints (`/docs`, `/docs/json`).

The API uses JSON request and response bodies unless an endpoint explicitly documents another
format. Error responses use HTTP status codes plus a JSON body with a machine-readable message.

## Authentication

Registration and login return a session bearer once. The UI stores it locally.

| Method | Path                                   | Purpose                                            |
| ------ | -------------------------------------- | -------------------------------------------------- |
| POST   | `/api/v1/auth/login`                   | Create a session token.                            |
| POST   | `/api/v1/auth/register`                | Create a user and session.                         |
| GET    | `/api/v1/auth/me`                      | Read the current authenticated user.               |
| PATCH  | `/api/v1/auth/me`                      | Update the display name.                           |
| POST   | `/api/v1/auth/password`                | Change your password and end other sessions.       |
| GET    | `/api/v1/auth/sessions`                | List your active sessions.                         |
| DELETE | `/api/v1/auth/sessions/{sessionId}`    | End one session. Use `current` to sign out.        |
| DELETE | `/api/v1/auth/sessions`                | End all your sessions, including the current one.  |
| GET    | `/api/v1/auth/users`                   | List other active accounts as an administrator.    |
| POST   | `/api/v1/auth/users/{userId}/password` | Reset another user's password as an administrator. |
| GET    | `/api/v1/auth/tokens`                  | List personal API tokens.                          |
| POST   | `/api/v1/auth/tokens`                  | Create a personal API token.                       |
| DELETE | `/api/v1/auth/tokens/{tokenId}`        | Revoke a personal API token.                       |

Use bearer authentication:

```text
Authorization: Bearer <session-or-personal-token>
```

The OpenAPI contract declares `bearerAuth` globally. Public system/auth bootstrap operations
(`health`, Swagger, capabilities, registration, login, and query validation) explicitly opt out with
`security: []`. Profile edits, password changes and resets, user and session management, and
[personal dashboard preferences](#personal-dashboard-preferences) require `sessionBearer`.
Queue polling, claims, processing and integration delivery dispatch use `workerBearer`.
Both password endpoints take `currentPassword` (the caller's password) and `newPassword`.
An administrator reset ends all sessions of the target account. See
[account and session management](auth-access.md#account-and-sessions) for the UI and storage limits.

Default local test credentials are available for local development only:

- `admin` / `admin`
- `user` / `user`

## Project Scope

Use a verified session or a scoped project API token for project requests. Local tests and a
trusted proxy configured with `TESTHISTORY_TRUSTED_HEADER_AUTH=true` can also send these headers.

```text
x-testhistory-project-scope: <project-id>
x-testhistory-actor-id: <user-or-service-subject>
x-testhistory-scopes: settings:read
```

Production ignores client-supplied identity headers by default. See
[project access](auth-access.md#visibility) for the trust boundary.

## Scopes And Permissions

API tokens are intentionally narrow. The UI hides actions the current user cannot perform, and the
API enforces the same boundary.

| Scope            | Typical use                                            |
| ---------------- | ------------------------------------------------------ |
| `profile:read`   | Authenticate a personal token and read your profile.   |
| `tokens:read`    | List personal API token metadata.                      |
| `tokens:write`   | Create or revoke personal API tokens.                  |
| `settings:read`  | Read project access, visibility, integration settings. |
| `settings:write` | Update project settings and project API tokens.        |
| `launches:read`  | Read launches and result summaries.                    |
| `launches:write` | Create/update launch lifecycle data.                   |
| `results:read`   | Read test result detail surfaces.                      |
| `results:write`  | Accepted scope. Uploads require `uploads:write`.       |
| `uploads:read`   | Read upload progress together with `launches:read`.    |
| `uploads:write`  | Create upload sessions and submit Allure result files. |
| `artifacts:read` | Read redacted artifact descriptors and previews.       |
| `defects:read`   | Read defect and quarantine projections.                |
| `analytics:read` | Read full project or launch result analytics.          |

Project owners and admins can manage destructive project actions. Maintainers can manage operational
project data. Editors can upload and update test data. Observers are read-only. CI/service tokens
should receive only upload/read scopes needed by the pipeline.

## Pagination

List endpoints return either a legacy array or a paginated envelope when the endpoint supports a
read-model page. Prefer paginated reads for UI and automation:

```json
{
  "items": [],
  "page": {
    "limit": 10,
    "offset": 0,
    "returned": 0,
    "total": 0,
    "hasMore": false,
    "nextCursor": null,
    "cursor": null
  }
}
```

Use `limit` values that match the UI page-size controls (`10`, `20`, `50`) unless the endpoint
documents a stricter bound.

## THQL Search

THQL supports different fields for different entities. For the case catalog, use the
[case fields](thql.md#test-case-fields) and `POST /api/v1/projects/{projectId}/test-plans/preview`
to check membership. This example validates a result query for analytics.

```json
{
  "query": {
    "entity": "results",
    "projectId": "project-id",
    "thql": "status in [\"failed\", \"broken\"] and durationMs >= 1000",
    "limit": 20
  }
}
```

Endpoints:

| Method | Path                              | Purpose                                         |
| ------ | --------------------------------- | ----------------------------------------------- |
| POST   | `/api/v1/query/validate`          | Parse THQL and return supported-field errors.   |
| POST   | `/api/v1/query/preview`           | Return a bounded read-model preview.            |
| POST   | `/api/v1/analytics/run`           | Run aggregate analytics over filtered rows.     |
| GET    | `/api/v1/analytics/results`       | Read full-scope result metrics and signal rows. |
| GET    | `/api/v1/thql/filters`            | List saved THQL filters visible to the actor.   |
| POST   | `/api/v1/thql/filters`            | Create a saved THQL filter.                     |
| DELETE | `/api/v1/thql/filters/{filterId}` | Delete a user-created saved THQL filter.        |

Supported operators: `=`, `!=`, `~=`, `>`, `>=`, `<`, `<=`, `in`, `and`, `or`, `not`,
parentheses, quoted strings, numbers, and booleans.

Common examples:

```text
status in ["failed", "broken"]
name ~= "checkout" and durationMs > 3000
tag = "smoke" or tags in ["regression", "release"]
customFields["Priority"] = "P0"
```

Saved filters have Jira-like visibility scopes:

| Scope    | Visibility                                |
| -------- | ----------------------------------------- |
| Global   | Available to every user.                  |
| Project  | Available only inside the owning project. |
| Personal | Available only to the owner.              |

Each user can hide any saved filter from their own filter row without deleting it for other users.
Personal filters require an authenticated actor. Project filters require `settings:read` to list
inside a project and `settings:write` plus project owner rights to create/delete. Global filters
can be created or deleted only by a global admin bearer session.
See `docs/thql.md` for the full field catalog and UI behavior.

## Main Resource Groups

| Group                  | Representative paths                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| Capabilities           | `GET /api/v1/capabilities`                                                                       |
| Projects               | `GET /api/v1/projects`, `POST /api/v1/projects`                                                  |
| Launches               | `GET /api/v1/projects/{projectId}/launches`, `GET /api/v1/launches/{launchId}`                   |
| Results                | `GET /api/v1/launches/{launchId}/results`, `GET /api/v1/launches/{launchId}/results/{resultId}`  |
| Uploads                | JSON batch, chunked upload sessions, archive status reads                                        |
| Test cases             | manual scenarios, automation links, files, shared steps, templates, revisions and result history |
| Test management        | project test plans, selector preview, manual runs, case verdicts and milestones                  |
| Defects and quarantine | defect mute projection, mutation and replay read models                                          |
| Project settings       | access, tokens, visibility, integrations, artifact retention, custom fields                      |
| Operations evidence    | health, cleanup, retention schedule and security audit read models                               |

## Project Settings API

Project settings are split so high-risk secrets and mutable access data stay explicit:

| Method | Path                                                            | Purpose                                                                                                |
| ------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| GET    | `/api/v1/projects/{projectId}/settings/access`                  | Read memberships, roles, visibility, integrations, custom fields, and redacted project token metadata. |
| PATCH  | `/api/v1/projects/{projectId}/settings/access`                  | Update memberships, visibility policies, integration providers, and custom field mappings.             |
| POST   | `/api/v1/projects/{projectId}/settings/access/tokens`           | Create a project API token; the raw secret is returned only once.                                      |
| DELETE | `/api/v1/projects/{projectId}/settings/access/tokens/{tokenId}` | Revoke a project API token and return redacted metadata.                                               |
| GET    | `/api/v1/projects/{projectId}/settings/artifacts`               | Read artifact retention settings.                                                                      |
| PATCH  | `/api/v1/projects/{projectId}/settings/artifacts`               | Update global and per-artifact retention rules.                                                        |

`GET /api/v1/projects` returns the project ID, key, name, creation time and optional artifact
retention settings. Read memberships and token metadata through the authorized settings endpoints.

### Editing settings concurrently

Read the current version before editing. Send a partial PATCH for one section and include its
version in `expectedVersion`. Omitted fields keep their current values. Sending `[]` clears the
specified list.

| PATCH endpoint | Fields in the section                                 | Version from GET                       |
| -------------- | ----------------------------------------------------- | -------------------------------------- |
| `access`       | `memberships`                                         | `sectionVersions.memberships`          |
| `access`       | `visibility` and `visibilityPolicies` share a version | `sectionVersions.visibility`           |
| `access`       | `integrationProviders`                                | `sectionVersions.integrationProviders` |
| `access`       | `customFieldMappings`                                 | `sectionVersions.customFieldMappings`  |
| `artifacts`    | Retention options and `retentionPolicies`             | `retention.version`                    |

For example, to clear link providers after reading version 3, send this body to
`PATCH /api/v1/projects/{projectId}/settings/access`.

```json
{ "expectedVersion": 3, "integrationProviders": [] }
```

Independent sections can change concurrently. Supplying `expectedVersion` on an access PATCH
requires exactly one section. Otherwise the server returns 400. A stale version returns 409
with `ProjectSettingsConflict` and leaves stored values unchanged. Reload the section and
reconcile the edits before submitting again.

Versions start at 0 for existing unversioned sections. Each supplied list replaces the entire
list. Legacy patches without `expectedVersion` can update multiple sections and advance their
versions without checking for conflicts. SCIM membership changes also advance
`sectionVersions.memberships`. Token creation and revocation leave the four versions unchanged.

The API rechecks permissions when applying the update. Settings and their audit events commit
together. A file snapshot failure rolls both back and returns 500. If PostgreSQL loses the
commit acknowledgement, the server discards the cached permissions and reloads the project
without replaying the write. If the database is still unavailable, access remains blocked
until the project can be read again. After recovery, reopen the project list or settings
to refresh the state. Check the stored values and version before retrying a request with
a missing response. For a lost token secret, follow the
[token recovery steps](auth-access.md#api-tokens).

Integration providers map imported result metadata to external URLs. The complete setup and
extension walkthrough is in the [integration guide](integrations.md). For example, configure Jira
issue keys with:

```json
{
  "id": "jira-issues",
  "name": "Jira",
  "preset": "jira",
  "source": { "kind": "issue", "name": "issue", "matchMode": "all" },
  "baseUrl": "https://jira.example.com/browse/",
  "suffixTemplate": "{value}",
  "encodeSuffix": true,
  "enabled": true,
  "updatedAt": "2026-06-01T12:00:00Z"
}
```

The API stores only the template and mapping metadata. Result imports provide the label value.

Artifact retention settings have global cleanup switches plus per-artifact rows:

```json
{
  "attachmentRetentionDays": 14,
  "cleanupGraceDays": 7,
  "compressRetainedTextArtifacts": true,
  "deleteBinaryArtifactsAfterRetention": true,
  "retentionPolicies": [
    {
      "id": "screenshots",
      "artifact": "screenshots",
      "passedDays": 14,
      "failedDays": 90,
      "quarantinedDays": 120,
      "maxSizeMb": 25
    }
  ]
}
```

`compressRetainedTextArtifacts` controls storage of new compressible text at or above the
compression threshold. The server keeps gzip only when smaller. Transport compression is
independent. Uploading the same bytes to the same launch and path preserves the original
object encoding, checksum and dates.

The administrator cleanup preview uses the longer of `attachmentRetentionDays` and every
matching `passedDays` rule, plus `cleanupGraceDays` (zero is valid). Rules use the IDs
`screenshots` for images, `video-trace` for video and trace files, and `logs-json` for text.
Other attachments use the general period. The original cleanup date and the operator's minimum
age can extend the wait. Disabling `deleteBinaryArtifactsAfterRetention` excludes non-text
objects. Failed, flaky and quarantined diagnostics are protected. The API preserves
`failedDays`, `quarantinedDays`, `maxSizeMb` and unrecognized rules as reference data.
Upload size limits come from the server upload policy.

## OpenAPI Rules

- Every runtime route must be represented in `docs/openapi/openapi.yaml`.
- Operation IDs must remain stable and unique.
- Every operation must include a useful human description, at least one 2xx success response, and
  descriptions for every documented response.
- Every documented `application/json` response must include a schema so Swagger, clients, and tests
  can validate payload shape instead of relying on prose.
- Regenerate the endpoint catalog with `npm run api:docs:catalog` after changing paths, tags, or
  operation IDs.
- Sensitive values, signed URLs, storage keys, local paths, bearer tokens, and raw artifact payloads
  must not appear in examples.
- Run `npm run openapi:check` after route changes.

## Local Smoke

For the full local API + web + worker stack, use the one-command wrapper:

```bash
npm run local:up
```

After it finishes, open:

- Web UI: `http://127.0.0.1:5173`
- Swagger UI: `http://127.0.0.1:18080/docs`
- OpenAPI JSON: `http://127.0.0.1:18080/docs/json`
- Web docs proxy: `http://127.0.0.1:5173/docs`

Run the post-start smoke when you need a quick local confidence check:

```bash
npm run local:smoke
```

Restart the already running API, worker, and web containers without rebuilding when you only need to
refresh runtime state:

```bash
npm run local:restart
```

The Docker aliases run the same stack lifecycle and are kept for CI and existing automation:

```bash
npm run docker:up
npm run docker:smoke
```

The smoke test checks API health, the API documentation route, and the web container docs proxy.

## Examples

Login and keep the session token:

```bash
curl -s http://127.0.0.1:18080/api/v1/auth/login \
  -H "content-type: application/json" \
  -d '{"email":"admin","password":"admin"}'
```

Read current user:

```bash
curl -s http://127.0.0.1:18080/api/v1/auth/me \
  -H "authorization: Bearer <session-token>"
```

Create a personal token for profile and token management.

```bash
curl -s http://127.0.0.1:18080/api/v1/auth/tokens \
  -H "authorization: Bearer <session-token>" \
  -H "content-type: application/json" \
  -d '{"name":"Локальная консоль","scopes":["profile:read","tokens:read","tokens:write"]}'
```

Revoke a personal token:

```bash
curl -s -X DELETE "http://127.0.0.1:18080/api/v1/auth/tokens/<token-id>" \
  -H "authorization: Bearer <session-token>"
```

Create a project-scoped API token:

```bash
curl -s "http://127.0.0.1:18080/api/v1/projects/<project-id>/settings/access/tokens" \
  -H "authorization: Bearer <session-token>" \
  -H "content-type: application/json" \
  -d '{"name":"CI upload","ownerSubject":"ci-regression","scopes":["launches:write","uploads:write","launches:read","uploads:read"]}'
```

Read project access settings:

```bash
curl -s "http://127.0.0.1:18080/api/v1/projects/<project-id>/settings/access" \
  -H "authorization: Bearer <session-token>"
```

Update artifact retention after reading `retention.version` (here, 3).

```bash
curl -s -X PATCH "http://127.0.0.1:18080/api/v1/projects/<project-id>/settings/artifacts" \
  -H "authorization: Bearer <session-token>" \
  -H "content-type: application/json" \
  -d '{"expectedVersion":3,"attachmentRetentionDays":21,"cleanupGraceDays":7}'
```

Upload a small Allure JSON batch into an existing launch:

```bash
curl -s "http://127.0.0.1:18080/api/v1/launches/<launch-id>/results/json" \
  -H "content-type: application/json" \
  -H "authorization: Bearer <project-api-token>" \
  -d '{"files":[{"path":"sample-result.json","content":"{\"uuid\":\"sample\",\"name\":\"Sample\",\"status\":\"passed\"}"}]}'
```

The response includes `results: [{ path, resultId, resultUrl, status }]`. Use `resultId` in
`GET /api/v1/launches/{launchId}/results/{resultId}`, or request `resultUrl` directly. For an
idempotent retry, `status` is `duplicate` and the same result ID is returned. The older
`imported[].uuid` field remains available.

The launch result list accepts one `status` or a comma-separated union. For example,
`GET /api/v1/launches/{launchId}/results?status=broken,unknown&limit=25` returns both statuses,
with `page.total` and `page.nextCursor` calculated after filtering. A single `status=broken`
matches only broken results. Invalid status names return HTTP 400.

`GET /api/v1/launches/{launchId}/charts/duration` returns a duration histogram for the complete
launch, independently of result-list pagination. The response contains eight fixed buckets,
`totalResults`, `measuredResults`, and `averageDurationMs`. Results without a valid duration count
toward `totalResults` but are excluded from the histogram and average. The endpoint requires
`launches:read` access to the project.

`GET /api/v1/launches/{launchId}/errors/summary` groups failed and broken results from the
complete launch, independently of result-list pagination. The response includes `totalResults`,
`failedResults`, `brokenResults`, and `totalGroups`. It returns up to 50 groups and 10 example
results per group; `groupsTruncated` and each group's `resultsTruncated` show when presentation
limits omit groups or examples. Example `resultUuid` values can be used with the result-detail
endpoint. This read also requires `launches:read` access to the project.

`GET /api/v1/projects/{projectId}/launches/compare/matrix` compares the final result for each
stable test identity across two to five launches. Pass distinct launch IDs in `launchIds`, in
baseline-to-current order, separated by commas. The last ID is the current launch. `focus` can be
`all`, `problems` (failed or broken in the current launch), or `changed` (status changed or absent
in at least one launch). `limit` and `offset` page the focused rows; `summary` always covers the
complete matrix. This read requires `launches:read` access to the project.
In its summary, `new` means absent from every earlier selected launch but present in the current
one; `removed` means seen in any earlier selected launch and absent from the current one.

Always prefer generated Swagger for exact request and response schemas; these examples show the
auth/scoping headers expected by protected endpoints.

## Workflow Recipes

Use the recipes below as operator-level flows. They intentionally use placeholders and minimal
payloads; Swagger remains the source of truth for the full schema of every request and response.

### Chunked Allure Upload

1. Use `POST /api/v1/launches/{launchId}/uploads/chunked` on an open launch. Save the session
   `id` as `uploadId`. If the reply is lost, check `GET /api/v1/launches/{launchId}/ingestion/status`
   for existing sessions before creating another.
2. Send `PUT /api/v1/uploads/{uploadId}/chunks/{index}` for each zero-based index. Repeating
   an accepted chunk with the same bytes is safe. Different bytes return 409.
3. Use `GET /api/v1/uploads/{uploadId}/session` for counts, expiry and `completedJobId`.
   Keep your own list of acknowledged indexes. See [upload modes](upload-modes.md#chunked-upload-flow)
   for multi-file requests, limits, retries and cleanup.
4. `POST /api/v1/uploads/{uploadId}/complete` returns 202 with `job.id` and empty `job.results`.
   Follow `links.status` to `GET /api/v1/uploads/{jobId}/status` for the import outcome and result
   IDs. Looking up the session ID instead reports session status, which can already be `completed`
   while parsing is pending.

### Worker processing and launch close

The worker claims queued jobs and expired leases with `POST /api/v1/uploads/jobs/claim`.
Each item supplies `links.process` and `claim.token`. POST `{"claimToken":"<claim-token>"}`
to `/api/v1/uploads/{jobId}/process` with the [worker credential](auth-access.md#upload-permissions).
The lease defaults to five minutes (`leaseMs` accepts 1,000–900,000). Legacy unleased queued
jobs still support direct processing.

An expired or mismatched claim returns 409. Claim again before processing. A 409 with
`retryable: true` means the import could not be confirmed or the current processing budget
is full (`upload.backpressure.processing_capacity`). Back off and retry the same job with a
valid lease. For `upload.policy.changed`, review the [limits used to accept the session](upload-modes.md#chunked-upload-flow)
before retrying. Both capacity responses keep the accepted parts.
Reprocessing a `completed` or `completed_with_errors` job returns its saved results and
`idempotent: true`. A `failed` job needs a new upload.

Close with `POST /api/v1/launches/{launchId}/close`. If a session is open or completing, or
an import is queued or processing, expect 409 and inspect `closePipeline.pendingUploads`. Resolve
outstanding uploads and retry close. Check `status` and `errors` even on 200. A failed
test-case sync leaves the launch `failed`. Repeating close on a closed or failed launch reads
its final state without repeating the sync. An archived launch returns 409.

`POST /api/v1/launches/{launchId}/uploads/archive` validates manifest metadata only. Its
`queued` status and the `uploadModes.archive.enterpriseRecommended` flag in
`GET /api/v1/ingestion/readiness` remain for compatibility. Recognized manifests carry no
payload, stay out of the worker queue and do not block close. Older PostgreSQL jobs without
source metadata can still block close because their type cannot be verified. Use JSON,
chunked uploads or the Allure adapter to import actual files.

### Reading stored attachment content

Use `HEAD /api/v1/artifacts/{artifactId}/content` to check availability and stored size
without downloading the attachment. The endpoint applies the same project access check as
GET. `Content-Length` counts stored bytes. For compressed text, `Content-Encoding: gzip`
means the decoded body can be larger. Use GET and verify the decoded bytes against the original
SHA-256 when testing recovery. HEAD alone cannot verify the body.

### Allure-Compatible Uploads

Allure-compatible producers can use the `/api/rs/*` and `/api/allurectl/upload` routes:

1. Use an existing launch ID or create one with `POST /api/rs/launch`.
2. Create a session with `POST /api/rs/session`.
3. Upload files with `POST /api/rs/session/{sessionId}/file`.
4. `POST /api/rs/session/{sessionId}/close` closes the session and attempts to close its launch.
   If other uploads block close, finish them and retry `POST /api/rs/launch/{launchId}/close`.

For one-shot adapter uploads, use `POST /api/allurectl/upload` or
`POST /api/rs/import/{projectId}`. A call that combines upload and launch creation or closure
requires both `uploads:write` and `launches:write`. See the
[adapter guide](upload-modes.md#allurectl-compatibility) for recovery after a close conflict.

### Retention Cleanup

Retention cleanup is intentionally staged:

1. As an administrator, preview candidates with `POST /api/v1/operations/retention/preview`.
2. Review the counts and selected bytes. Keep the same filters, `asOf` and `confirmation`.
3. After [checking the backup](backup-recovery.md), explicitly confirm with
   `POST /api/v1/operations/retention/apply` and `confirmed: true` within 15 minutes.
   Add `?background=true` to return 202 and read `GET /api/v1/operations/retention/status`
   for progress and the latest result. The older `/api/v1/artifacts/retention/execute` route
   rejects writes on durable stores.
4. For launch attachment preview descriptors, use
   `GET /api/v1/launches/{launchId}/attachment-previews/retention/preview` and
   `GET /api/v1/launches/{launchId}/attachment-previews/retention/dry-run/schedule`.

Retention responses must stay descriptor-only: no raw blobs, storage keys, signed URLs, local paths,
or bearer tokens.

### Defects And Quarantine Reads

Defect and quarantine state is exposed as read models:

- `GET /api/v1/defects?projectId={projectId}&limit=50` lists bounded defect clusters visible to
  the caller. The response is a redacted `defect-list` read model with pagination metadata,
  lifecycle status, failure signature summary, affected test ids, and lightweight result
  occurrences only; raw result payloads, local paths, storage keys, tokens, and signed URLs are not
  returned.
- `GET /api/v1/projects/{projectId}/defect-mutes/projection` reads active/inactive defect mute
  projection state for a project.
- Replay invariant routes under
  `/api/v1/projects/{projectId}/defect-mutes/projection/replay/invariants` prove the worker-produced
  projection is deterministic and redacted.

Use `defects:read` for these reads. Mutation controls should stay behind role checks in the API and
hidden in the UI when the user lacks rights.

### Security Audit Export Policy

Security audit export is policy-evaluated before any external delivery:

1. List audit events with `GET /api/v1/security/audit`.
2. Evaluate a candidate export with `POST /api/v1/security/audit/export/evaluate`.
3. Use project-scoped replay invariant reads under
   `/api/v1/projects/{projectId}/security/audit/export/lifecycle/replay/invariants` to verify the
   lifecycle policy without exposing provider credentials.

Export policy responses must remain redacted and provider-neutral; raw destinations, tokens,
credentials, signed URLs, and storage paths are never valid response data.

## Settings API Walkthrough

Project settings are edited through two surfaces: access settings and artifact settings. The UI
uses the same calls below; operators can reproduce them from Swagger, curl, or a CI bootstrap job.

1. Authenticate as an admin or project owner through `/api/v1/auth/login`.
2. Read `/api/v1/auth/me` to confirm the current user and role before showing protected settings
   tabs.
3. Create personal tokens through `/api/v1/auth/tokens` only for the current user. Personal token
   reads return redacted metadata; the raw secret is returned only once on creation.
4. Read `/api/v1/projects/{projectId}/settings/access` before editing memberships, visibility,
   integrations, custom field mappings, or project API token metadata.
5. Create project API tokens with
   `/api/v1/projects/{projectId}/settings/access/tokens` for CI upload flows. Store the returned
   secret outside TestHistory; subsequent reads show only redacted metadata.
6. Configure external links as label mappings through integration providers. For example, imported issue
   `ANDROID-123` becomes `https://jira.example.com/browse/ANDROID-123` with a Jira issue provider;
   see the [integration guide](integrations.md) for the exact PATCH payload.

   External integrations are label-to-link mappings for imported metadata. A mapping can express
   the same rule as `label JIRA_ISSUE = ANDROID-123` with the URL
   template `https://www.jira.ru/browse/{value}`. Treat the template host as configuration: replace
   it with the HTTPS origin of your Jira installation and keep credentials in environment-backed
   integration settings.

7. Edit artifact retention through `/api/v1/projects/{projectId}/settings/artifacts`.
   Preserve reference fields in each `retentionPolicies[]` row when changing the retention
   periods for successful tests.
8. Configure enterprise access through `/api/v1/projects/{projectId}/enterprise-access`. OIDC
   provider records contain only an environment-variable reference to the client secret;
   discovery checks use bounded HTTPS requests with SSRF protection. Rotate SCIM bearer tokens
   through the dedicated token endpoint; the raw value is shown once and only its hash is stored.
9. Run `npm run openapi:check` after changing any route, schema, example, or docs claim.

## Production Integration Notes

- Browser clients should authenticate through `/api/v1/auth/login` or `/api/v1/auth/register`, then
  pass the returned bearer token on subsequent requests.
- Personal tokens require `profile:read` for `GET /api/v1/auth/me`. Listing tokens also requires
  `tokens:read`. Creating and revoking tokens require `tokens:write`. Personal tokens grant no
  project permissions.
- Project API tokens are created from project settings and should be used by CI uploads.
  Grant CI `uploads:write` for uploads and `launches:write` for launch creation and closure.
  Session and job reads require both `uploads:read` and `launches:read`. The
  [verification CLI](cli.md#configuration) also reads individual results and artifacts.
- Link providers map Allure labels and custom fields to safe external URLs. Active issue-tracker
  adapters can also create Jira, YouTrack, GitHub, or generic issues through the durable delivery
  outbox. Tracker tokens are referenced by environment-variable name and are never stored in the
  project record or returned by the API.
- Notification integrations support generic signed webhooks, Slack, Teams, and Pachca. CI terminal states,
  launch closure/failure, and failed quality gates create idempotent outbox records. The worker
  claims deliveries with leases and bounded retries so API restarts do not lose notifications.
- Inbound CI integrations accept the compact TestHistory webhook contract as well as native GitLab
  pipeline and GitHub `workflow_run` payloads. GitHub HMAC verification uses the exact JSON request
  bytes. Set `TESTHISTORY_INTEGRATION_MASTER_KEY` to at least 32 random characters in production;
  provider secrets are encrypted with AES-256-GCM and are only returned once at creation time.
  dispatches bounded batches at `/api/v1/integrations/deliveries/dispatch`; failures use exponential
  retry and eventually move to `dead` without leaking response bodies or credentials.
- Outbound URLs must use HTTPS and cannot contain credentials or token-like query values. Local and
  private destinations require an exact hostname in `TESTHISTORY_OUTBOUND_HOST_ALLOWLIST`.
- Enterprise project access supports redacted OIDC provider configuration and discovery plus a
  project-scoped SCIM 2.0 Users lifecycle. SCIM create, list, patch, and deactivate operations use
  a one-time bearer token, assign bounded project roles, and append security audit events. Keep
  OIDC client secrets in the referenced environment variable or deployment secret manager.
- Launch comparison uses final retries and stable automated-test identities to classify new,
  removed, fixed, regressed, status-changed, and unchanged results. Analytics responses include
  launch series, status counters, pass/failure rate, total/average duration, p50, and p95 values.
- Launch dashboard aggregation evaluates up to 24 widgets across all results of one launch at
  `POST /api/v1/launches/{launchId}/dashboard/aggregate`. Each widget returns complete counts with
  up to 30 groups and 20 table rows, or an explicit unsupported reason. `groupsTruncated` and
  `groupCount` mark large distributions; donut widgets combine remaining groups into "Остальные".
  Muted results are excluded unless a widget filters for
  them; pass rate excludes muted results from its denominator. Retry counts are unavailable because
  the stored result does not carry a reliable attempt total.
- Artifact retention settings are policy data. Changes and previews leave all objects intact.
  Durable cleanup requires an explicit administrator confirmation and a verified backup.

## Personal dashboard preferences

Use `GET` and `PUT /api/v1/projects/{projectId}/dashboard-preferences` with
`Authorization: Bearer <session-token>`. Any viewer with `dashboards:read` in the project can
read and update their own preferences. The server derives the user from the session and the
project from the path. Both operations reject query parameters and return
`Cache-Control: private, no-store`. API tokens and actor headers cannot substitute for a user
session.

On the first read the server returns HTTP 200 with the default state.

```json
{ "projectId": "project-1", "userId": "viewer", "revision": 0, "settings": {}, "widgets": null }
```

Send a complete replacement with the latest `revision`, all built-in widget overrides in
`settings`, and the ordered personal widget list in `widgets`. Omit `projectId` and `userId`.
This example filters the coverage list to critical cases and keeps the default personal widgets.

```json
{
  "revision": 0,
  "settings": {
    "coverage-cases": {
      "title": "Critical cases",
      "thql": "priority = \"critical\"",
      "options": { "sort": "automationCount", "order": "desc" },
      "columns": ["id", "section", "assignee"]
    }
  },
  "widgets": null
}
```

- `widgets: null` selects the default set. `widgets: []` saves an intentionally empty dashboard.
  Supply up to 100 personal widgets with unique IDs. Each requires `id`, `kind` (`metric`, `bar`,
  `donut`, `table` or `line`), a nonblank `title` of up to 200 characters, `entity`, `metric`,
  `groupBy` (up to 120 characters each) and a nonblank `thql` query of up to 2,000 characters.
- `settings` accepts up to 100 entries. Each requires a nonblank title of up to 120 characters,
  a THQL filter of up to 4,000 characters (empty for no filter), an `options` map of up to 32
  string values of up to 256 characters each, and a `columns` array of up to 64 distinct keys.
  Widget IDs, setting and option keys, and column names start with an ASCII letter or digit.
  They can include letters, digits, underscores, dots, colons and hyphens, up to 120 characters
  in total. The names `constructor` and `prototype` are reserved.
- A successful PUT returns HTTP 200 with the full preferences and increments `revision` by one.
  A stale revision returns HTTP 409. Fetch the latest version and reconcile the edits before
  submitting again. Import any legacy browser data only at revision zero and only for the same
  user and project. A later revision takes precedence even if the saved list is empty.
- Invalid preferences or query parameters return HTTP 400. A body larger than 1 MiB returns 413.
  Missing or invalid sessions return 401, insufficient project access returns 403, and an
  unknown project returns 404. If preference storage fails, the server returns 500 with a
  redacted error. Keep any unsaved changes until the latest revision is available.

## Manual cases and automated runs

`POST /api/v1/test-cases` takes `projectId` and a nonblank `name`. It returns a manual draft with a
server-assigned ID. Both POST and PATCH support `workflowStatus`, `description`, `scenario`,
`expectedResult`, `members`, `tags`, `precondition`, `manualSteps` and `automationIds`. Writes require
project test case write access. A project-scoped list exposes the current caller's `canWrite` flag.
Pass `?projectId=…` on PATCH to ensure that the case belongs to the selected project.
Include `expectedUpdatedAt` from the last read (`testCase.updatedAt`). HTTP 409 means the case
changed in the meantime. Read it again and reconcile the edits before retrying.
If another project has already stored metadata with the same automation identity, that identity
is read-only in this project (`canEdit: false`). Its local results can still be linked to a manual case.

`manualSteps` is an ordered array of `{action, expected}` string pairs. Saving steps also updates
`scenario` with the actions joined by newlines. Sending `scenario` alone clears the structured
steps for compatibility with text-only clients.

Use `GET /api/v1/test-cases?projectId=…&view=automation-targets&q=…` to select an existing
automated case. Send up to 50 distinct IDs from the same project in `automationIds`. The first
ID is primary. Providing the array replaces the links and takes precedence over the older
single-link field `automationId`. To unlink all targets send `{"automationIds":[]}`.

A manual case retains its own ID and metadata. Its summary and history aggregate linked results.
The detail response includes the available primary target in `automation`, the ordered target
summaries in `automations` and reverse links on automated cases in `linkedCases`. Use `launchId`
and `resultUuid` to open the exact attempt. Without results a case has `totalResults: 0`,
`lastStatus: "unknown"` and an empty history.

Use `view=current` for current cases or `view=manual` and `view=automated` to split them by the
absence or presence of results. `view=archived` includes both archived and deprecated cases.
These catalog views return compact metadata. Read the case detail for descriptions, instructions,
expected results and history versions. Cases with authored metadata survive removal of their last launch.
Omitting `view` includes every status unless you supply `thql`, which defaults to current cases.
The list applies `thql` together with `q` and other filters before pagination. Use `view=archived`
to search the archive. Archive with `{"workflowStatus":"archived"}` and restore by
setting `workflowStatus` to the stored `previousWorkflowStatus` (`draft` or `active`). Neither
operation removes launches or results. Fields explicitly
edited on an imported case are retained when later launches close.

### Automation coverage

Use `GET /api/v1/projects/{projectId}/automation-coverage` with `test-cases:read` to see which
manual cases have automated tests. The response counts each active or draft case once, including
cases with multiple automation links. Coverage depends on saved links and is independent of test
results. The catalog views above answer a different question about executed results.

Use `thql` (1–4,000 characters) to scope the entire report. For example,
`GET /api/v1/projects/{projectId}/automation-coverage?days=30&thql=priority%20%3D%20%22high%22&filter=unlinked&sort=section&order=asc&limit=20`
returns totals and history for all high-priority cases and lists up to 20 without links, ordered
by section. The API evaluates `priority = "high"` against each day's case revisions. A case
promoted to high priority today enters the report today.

Supported THQL fields include `id` (`testCaseId`), `projectId`, `name`, `allureId`, `suite`,
`layer`, `owner`, `member` (`members`), `tag` (`tags`), `testKey`, `issue` (`defect`), `link`,
`workflow` (`workflowStatus`), `caseType`, `priority`, `section`, `folder` (including descendants),
`type`, `assignee`, `template`, `references`, `automationType`, `automationStatus`, `automationId`
(any saved link), `linked` (boolean) and `customFields["key"]`. Unsupported fields such as
`status`, `automated`, `muted` and `search`, malformed queries and invalid comparisons return HTTP 400.

Use `filter=unlinked`, `linked` or `all` (default) to narrow the list. The case-insensitive
search `q` matches a case name, case ID or linked automated test ID and accepts up to 2,048
characters. Both parameters affect only `items` and `page`.

The API sorts the list before pagination. Use `sort=name` (default), `id`, `priority`, `section`,
`assignee` or `automationCount` (number of linked tests), with `order=asc` (default) or `desc`.
Priorities ascend from low through medium and high to critical. Empty values come last.
Ties use ascending name and then ID.
`limit` defaults to 100 and accepts 1–500. Start at `offset=0` and add `page.returned` to
`page.offset` while `page.hasMore` is true.

- `total`, `linked` and `unlinked` count all cases in the THQL selection or the whole project
  when `thql` is omitted. Coverage is `linked / total` when `total` is positive. For an empty
  selection the rate is undefined.
- `items` contains matching cases with `id`, `name`, `automationIds` and optional `section`,
  `priority` and `assignee`. The filtered count is `page.total`.
- `series` contains `date`, `total` and `linked` for 7, 30 (default) or 90 UTC days, oldest first.
  Past points use case revisions at the end of the day. Today's point uses current links.
  If `historyPartial` is true, check `partial: true` on individual days before comparing rates.
  Those dates lack enough revisions to reconstruct every case.

The same report is available through
[`testhistory.automation-coverage.get`](tms-mcp.md#динамика-автоматизации).

### Case properties

POST and PATCH accept an optional `caseProperties` object. All keys are optional. PATCH replaces
the entire object when supplied. Omit it to preserve the saved values or send `{"caseProperties":{}}`
to clear them. POST and PATCH return the saved properties on the record. Lists and details return
them under `testCase.caseProperties`, including in compact views. Cases without properties omit
the object. List parameters `q` and `search` also match the section, assignee and references.

| Key                      | Accepted values                                                  |
| ------------------------ | ---------------------------------------------------------------- |
| `section`, `assignee`    | Nonblank string of up to 200 characters                          |
| `template`               | `steps`, `text`, `checklist`                                     |
| `type`, `automationType` | Nonblank string of up to 100 characters                          |
| `priority`               | `low`, `medium`, `high`, `critical`                              |
| `estimate`               | Nonblank string of up to 60 characters                           |
| `references`             | Up to 50 nonblank strings of up to 1000 characters each          |
| `automationStatus`       | `evaluate`, `planned`, `in_progress`, `automated`, `not_planned` |

These properties belong to one case and survive imports and archiving. Assigning a case leaves
`members` unchanged. The automation type and status have no effect on `automationId` or run history.

### Case files and custom fields

POST and PATCH accept `customFields`, a map of up to 100 string values. Keys may contain up to
120 characters and values up to 5000. Sending the map replaces it. Use `{}` to remove every field.

Use `caseFiles` to send the entire ordered attachment set. New files have `name`, `mediaType` and
`base64` fields. On PATCH, reference existing files by `id`. For both new and retained files include
`stepIndex` for step attachments. It is the zero-based position in the submitted `manualSteps`.
Omit the index to attach the file to the case itself. If a step with files changes, moves or
disappears, include the full file list with updated indices. Omitting `caseFiles` otherwise keeps
the existing files. An empty array removes them all.

```json
{
  "customFields": { "Browser": "Chrome" },
  "manualSteps": [{ "action": "Open the greeting", "expected": "Hello" }],
  "caseFiles": [
    { "name": "sample.txt", "mediaType": "text/plain", "base64": "SGVsbG8=", "stepIndex": 0 }
  ]
}
```

Attach up to 10 files per case. Each file must contain 1 byte to 5 MiB of data, with up to 10 MiB
combined. Use plain file names of up to 255 characters without paths, media types without
parameters, and canonical Base64 without a data URL prefix. The JSON body limit is 16 MiB.

Case details include a top-level `caseFiles` array of `{id, name, mediaType, size, stepIndex?}`. To download a
file, request `GET /api/v1/test-cases/{testCaseId}/files/{fileId}?projectId=…` with case read access.
Archiving a case preserves its files. Linked cases and automated results have independent attachments.

### Library and edit history

Use `GET` and `POST /api/v1/projects/{projectId}/case-library` for reusable steps and templates.
A manually created `step` contains one action and expectation. A TestRail `step` can contain
an entire shared group. A `template` can include several steps and metadata.
Use `PATCH /api/v1/projects/{projectId}/case-library/{itemId}` to edit or archive an item.
Inserting an item copies the content into the editor. Later library updates leave existing cases intact.

`GET /api/v1/projects/{projectId}/test-cases/{testCaseId}/revisions` lists saved revisions.
Append `/{revisionId}` to read a snapshot for comparison. File references preserve metadata
without retaining copies of deleted bytes. The separate `/api/v1/test-cases/{testCaseId}/history`
endpoint returns automation attempts.

### TestRail project migration

Start a [background migration](testrail.md#переезд-проекта) with `POST /api/v1/projects/{projectId}/integrations/testrail/jobs`.
All job and archive operations require `settings:write` and `test-cases:write`. The paths below are relative to the project's `integrations/testrail` endpoint.

1. Send `deployment`, `baseUrl`, `email`, `apiKey`, `sourceProjectId` and `mode: "preview"`. The optional `stages` list defaults to `cases`, `authoring`, `runs`, `details` and `extras` in that order. HTTP 202 returns an accepted job in `job`. Record `job.id`.
2. Read `GET /jobs/{jobId}` while `job.status` is `running`. Check `job.reports`, `job.log` and `job.omitted` before proceeding. After a lost response, use `GET /jobs` to locate the job among the latest 20 summaries before submitting another request.
3. After confirmation, send a new `POST /jobs` with the connection and `mode: "apply"`. The optional `previousJobId` checks the source and limits the new job to stages selected previously. It does not supply credentials. Both `completed` and `partial` remove the encrypted connection.
4. Send `{}` to `POST /jobs/{jobId}/pause`. Wait for `paused` if `pauseRequested` is set. To continue a `paused` or `failed` job, send `{}` to `POST /jobs/{jobId}/resume` unless `job.needsConnection` is true. In that case send the four connection fields for the original installation.
5. Use `GET /archive` with optional `sourceId`, `kind` and `ownerId` filters to browse and `GET /archive/{assetId}/file` to download.

Running jobs automatically resume after restart with an [encrypted connection](operations.md#testrail-background-imports-and-recovery).
File and PostgreSQL deployments require a stable `TESTHISTORY_INTEGRATION_MASTER_KEY` of at least 32 random characters.
HTTP 503 with `encryption_required` means encryption has not been configured. Manually paused jobs stay paused.

#### Existing batch clients

Use `POST /api/v1/projects/{projectId}/integrations/testrail/import-project` for client-driven pagination.
Both modes require `settings:write` and `test-cases:write`. Supply `deployment`, `baseUrl`, `email`, `apiKey`,
`sourceProjectId` and `mode`. The optional `stages` array selects one or more distinct groups from
`cases`, `authoring`, `runs` and `details`. The default includes all four. Keep the request body and credentials out of logs.

1. Start with `mode: "preview"` and omit `continuation`. Preview uses projected cases and runs to resolve dependent records without writing project data.
2. Each response contains `stage`, the stage's batch `report` and an optional `continuation`. When present, send that single-use value with the same request to fetch the next batch. Follow only the top-level `continuation`, including at stage boundaries. The API runs `cases`, `authoring`, `runs` and `details` in order. Aggregate reports by stage until the response omits `continuation`.
3. Review issues and confirm once. Start a fresh sequence with `mode: "apply"` and no `continuation`. The API reads TestRail again. Changes are saved incrementally and survive interruption.

Keep the same actor, destination project, source connection, source project, stage selection and mode throughout each sequence.
Route consecutive requests to the same API process within ten minutes. An expired, reused or mismatched
continuation returns HTTP 409. Restart from preview after interruption. Existing source IDs prevent duplicates.

To resume, start a new sequence including the interrupted stage and selected subsequent stages.
Previously imported dependencies remain available. The separate `import-cases`, `import-authoring`, `import-runs` and `import-details`
endpoints retain their own pagination contracts.

### TestRail case fields, templates and shared steps

To refresh only these links, call `POST /api/v1/projects/{projectId}/integrations/testrail/import-authoring`
with the same Cloud or Server connection and `sourceProjectId`. Both `preview` and `apply` require
`settings:write` and `test-cases:write`. Start each mode at `offset: 0` and pass `report.nextOffset`
and `report.nextCursor` as `offset` and `cursor` while more batches remain. The default and maximum
batch size is 100 cases. The first batch counts catalog changes. Each batch reports case updates,
missing cases and conflicts. The importer only links cases previously imported from that source.

`GET /api/v1/projects/{projectId}/integrations/testrail/fields` returns the project's saved case field
definitions in `items` with `test-cases:read` access. It requires no TestRail credentials. Each
definition carries the source project and field IDs, type, label and system name. When present,
`key` identifies the entry in the case's `customFields`, and `templateIds` restricts the applicable
source templates. See [field values and link conflicts](testrail.md#пользовательские-поля-шаблоны-и-общие-шаги).

## Test runs and milestones

Select cases before pagination with `GET /api/v1/test-cases?projectId=…&thql=…`. To preview a plan, send
`{ "selector": { "thql": "totalResults = 0" } }` to `POST /api/v1/projects/{projectId}/test-plans/preview`.
The same selector works on plans and runs. Send exactly one of `testPlanId`, `selector`, `suiteId` and `baselineId` when creating a run.
Omit unused selector fields. Empty arrays, blank conditions and unknown selector keys are invalid.
Each run records the selected IDs, titles and automation links. The manual verdict belongs to one
case in one run. Reopen a closed run with a separate PATCH before grading a case.

See [test runs and milestones](test-runs.md) for the UI, API examples and scope rules.
See [TestRail analysis and import](testrail.md) for repeatable imports of cases, plans, runs, results, milestones, project identities and evidence, plus configuration groups, frozen cases and manual history.
See [TMS tools](tms-mcp.md) for MCP configuration.

## Endpoint Catalog

The catalog below is generated from the committed OpenAPI tags and should stay in sync with
`docs/openapi/openapi.yaml`.

Regenerate it with `npm run api:docs:catalog` after changing paths, tags, or operation IDs.

### analytics

- `GET /api/v1/analytics/results` - `listAnalyticsResults`
- `POST /api/v1/analytics/run` - `runAnalytics`
- `GET /api/v1/projects/{projectId}/analytics/stability` - `getProjectStability`

### artifacts

- `GET /api/v1/artifacts` - `listArtifacts`
- `GET /api/v1/artifacts/{artifactId}/content` - `getArtifactContent`
- `HEAD /api/v1/artifacts/{artifactId}/content` - `headArtifactContent`
- `GET /api/v1/artifacts/{artifactId}/playback` - `playArtifactVideo`
- `HEAD /api/v1/artifacts/{artifactId}/playback` - `headArtifactPlayback`
- `POST /api/v1/artifacts/{artifactId}/playback` - `openArtifactPlayback`
- `GET /api/v1/artifacts/{artifactId}/preview` - `getArtifactTextPreview`
- `POST /api/v1/artifacts/retention/execute` - `executeArtifactRetentionCleanup`
- `POST /api/v1/artifacts/retention/preview` - `previewArtifactRetention`
- `GET /api/v1/artifacts/upload-policy` - `getArtifactUploadPolicy`
- `GET /api/v1/launches/{launchId}/attachment-previews/retention/dry-run/schedule` - `readAttachmentPreviewRetentionDryRunScheduleDescriptors`
- `GET /api/v1/launches/{launchId}/attachment-previews/retention/preview` - `previewAttachmentPreviewRetention`

### auth

- `POST /api/v1/auth/login` - `loginUser`
- `GET /api/v1/auth/me` - `getCurrentUser`
- `PATCH /api/v1/auth/me` - `updateProfileName`
- `POST /api/v1/auth/password` - `changeOwnPassword`
- `POST /api/v1/auth/register` - `registerUser`
- `DELETE /api/v1/auth/sessions` - `revokeMySessions`
- `GET /api/v1/auth/sessions` - `listMySessions`
- `DELETE /api/v1/auth/sessions/{sessionId}` - `revokeMySession`
- `GET /api/v1/auth/tokens` - `listPersonalApiTokens`
- `POST /api/v1/auth/tokens` - `createPersonalApiToken`
- `DELETE /api/v1/auth/tokens/{tokenId}` - `revokePersonalApiToken`
- `GET /api/v1/auth/users` - `listOtherActiveUsers`
- `POST /api/v1/auth/users/{userId}/password` - `resetUserPassword`

### automation-jobs

- `GET /api/v1/projects/{projectId}/automation-jobs` - `listAutomationJobs`
- `POST /api/v1/projects/{projectId}/automation-jobs` - `createAutomationJob`
- `PATCH /api/v1/projects/{projectId}/automation-jobs/{jobId}` - `updateAutomationJob`

### dashboards

- `GET /api/v1/dashboards` - `listDashboards`
- `POST /api/v1/dashboards` - `createDashboard`
- `DELETE /api/v1/dashboards/{dashboardId}` - `deleteDashboard`
- `GET /api/v1/dashboards/{dashboardId}` - `getDashboard`
- `PATCH /api/v1/dashboards/{dashboardId}` - `updateDashboard`
- `GET /api/v1/dashboards/{dashboardId}/widgets` - `listDashboardWidgets`
- `POST /api/v1/dashboards/{dashboardId}/widgets` - `createDashboardWidget`
- `DELETE /api/v1/dashboards/{dashboardId}/widgets/{widgetId}` - `deleteDashboardWidget`
- `PATCH /api/v1/dashboards/{dashboardId}/widgets/{widgetId}` - `updateDashboardWidget`
- `POST /api/v1/launches/{launchId}/dashboard/aggregate` - `aggregateLaunchDashboard`
- `GET /api/v1/projects/{projectId}/dashboard-preferences` - `getDashboardPreferences`
- `PUT /api/v1/projects/{projectId}/dashboard-preferences` - `updateDashboardPreferences`

### defects

- `GET /api/v1/defects` - `listDefects`
- `POST /api/v1/launches/{launchId}/results/{resultUuid}/quarantine` - `quarantineLaunchResult`
- `DELETE /api/v1/projects/{projectId}/defect-mutes/{muteId}` - `removeDefectMute`
- `GET /api/v1/projects/{projectId}/defect-mutes/projection` - `getDefectMuteProjection`
- `GET /api/v1/projects/{projectId}/defect-mutes/projection/replay/invariants` - `getDefectMuteReplayInvariantEvidence`
- `GET /api/v1/projects/{projectId}/defect-mutes/projection/replay/invariants/materialized` - `getDefectMuteReplayInvariantMaterializedRead`
- `DELETE /api/v1/projects/{projectId}/defects/{defectId}` - `archiveDefect`
- `DELETE /api/v1/projects/{projectId}/defects/{defectId}/results/{resultUuid}` - `unlinkDefectResult`

### integrations

- `POST /api/v1/integrations/deliveries/dispatch` - `dispatchIntegrationDeliveries`
- `GET /api/v1/projects/{projectId}/integration-deliveries` - `listIntegrationDeliveries`
- `DELETE /api/v1/projects/{projectId}/integrations/{kind}/{integrationId}` - `deleteOutboundIntegration`
- `PATCH /api/v1/projects/{projectId}/integrations/{kind}/{integrationId}` - `updateOutboundIntegration`
- `GET /api/v1/projects/{projectId}/integrations/ci` - `listCiIntegrations`
- `POST /api/v1/projects/{projectId}/integrations/ci` - `createCiIntegration`
- `GET /api/v1/projects/{projectId}/integrations/issue-trackers` - `listIssueTrackerIntegrations`
- `POST /api/v1/projects/{projectId}/integrations/issue-trackers` - `createIssueTrackerIntegration`
- `GET /api/v1/projects/{projectId}/integrations/notifications` - `listNotificationIntegrations`
- `POST /api/v1/projects/{projectId}/integrations/notifications` - `createNotificationIntegration`
- `POST /api/v1/projects/{projectId}/integrations/testrail/analyze` - `analyzeTestRail`
- `GET /api/v1/projects/{projectId}/integrations/testrail/archive` - `listTestRailAssets`
- `GET /api/v1/projects/{projectId}/integrations/testrail/archive/{assetId}/file` - `downloadTestRailAsset`
- `GET /api/v1/projects/{projectId}/integrations/testrail/fields` - `listTestRailFields`
- `POST /api/v1/projects/{projectId}/integrations/testrail/import-authoring` - `importTestRailAuthoring`
- `POST /api/v1/projects/{projectId}/integrations/testrail/import-cases` - `importTestRailCases`
- `POST /api/v1/projects/{projectId}/integrations/testrail/import-details` - `importTestRailDetails`
- `POST /api/v1/projects/{projectId}/integrations/testrail/import-project` - `importTestRailProject`
- `POST /api/v1/projects/{projectId}/integrations/testrail/import-runs` - `importTestRailRuns`
- `GET /api/v1/projects/{projectId}/integrations/testrail/jobs` - `listTestRailJobs`
- `POST /api/v1/projects/{projectId}/integrations/testrail/jobs` - `startTestRailJob`
- `GET /api/v1/projects/{projectId}/integrations/testrail/jobs/{jobId}` - `getTestRailJob`
- `POST /api/v1/projects/{projectId}/integrations/testrail/jobs/{jobId}/pause` - `pauseTestRailJob`
- `POST /api/v1/projects/{projectId}/integrations/testrail/jobs/{jobId}/resume` - `resumeTestRailJob`
- `GET /api/v1/projects/{projectId}/integrations/testrail/users` - `listTestRailUsers`
- `POST /api/v1/projects/{projectId}/issues` - `createExternalIssue`
- `POST /api/v1/webhooks/ci/{integrationId}` - `receiveCiWebhook`

### launches

- `DELETE /api/v1/launches/{launchId}` - `deleteLaunch`
- `GET /api/v1/launches/{launchId}` - `getLaunch`
- `POST /api/v1/launches/{launchId}/archive` - `archiveLaunch`
- `GET /api/v1/launches/{launchId}/charts/duration` - `getLaunchDurationChart`
- `POST /api/v1/launches/{launchId}/close` - `closeLaunch`
- `GET /api/v1/launches/{launchId}/errors/summary` - `getLaunchErrorSummary`
- `GET /api/v1/launches/{launchId}/linked-issues` - `listLaunchLinkedIssues`
- `GET /api/v1/launches/{launchId}/results` - `listLaunchResults`
- `GET /api/v1/launches/{launchId}/results/{resultUuid}` - `getLaunchResultDetails`
- `GET /api/v1/projects/{projectId}/launches` - `listProjectLaunches`
- `POST /api/v1/projects/{projectId}/launches` - `createLaunch`
- `GET /api/v1/projects/{projectId}/launches/compare` - `compareProjectLaunches`
- `GET /api/v1/projects/{projectId}/launches/compare/matrix` - `compareProjectLaunchMatrix`

### mcp

- `GET /api/v1/mcp/manifest` - `getMcpManifest`

### milestones

- `GET /api/v1/projects/{projectId}/milestones` - `listMilestones`
- `POST /api/v1/projects/{projectId}/milestones` - `createMilestone`
- `PATCH /api/v1/projects/{projectId}/milestones/{milestoneId}` - `updateMilestone`

### projects

- `GET /api/v1/projects` - `listProjects`
- `POST /api/v1/projects` - `createProject`
- `POST /api/v1/projects/{projectId}/operations/deliveries/{deliveryId}/retry` - `retryNotificationDelivery`
- `GET /api/v1/projects/{projectId}/operations/jobs` - `listOperationJobs`
- `GET /api/v1/projects/{projectId}/settings/access` - `getProjectAccessSettings`
- `PATCH /api/v1/projects/{projectId}/settings/access` - `updateProjectAccessSettings`
- `POST /api/v1/projects/{projectId}/settings/access/tokens` - `createProjectApiToken`
- `DELETE /api/v1/projects/{projectId}/settings/access/tokens/{tokenId}` - `revokeProjectApiToken`
- `GET /api/v1/projects/{projectId}/settings/artifacts` - `getProjectArtifactSettings`
- `PATCH /api/v1/projects/{projectId}/settings/artifacts` - `updateProjectArtifactSettings`

### quality-gates

- `GET /api/v1/launches/{launchId}/quality-gate` - `getLaunchQualityGate`
- `POST /api/v1/launches/{launchId}/quality-gate` - `evaluateLaunchQualityGate`

### query

- `POST /api/v1/query/preview` - `previewQuery`
- `POST /api/v1/query/validate` - `validateQuery`
- `GET /api/v1/thql/filters` - `listThqlFilters`
- `POST /api/v1/thql/filters` - `createThqlFilter`
- `DELETE /api/v1/thql/filters/{filterId}` - `deleteThqlFilter`

### security

- `GET /api/scim/v2/projects/{projectId}/Users` - `listProjectScimUsers`
- `POST /api/scim/v2/projects/{projectId}/Users` - `provisionProjectScimUser`
- `DELETE /api/scim/v2/projects/{projectId}/Users/{userId}` - `disableProjectScimUser`
- `PATCH /api/scim/v2/projects/{projectId}/Users/{userId}` - `patchProjectScimUser`
- `GET /api/v1/projects/{projectId}/enterprise-access` - `getProjectEnterpriseAccess`
- `POST /api/v1/projects/{projectId}/enterprise-access/oidc` - `createProjectOidcProvider`
- `DELETE /api/v1/projects/{projectId}/enterprise-access/oidc/{providerId}` - `deleteProjectOidcProvider`
- `PATCH /api/v1/projects/{projectId}/enterprise-access/oidc/{providerId}` - `updateProjectOidcProvider`
- `POST /api/v1/projects/{projectId}/enterprise-access/oidc/{providerId}/discover` - `discoverProjectOidcProvider`
- `POST /api/v1/projects/{projectId}/enterprise-access/scim/token` - `rotateProjectScimToken`
- `GET /api/v1/projects/{projectId}/security/audit/export/lifecycle/replay/invariants` - `readSecurityAuditExportLifecycleReplayInvariants`
- `GET /api/v1/projects/{projectId}/security/audit/export/lifecycle/replay/invariants/materialized` - `readSecurityAuditExportLifecycleReplayInvariantMaterialized`
- `GET /api/v1/security/audit` - `listSecurityAuditEvents`
- `POST /api/v1/security/audit/export/evaluate` - `evaluateSecurityAuditExportPolicy`

### system

- `GET /api/v1/capabilities` - `getCapabilities`
- `GET /api/v1/operations/backups` - `listOperationsBackups`
- `POST /api/v1/operations/backups` - `startOperationsBackup`
- `DELETE /api/v1/operations/backups/{backupId}` - `deleteOperationsBackup`
- `GET /api/v1/operations/backups/{backupId}/download` - `downloadOperationsBackup`
- `POST /api/v1/operations/backups/{backupId}/download` - `prepareOperationsBackupDownload`
- `POST /api/v1/operations/backups/{backupId}/verify` - `verifySelectedOperationsBackup`
- `POST /api/v1/operations/backups/cron/preview` - `previewOperationsBackupCron`
- `PUT /api/v1/operations/backups/schedule` - `updateOperationsBackupSchedule`
- `POST /api/v1/operations/backups/verify` - `verifyOperationsBackup`
- `GET /api/v1/operations/metrics` - `getOperationsMetrics`
- `POST /api/v1/operations/retention/apply` - `applyOperationsCleanup`
- `POST /api/v1/operations/retention/preview` - `previewOperationsCleanup`
- `GET /api/v1/operations/retention/status` - `getOperationsCleanupStatus`
- `GET /docs` - `getSwaggerUi`
- `GET /docs/json` - `getRuntimeOpenApiJson`
- `GET /health` - `getHealth`

### test-cases

- `GET /api/v1/projects/{projectId}/automation-coverage` - `getAutomationCoverage`
- `GET /api/v1/projects/{projectId}/case-library` - `listCaseLibrary`
- `POST /api/v1/projects/{projectId}/case-library` - `createCaseLibraryItem`
- `PATCH /api/v1/projects/{projectId}/case-library/{itemId}` - `updateCaseLibraryItem`
- `GET /api/v1/projects/{projectId}/test-cases/{testCaseId}/revisions` - `listTestCaseRevisions`
- `GET /api/v1/projects/{projectId}/test-cases/{testCaseId}/revisions/{revisionId}` - `getTestCaseRevision`
- `GET /api/v1/test-cases` - `listTestCases`
- `POST /api/v1/test-cases` - `createTestCase`
- `GET /api/v1/test-cases/{testCaseId}` - `getTestCase`
- `PATCH /api/v1/test-cases/{testCaseId}` - `updateTestCaseMetadata`
- `GET /api/v1/test-cases/{testCaseId}/files/{fileId}` - `downloadTestCaseFile`
- `GET /api/v1/test-cases/{testCaseId}/history` - `getTestCaseHistory`
- `GET /api/v1/test-cases/{testCaseId}/history/compare` - `compareTestCaseHistory`
- `GET /api/v1/test-cases/{testCaseId}/history/compare/permission-audit` - `readTestCaseHistoryComparePermissionAudit`
- `GET /api/v1/test-cases/{testCaseId}/history/compare/permission-audit/replay/invariants` - `readTestCaseHistoryComparePermissionAuditReplayInvariants`
- `GET /api/v1/test-cases/{testCaseId}/history/compare/permission-audit/replay/invariants/persisted` - `readTestCaseHistoryComparePermissionAuditReplayInvariantPersisted`

### test-plans

- `GET /api/v1/projects/{projectId}/test-plans` - `listTestPlans`
- `POST /api/v1/projects/{projectId}/test-plans` - `createTestPlan`
- `DELETE /api/v1/projects/{projectId}/test-plans/{planId}` - `archiveTestPlan`
- `GET /api/v1/projects/{projectId}/test-plans/{planId}` - `getTestPlan`
- `PATCH /api/v1/projects/{projectId}/test-plans/{planId}` - `updateTestPlan`
- `POST /api/v1/projects/{projectId}/test-plans/preview` - `previewTestPlan`

### test-runs

- `GET /api/v1/projects/{projectId}/configuration-groups` - `listConfigurationGroups`
- `POST /api/v1/projects/{projectId}/configuration-groups` - `createConfigurationGroup`
- `GET /api/v1/projects/{projectId}/suite-baselines` - `listSuiteBaselines`
- `POST /api/v1/projects/{projectId}/suite-baselines` - `createSuiteBaseline`
- `GET /api/v1/projects/{projectId}/suite-baselines/{baselineId}` - `getSuiteBaseline`
- `GET /api/v1/projects/{projectId}/test-runs` - `listTestRuns`
- `POST /api/v1/projects/{projectId}/test-runs` - `createTestRun`
- `GET /api/v1/projects/{projectId}/test-runs/{runId}` - `getTestRun`
- `PATCH /api/v1/projects/{projectId}/test-runs/{runId}` - `updateTestRun`
- `GET /api/v1/projects/{projectId}/test-runs/{runId}/result-files/{fileId}` - `getManualResultFile`
- `GET /api/v1/projects/{projectId}/test-runs/{runId}/results` - `listManualResults`
- `GET /api/v1/projects/{projectId}/test-suites` - `listTestSuites`
- `POST /api/v1/projects/{projectId}/test-suites` - `createTestSuite`

### uploads

- `POST /api/allurectl/upload` - `uploadAllureCtlCompatibleBatch`
- `POST /api/rs/import/{projectId}` - `importAllureCtlCompatibleProjectFiles`
- `POST /api/rs/launch` - `createAllureCtlCompatibleLaunch`
- `POST /api/rs/launch/{launchId}/close` - `closeAllureCtlCompatibleLaunch`
- `POST /api/rs/session` - `createAllureCtlCompatibleSession`
- `GET /api/rs/session/{sessionId}` - `getAllureCtlCompatibleSession`
- `POST /api/rs/session/{sessionId}/close` - `closeAllureCtlCompatibleSession`
- `POST /api/rs/session/{sessionId}/file` - `uploadAllureCtlCompatibleSessionFile`
- `GET /api/v1/ingestion/readiness` - `getEnterpriseIngestionReadiness`
- `GET /api/v1/launches/{launchId}/archive/diagnostics/replay` - `listArchiveDiagnosticReplaySummaries`
- `GET /api/v1/launches/{launchId}/ingestion/status` - `getLaunchIngestionStatus`
- `POST /api/v1/launches/{launchId}/results/json` - `uploadAllureJsonBatch`
- `POST /api/v1/launches/{launchId}/uploads/archive` - `intakeAllureArchiveManifest`
- `GET /api/v1/launches/{launchId}/uploads/archive/status` - `listArchiveUploadStatuses`
- `POST /api/v1/launches/{launchId}/uploads/chunked` - `createChunkedUploadSession`
- `GET /api/v1/projects/{projectId}/archive/diagnostics/replay/fixtures` - `listArchiveDiagnosticReplayFixtureContracts`
- `GET /api/v1/projects/{projectId}/archive/diagnostics/replay/fixtures/materialized` - `listArchiveDiagnosticReplayMaterializedFixtureReads`
- `GET /api/v1/uploads/{uploadId}` - `getUploadJob`
- `POST /api/v1/uploads/{uploadId}/abort` - `abortChunkedUpload`
- `GET /api/v1/uploads/{uploadId}/archive/status` - `getArchiveUploadStatus`
- `PUT /api/v1/uploads/{uploadId}/chunks/{index}` - `uploadChunk`
- `POST /api/v1/uploads/{uploadId}/complete` - `completeChunkedUpload`
- `POST /api/v1/uploads/{uploadId}/process` - `processQueuedChunkedUploadJob`
- `GET /api/v1/uploads/{uploadId}/session` - `getUploadSession`
- `GET /api/v1/uploads/{uploadId}/status` - `getUploadIngestionStatus`
- `GET /api/v1/uploads/jobs` - `listUploadJobsForWorkerPolling`
- `POST /api/v1/uploads/jobs/claim` - `claimUploadJobsForWorker`
