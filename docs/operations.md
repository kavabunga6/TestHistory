# Operations Runbook

This runbook captures the first production operations foundation for TestHistory. It is intentionally conservative: all Kubernetes examples use placeholder images, placeholder secrets, and private dependency endpoints.

## Operations in the application

**Operations → Job history** (`#operations`) shows recent uploads, CI, TestRail and outgoing
delivery work for the selected project. Filter by type or state and open an item for its
progress, related destination and a redacted JSON log. Use the original build checkpoint
for interrupted uploads. Resume a paused TestRail job with its stored connection or open
the integration to renew credentials. Managers can request one retry of a terminal failed
notification after reviewing its state. The API checks its current revision. A downstream
endpoint might already have handled a delivery whose acknowledgement was lost.

In **Analytics → Stability** (`#analytics/stability`), search by test, branch or owner and
filter the deviations by signal. Tab to a test name to reveal the full name, branch and
owner list. Press Enter to open the result. Expand the explanation below the table for
the comparison rules.

A launch close persists its notifications and audit entries together with the closed launch.
For opt-in stability alerts, subscribe a project notification integration to
`test-stability.regression` and set `stabilityOwner`. Only matching owners receive a summary
of affected tests and up to 20 result IDs. The report uses the latest result's `owner`
and `member` labels for the specific variant, plus people explicitly assigned to the case.
An owner copied from a different branch or parameter set does not receive the alert.
Delivery requires an enabled outbound provider and a dispatcher. Test the endpoint
separately before enabling it.

**Operations → Server & backups** (`#operations/server`) requires an administrator session.
Use it to check process CPU, memory, queue age, storage, ingress and assembly pressure,
persistence errors, the [encrypted backup schedule](backup-recovery.md) and
[backup history](backup-recovery.md#manage-saved-backups). Metrics describe
the responding API process. Read container limits and host storage from the host monitor.
The **Backups** card lets an administrator set a server-wide schedule, choose how long to
keep automatic copies, download or delete individual archives and run **Test restore** on
any completed copy. Configure
the key and volume on one API instance first. Leave retention empty to keep all copies.
The attachment cleanup page has its own confirmation and retention rules.

Keep the temporary upload directory (`TESTHISTORY_UPLOAD_SPOOL_DIR`, default system temp)
private and writable. Large attachment processing checks for free scratch space before
staging. Allow at least three times the session size plus 1 MiB and space for concurrent work.
Use a private local volume for scratch space and the system temporary directory. Avoid
sharing those volumes between containers with different PID namespaces. Cleanup normally
runs on completion. On startup and every 30 minutes the API checks marked scratch directories
for interrupted uploads and recovery drills. It only removes identified directories on the
same host, after at least ten minutes, when the recorded process is gone or its own PID
was reused after a restart. Missing markers and unknown owners require manual inspection.

After a handled S3 upload failure, the API requests cancellation for that upload ID.
A transient connection or service error allows one more cancellation request within a
shared 15-second deadline. The original failure is preserved. The server page shows
the number of retried and unconfirmed cancellations since startup. These counters do
not measure current bucket contents. If any cancellation was unconfirmed, check the
bucket for incomplete uploads. A killed process cannot send the abort request.
Configure a lifecycle rule limited to the deployment prefix
on the bucket. For example, merge this entry into its existing lifecycle rules after
replacing the prefix and choosing an interval longer than the longest expected upload.

```json
{
  "ID": "testhistory-incomplete-uploads",
  "Status": "Enabled",
  "Filter": { "Prefix": "testhistory/" },
  "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 7 }
}
```

**Operations → Attachment cleanup** (`#operations/storage`) estimates reclaimable attachment bytes.
Configure new text compression and cleanup windows under **Project settings → Storage**.
The [retention rules](api.md#project-settings-api) combine general and per-type periods with
the original attachment expiry, grace period and optional minimum age. Active launches,
pending work, shared or unmatched files and failed, flaky or quarantined diagnostics
are protected. The binary deletion setting must allow removal of non-text files.
Select the protected count in any row to see the reasons. You can compare several rows
at once. The estimate shows the space freed by the selected batch. When more files are
eligible, the plan also shows the full eligible count and size. If a status check fails,
the confirmation dialog keeps deletion disabled until a check succeeds. A successful
status check does not submit the plan.
Review the selected project and category before confirming. Each application covers up to
500 oldest candidates and requires a fresh preview (15 minutes, same administrator and API
process). Confirm within this window. The UI starts the check in the background. Reopen
Storage to see the running check or the latest result on this API instance. Status is kept in
memory. After a restart or an uncertain response, recalculate before issuing a new command.
The server reruns the latest scheduled or manual recovery check, verifies the selected
files and checks permissions and the plan again before detaching metadata. A changed plan
requires a new preview. Persistent cleanup work can outlive the request. Recheck storage
after processing. The old retention execution route supports previews on durable stores.
No timer automatically applies a deletion policy.

## Runtime Persistence Safety

The API has three runtime store modes: an in-memory development store, an explicit file-backed
transitional store, and PostgreSQL. Production startup refuses an ephemeral memory store and
requires either `TESTHISTORY_DATABASE_URL`/`DATABASE_URL` or `TESTHISTORY_STORE_FILE`.

PostgreSQL stores the keys for upload chunks and artifacts. The API stores their bytes in
the configured S3 bucket or, when S3 is unset, in `TESTHISTORY_ARTIFACT_DIR` (default
`.testhistory/postgres.objects` relative to the API working directory). Use a dedicated
writable directory on a persistent volume. Keep the path stable across restarts and back
up the objects at the same recovery point as the database. A change of directory or S3
configuration requires moving the objects before resuming uploads.

On upgrade from a PostgreSQL deployment without S3, finish pending imports and retain the
original source files before stopping the old process. Its in-memory objects cannot be
recovered from database keys alone. If an accepted chunk is missing or fails verification,
restore the original object and metadata from backup before retrying the job. For an open
session without a backup, abort it and start a fresh upload from the original files.

PostgreSQL is the supported Kubernetes persistence mode. Startup migrates and hydrates the durable
repositories, but the running API still maintains a process-local read model. The base manifest and
production overlay therefore pin `Deployment/testhistory-api` to exactly one replica and omit an API
HPA and API PDB. Worker and web workloads may scale independently.

Do not raise the API replica count until repository-first reads or explicit cross-replica cache
invalidation and a multi-replica consistency test are implemented. Do not mount one JSON store file
read-write into multiple API replicas; the file adapter remains a single-instance transitional mode.

## Deployment Commands

Local production-like smoke:

```bash
npm run docker:up
npm run docker:smoke
npm run docker:down
```

Kubernetes validate/deploy/undeploy:

```bash
npm run k8s:validate
npm run k8s:deploy
npm run k8s:status
npm run k8s:undeploy
```

`npm run k8s:deploy` recreates and waits for the migration Job as part of the normal rollout. Run
`npm run k8s:migrate` only when you intentionally need to recreate and wait for the migration Job
outside the normal deploy wrapper. See `docs/kubernetes-deployment.md` for the environment checklist.

## Migrations

Database migrations are applied by the one-shot Kubernetes Job `testhistory-db-migrate` in `infra/k8s/base/db-migration-job.yaml`. The Job uses the API image so the migration code and application code are deployed from the same build artifact.

Preflight:

```bash
npm run k8s:validate
```

Windows PowerShell:

```powershell
npm run k8s:validate
```

Cluster execution outline:

```bash
kubectl delete job/testhistory-db-migrate -n testhistory --ignore-not-found
kubectl apply -k infra/k8s
kubectl wait --for=condition=complete job/testhistory-db-migrate -n testhistory --timeout=180s
kubectl logs job/testhistory-db-migrate -n testhistory
```

Operational rules:

- Replace `DATABASE_URL` through an overlay, sealed secret, external secret, or deployment-time secret injection. Never commit real credentials.
- Keep PostgreSQL reachable through private DNS, ClusterIP, VPC endpoint, or an equivalent private network path.
- Run the migration Job before rolling the API instance to a new release. The deploy wrapper does
  this automatically.
- Delete the previous completed migration Job before re-applying a changed image or command;
  Kubernetes Job pod templates are immutable. The deploy and migrate wrappers do this automatically.
- Check the Job log for `testhistory.migration.complete` and a redacted database URL.
- Delete or let `ttlSecondsAfterFinished` clean up completed Jobs after evidence is collected.
- Keep the API and worker Deployment annotations pointing at `testhistory-db-migrate` and this runbook so rollout reviews can verify the migration dependency before scaling application pods.
- Keep dependency endpoint config private-only. The Kubernetes scaffold uses `replace-with-private-*` placeholders for object storage, ClickHouse, and OpenSearch until a cluster overlay supplies internal DNS, ClusterIP, VPC endpoint, or equivalent private network values.
- Treat `testhistory.io/hook-phase=pre-rollout` and `testhistory.io/hook-blocks=testhistory-api,testhistory-worker` as the deployment contract for release tooling: the migration Job must complete before API or worker pods are scaled to the new image.

Local Docker drill:

```bash
docker compose --profile operations run --rm api-migrate
```

Windows PowerShell:

```powershell
docker compose --profile operations run --rm api-migrate
```

## Case file cleanup

The file-backed store records new attachment IDs in the snapshot before writing their
bytes. Saving a case replaces these reservations with the IDs of detached files in the
same snapshot as the new revision. Unconfirmed deletions stay in the queue across restarts.
The API retries them at startup and once a minute, skipping files linked to the active
case. Interrupted uploads receive a final check after 15 minutes. A provider finishing
a write beyond that window may require a separate inventory check.

If cleanup warnings persist, restore access to the configured object store. Keep the
snapshot and the matching objects together during recovery. Let the updated server drain
the queue before reverting to a version that does not understand it. PostgreSQL stores
case files and revisions in one transaction and does not use this object queue.

## Launch deletion and artifact cleanup

Apply `202612260001_launch_artifact_cleanup` before updating the API. The migration adds
`launch_artifact_cleanup` without changing existing launch records. PostgreSQL records the
object keys in the transaction that removes the launch. File deployments retain the same
information in the store snapshot. A successful DELETE confirms removal of launch metadata.
The API attempts object cleanup immediately and retries incomplete batches at startup and
every minute. Objects already missing count as cleaned.

Check `SELECT count(*) FROM launch_artifact_cleanup` in the configured schema. A growing
count or repeated cleanup warnings warrant checking the object store and database connection.
Keep object keys out of logs and support tickets. After recovery, verify that the count
returns to zero.

For rollback, pause new deletions and allow the updated API to drain the queue first. Keep
the table and migration ledger intact if reverting the API. An older API cannot process
pending rows. If cleanup is unavailable, preserve the queue and resume with the updated
API when storage recovers. For file deployments, back up the snapshot and its matching
`.objects` directory together. Avoid writing a snapshot with pending cleanup from an older
build, which could discard those entries. Restoring deleted launches requires a matching
pre-deletion backup of metadata and object storage.

## Test management upgrade

Use a restored copy of the target database for the first run. Back up the database including
authored case files. Keep the matching application build and a restorable backup together.
Run the normal migration job before updating the API and worker.

| Migration suffix on 20261216 | Data to verify after the job                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| 0001–0003                    | Manual steps, metadata overrides, case files and case properties                       |
| 0004                         | Milestones, runs and ordered case snapshots                                            |
| 0005–0006                    | Existing single links backfilled into ordered automation IDs, optional file step index |
| 0007                         | Project library and case revision snapshots                                            |
| 0008                         | Multiple automation targets in a run snapshot                                          |
| 0009                         | Per-user dashboard preferences                                                         |

Check the migration ledger through `202612210001_testrail_jobs`. The preceding migration
`202612200005_testrail_fields` adds the `testrail_fields` table and project index for imported
case field definitions. Verify suite baselines,
configuration groups, manual result history and attached files using the [inventory API](testrail.md#сущности-testhistory).
Preview the same TestRail project after a restart. Confirm stable plan and run IDs and no new events for unchanged result histories.
Verify that inherited milestones, project users and downloaded result attachments survive a history refresh.
Select cases and [fields, templates and shared steps](testrail.md#пользовательские-поля-шаблоны-и-общие-шаги)
in the same job. Restart the API, read the field directory and check a case with a linked
multi-step group. Preview the same data again. Unchanged data should produce no new library
items or case revisions.
File deployments must back up the matching `.objects` directory with the store snapshot.
Rerun the job on the copy and verify that checksums match. Exercise the [case-to-run walkthrough](local-development.md#try-test-management).
Restart the API and verify the file bytes, step order, revision comparison, both automation
links, milestone date and grades for two different cases. Reimport a launch and check that
manually edited fields survive. Repeat the check for an older case with one automation link.

Browser drafts are local to the browser profile. They cannot be recovered from a server backup.
For concurrent editing, test stale writes from two sessions on the target topology. In-process
case serialization alone cannot protect edits routed to different API replicas. If validation
fails, stop the rollout and restore the matching database and application build on the test copy
before trying again. Never rewrite a migration already applied to a shared database.

### TestRail background imports and recovery

`202612210001_testrail_jobs` adds two PostgreSQL tables. `testrail_jobs` stores each job's
stage, cursor, progress, issue log and worker lease. A partial unique index allows one running
job per destination project across API replicas. `testrail_assets` holds the source archive,
including attachment bytes. Back up both tables with the project data at the same recovery
point. Restrict backup access because the archive can contain project and user data.

The API process runs the import. Closing the browser leaves the job running. With the file
driver, use one API process and keep the snapshot and its `.objects` directory together.
Older version 1 snapshots load with an empty job history. Memory mode loses jobs on exit.

Set `TESTHISTORY_INTEGRATION_MASTER_KEY` on every API replica before enabling durable imports.
Use the existing integration key if configured. Otherwise generate at least 32 random characters
with a secret manager. Compose passes this variable to the API. In Kubernetes, add the same key
to the `testhistory-runtime` Secret. Keep a recoverable copy outside the application database,
snapshots and logs. All API replicas must use the same key and outbound host allowlist.
Changing this key also affects existing encrypted webhook secrets.

The private job record contains the TestRail URL, login and API key encrypted together using
AES-256-GCM. Authenticated data binds the connection to the job, destination, source, grant,
mode and stages. Manual pauses and retryable failures retain the encrypted connection.
Completion, including completion with issues, removes it. Backups can contain earlier versions.
After `202612210001_testrail_jobs` the encrypted fields fit the existing job record. Jobs
created without a saved connection need credentials once when resumed. A TestRail 401 or 403
that stops a job, or revoked project access, clears the saved connection. A different operator
or a project token also needs to supply a connection for manual resume.

1. A graceful API shutdown releases running jobs at the last confirmed batch. Startup and
   periodic scans claim eligible jobs using version checks. Manually paused, failed and
   completed jobs stay stopped. A preview never automatically becomes a write operation.
2. After a crash, PostgreSQL replicas wait for the prior four-minute lease to expire. Scans
   run every ten seconds and respect the four-worker limit. The single file-store process
   can recover immediately. The last unconfirmed batch may replay. Stable source IDs
   prevent duplicate rows. Preview jobs can reread earlier pages to rebuild temporary links.
3. If recovery pauses, check the project, the initiating account or token, the master key
   and the TestRail Server allowlist. The API must be able to resolve the account or token
   on the recovering replica. An unavailable or revoked grant stops the job. Restore access,
   then resume the same job. Supply credentials for the original installation when prompted.
   Never enter the server master key into the TestRail form.
4. To check recovery on a staging copy, start a multi-batch preview and record its ID and
   confirmed batch count. Close the tab and restart the API before the preview finishes.
   Open the [job log](testrail.md#прогресс-и-журнал). Look for `recovered` on the same ID,
   a nondecreasing batch count and unchanged destination data. Repeat with a manually
   paused job and confirm it stays paused. After an approved import, preview unchanged
   data again and check for duplicate cases and result attempts.
5. Review the issue log, verify the imported links and download a sample archived file.
   If a restore is necessary, stop writes and restore the whole project backup with the
   matching application version. Restoring a checkpoint independently can skip missing rows.

## Enterprise Auth And Audit

M5-C keeps enterprise authentication operationally visible without committing real identity-provider details. M5-F extends that envelope to the security audit stream, still with placeholders only. The base Kubernetes manifest defines:

- `AUTH_MODE=oidc-placeholder` records that production overlays must supply the final mode.
- `OIDC_ISSUER_URL` and `OIDC_JWKS_URL` must resolve to private identity infrastructure or a private network path.
- `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `AUTH_SESSION_SIGNING_KEY`, and `AUTH_PROBE_TOKEN` are Secret keys with `replace-with-*` values in git.
- `AUTH_AUDIT_ENABLED=true`, `AUTH_AUDIT_SINK=stdout-json`, and `AUTH_AUDIT_REDACTION=strict` define the default audit posture for API, worker, and MCP rollout reviews.
- `AUTH_PROBE_MODE=anonymous-health-only` means Kubernetes HTTP probes must never use production user credentials, cookies, bearer tokens, or API keys.
- `SECURITY_AUDIT_ENABLED=true`, `SECURITY_AUDIT_SINK=stdout-json`, `SECURITY_AUDIT_STREAM=security-audit`, and `SECURITY_AUDIT_REDACTION=strict` define the default security audit envelope for API, worker, and MCP.
- `SECURITY_AUDIT_RETENTION_DAYS=365` is a placeholder default; production overlays must align retention with legal and incident-response policy.
- `SECURITY_AUDIT_SIGNING_KEY` and `SECURITY_AUDIT_SINK_TOKEN` are Secret keys with `replace-with-*` values in git. They are wired for future signed audit batches or external audit sinks, but no real secret values are committed.
- `SECURITY_AUDIT_PROBE_EVENT=security.audit.probe` classifies health probes separately from user, service, and MCP security events.

Auth-sensitive probe rules:

- API and web probes add `X-TestHistory-Probe` headers for log classification, but no secret value.
- MCP readiness uses synthetic JSON-RPC stdin against the local process and references `AUTH_PROBE_TOKEN` only as a placeholder secret for future protected probes.
- Worker probes verify dependency and heartbeat configuration only; they do not impersonate a user.
- `/health` remains the only ingress-exposed health endpoint in the base manifest. Do not expose identity providers, databases, queues, object storage, ClickHouse, or OpenSearch through the public ingress.

Security audit classification:

- API pods advertise `security.audit.read`, `security.audit.denied`, `auth.probe.accepted`, and `auth.probe.denied` as expected security-audit event classes.
- Worker pods advertise service-only event classes for cleanup, retention, and background processing boundaries.
- MCP pods advertise read and denied event classes only; MCP mutations remain out of the base operations envelope.
- Web pods advertise a static-shell probe classification and do not receive audit sink secrets.
- Migration Jobs advertise `testhistory.migration.complete` and emit redacted migration evidence only.

Audit review checklist:

- Confirm auth audit logs redact tokens, cookies, passwords, secret keys, OIDC codes, and local artifact paths before production traffic.
- Confirm denied requests produce actor, project, route, decision, and reason fields without storing credential material.
- Confirm security audit output contains event class, project scope, actor boundary, decision, trace id, and redaction marker, but never payloads, cookies, bearer tokens, signed URLs, local paths, or raw Allure artifacts.
- Confirm probe events use `security.audit.probe` or the workload-specific `testhistory.io/probe-classification` value so health checks are separable from user actions.
- Confirm migration logs include `testhistory.migration.complete` with redacted database information only.
- Confirm support bundles and incident exports omit real Allure artifacts unless a separate approved secure transfer path is used.
- No production JWTs, cookies, API keys, or OIDC client secrets belong in git, CI logs, screenshots, or committed test fixtures.

## Attachment Preview Retention Descriptor Policy

M4-AF keeps attachment preview retention evidence as materialized descriptor dry-run metadata only. The base manifest `infra/k8s/base/attachment-preview-retention-policy.yaml` is a provider-neutral ConfigMap contract for operations smoke checks; it does not configure object-storage credentials, delete workers, download links, or a storage provider.

Descriptor policy:

- `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_MODE=materialized-descriptor-dry-run-only` marks the surface as a read-only operations descriptor, not a retention executor.
- `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_SURFACE=existing-read-model-descriptor-only` limits the base deployment to existing read-model evidence and does not introduce a new runtime endpoint.
- `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_PAYLOAD_CLASS=metadata-only-redacted` requires sanitized metadata summaries only, never raw attachment bodies, screenshots, XML, text logs, result files, or local artifact paths.
- `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_SCOPE=project-and-actor-placeholder`, `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_STATES=eligible,retained,expired,previewed,skipped`, and `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_SAMPLE_LIMIT=25` keep preview samples bounded and scoped for validation.
- `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_DELETE_MODE=preview-before-delete` and `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_EXECUTION=none-dry-run` require reviewable candidates without deletion execution.
- `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_PROVIDER_ENDPOINTS=none`, `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_SECRET_MOUNTS=none`, `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_STORAGE_REFS=none`, `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_SIGNED_URLS=none`, `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_TOKENS=none`, and `ATTACHMENT_PREVIEW_RETENTION_DESCRIPTOR_RAW_ATTACHMENTS=none` pin the descriptor surface as provider-neutral, secret-free, storage-reference-free, signed-URL-free, token-free, and raw-attachment-free.
- API and MCP deployments advertise descriptor reads with `testhistory.io/attachment-preview-retention-descriptor=dry-run-redacted`, `testhistory.io/attachment-preview-retention-secret-mount=none`, and `testhistory.io/attachment-preview-retention-provider-endpoints=none`.
- Worker deployment advertises `testhistory.io/attachment-preview-retention-descriptor=dry-run-redacted` and `testhistory.io/attachment-preview-retention-execution=none-dry-run`; the base manifest must not claim deletion execution.
- Local smoke coverage is descriptor contract validation only. It does not prove that a retention provider, storage bucket, deletion worker, credential exchange, signed URL flow, or artifact cleanup job exists.

Runbook checks before enabling an environment overlay:

- Confirm overlays replace only environment-specific policy values through reviewed manifests and never commit credentials.
- Confirm descriptor samples contain project scope, actor boundary, attachment count, retention state, redaction marker, candidate age, and preview decision only.
- Confirm descriptor samples omit raw attachment bodies, screenshots, XML, text logs, Allure result JSON, storage references, signed URLs, bearer tokens, cookies, object-storage keys, provider endpoints, and local filesystem paths.
- Confirm deletion remains a separate reviewed operation after preview evidence is approved; descriptor smoke must never execute deletion, resolve credentials, fetch attachment bodies, or contact a storage provider.

Local validation:

```bash
npm run k8s:validate
npm run guard:sensitive
npx prettier --check docs/api.md docs/kubernetes-deployment.md docs/local-development.md docs/operations.md docs/screenshots/README.md .github/workflows infra/k8s scripts
git diff --check -- infra/k8s .github/workflows docs/operations.md docs/screenshots/README.md scripts
```

## Security Audit Retention And Export Policy

M5-L keeps the static operations policy for audit retention and export disabled without enabling a real export provider. The base manifest `infra/k8s/base/security-audit-policy.yaml` is a placeholder contract only: it defines bounded retention, export defaults, and future Secret references that production overlays may replace through external secrets or sealed secrets.

Retention policy:

- `SECURITY_AUDIT_RETENTION_POLICY=bounded-placeholder` marks the base policy as non-production until an environment overlay confirms the legal and incident-response window.
- `SECURITY_AUDIT_RETENTION_MIN_DAYS=90`, `SECURITY_AUDIT_RETENTION_DAYS=365`, and `SECURITY_AUDIT_RETENTION_MAX_DAYS=2555` define the allowed placeholder range.
- `SECURITY_AUDIT_RETENTION_DELETE_MODE=preview-before-delete` requires a reviewable candidate set before destructive audit cleanup.
- Retention execution must preserve immutable event summaries needed for incident response, authorization investigations, and release evidence.

Export policy:

- `SECURITY_AUDIT_EXPORT_ENABLED=false` keeps export disabled in the base Kubernetes manifest.
- `SECURITY_AUDIT_EXPORT_PROVIDER=replace-with-audit-export-provider` and `SECURITY_AUDIT_EXPORT_DESTINATION=replace-with-audit-export-destination` are placeholders only; the base repo makes no real provider endpoint claim.
- `SECURITY_AUDIT_EXPORT_SECRET_REF=testhistory-security-audit-export` points to placeholder Secret keys for endpoint, client id, client secret, token, and export encryption key.
- `SECURITY_AUDIT_EXPORT_FORMAT=jsonl-redacted` and `SECURITY_AUDIT_EXPORT_PAYLOAD_CLASS=metadata-only-redacted` require redacted metadata exports, not raw payloads, local artifact paths, signed URLs, credentials, or Allure result files.
- `SECURITY_AUDIT_EXPORT_APPROVAL=manual-approved` and `SECURITY_AUDIT_EXPORT_SIGNING=required-when-enabled` document the future approval and signing boundary without committing a real signing key.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_STATES=requested,evaluated,approved,denied,cancelled,expired` records lifecycle placeholders for request review only.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_MODE=placeholder-state-only`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_METADATA=provider-neutral-redacted`, and `SECURITY_AUDIT_EXPORT_LIFECYCLE_RUNTIME_ACTION=none-placeholder-only` require provider-neutral redacted metadata and no export-provider runtime action.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_REPLAY_PROBES=requested,evaluated,approved,denied,cancelled,expired` keeps local replay smoke evidence aligned with the modeled lifecycle states.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_REPLAY_MODE=deterministic-read-only-placeholder`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_REPLAY_SCOPE=project-and-actor-placeholder`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_REPLAY_SAMPLE_ACTOR_ID=replace-with-audit-export-actor-id`, and `SECURITY_AUDIT_EXPORT_LIFECYCLE_REPLAY_SAMPLE_PROJECT_ID=replace-with-audit-export-project-id` document replay probes as scoped placeholder reads only.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_INVARIANT_PROBES=deterministic,recomputable,append-only,project-scope,actor-scope,provider-neutral,secret-free,read-only` keeps operations validation aligned with the lifecycle invariant read model.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_INVARIANT_MODE=read-model-contract-only`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_INVARIANT_ROUTE=/api/v1/projects/{projectId}/security/audit/export/lifecycle/replay/invariants`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_INVARIANT_SAMPLE_LIMIT=10`, and `SECURITY_AUDIT_EXPORT_LIFECYCLE_INVARIANT_SAMPLE_CURSOR=replace-with-audit-export-invariant-cursor` document invariant probes as bounded read-only HTTP contract checks, not replay execution.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_MODE=materialized-read-model-contract-only`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_ROUTE=/api/v1/projects/{projectId}/security/audit/export/lifecycle/replay/invariants/materialized`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_MARKER=security-audit-export-lifecycle-replay-invariant-materialized-read`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_BOUNDARY=worker-compatible-security-audit-export-lifecycle-replay-invariant-materialized-read`, and `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_MUTATION_BOUNDARY=api-materialized-read-only-no-export-provider-mutation` pin the existing materialized read surface as provider-neutral, secret-free, and read-only deployment evidence without creating a new runtime endpoint.
- `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_SURFACE=existing-api-mcp-read-model-only`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_EXECUTABLE_ENDPOINTS=none-executable-provider-endpoints`, `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_SECRET_MOUNTS=api-mcp-none-worker-placeholder-only`, and `SECURITY_AUDIT_EXPORT_LIFECYCLE_MATERIALIZED_INVARIANT_SIGNED_URLS=none` guard the operations wording: API and MCP materialized reads do not mount the audit export Secret, do not claim provider-side action, and do not issue or expose signed URLs.
- Local smoke coverage is provider-neutral placeholder and secret-reference validation only. It does not prove that any export provider, credential exchange, object-storage bucket, signing flow, or scheduled export job exists.
- Export probes and samples must not include signed URLs, bearer tokens, client secrets, provider-specific endpoints, artifact download links, local filesystem paths, or executable export-provider claims.

Runbook checks before enabling an environment overlay:

- Confirm the overlay replaces only Secret values through the environment secret system and never commits credentials.
- Confirm the destination is private, approved for audit data, and separate from raw artifact storage.
- Confirm lifecycle placeholders remain `requested`, `evaluated`, `approved`, `denied`, `cancelled`, and `expired` snapshots only; they must not include runtime action ids, upload ids, download links, signed URLs, or execution results.
- Confirm lifecycle replay probes are deterministic, read-only, project-scoped, actor-scoped, and provider-neutral; they must compare placeholder state snapshots without contacting an export provider or reading raw audit payloads.
- Confirm lifecycle invariant probes are bounded read-only contract checks for deterministic, recomputable, append-only, project-scope, actor-scope, provider-neutral, secret-free, and read-only evidence; they must not refresh replay state, mutate lifecycle state, resolve destination secrets, contact provider endpoints, expose signed URLs, or read raw lifecycle events and request payloads.
- Confirm materialized lifecycle invariant reads keep API and MCP free of the audit export Secret, keep worker wiring limited to placeholder Secret refs, and do not advertise provider endpoints, signed URLs, destination resolution, export execution, or new runtime endpoints.
- Confirm materialized lifecycle invariant operations stay `existing-api-mcp-read-model-only`: no API or MCP Secret mount, no executable provider endpoint, no signed URL claim, and no provider-specific destination wording in the base runbook or CI guard.
- Confirm export samples contain event id, project scope, actor boundary, decision, trace id, event class, retention class, redaction marker, and export batch id only.
- Confirm the export job cannot read raw Allure archives, attachment bodies, screenshots, signed URLs, cookies, bearer tokens, OIDC codes, database URLs, object-storage keys, or local filesystem paths.
- Confirm retention preview output is reviewed and stored as sanitized evidence before any delete execution.

Local validation:

```bash
npm run k8s:validate
npm run guard:sensitive
npx prettier --check docs/api.md docs/kubernetes-deployment.md docs/local-development.md docs/operations.md docs/screenshots/README.md .github/workflows infra/k8s scripts
git diff --check -- infra/k8s .github/workflows docs/operations.md docs/screenshots/README.md scripts
```

Private dependency configuration:

- GitHub Actions supports an optional `TESTHISTORY_NPM_TOKEN` repository or environment secret. If it is absent, CI uses the public dependency path and prints a non-secret notice.
- The Docker workflow passes `TESTHISTORY_PRIVATE_NPM_REGISTRY` as a build argument and `npm_token` as a BuildKit secret. Dockerfiles must consume that secret only through BuildKit secret mounts when private packages are introduced.
- Production overlays should source private registry, OIDC, database, object storage, queue, analytics, and search credentials through external secrets or sealed secrets. The base manifests intentionally keep only placeholders.

Validation:

```bash
npm run k8s:validate
npx prettier --check docs/api.md docs/kubernetes-deployment.md docs/local-development.md docs/operations.md docs/screenshots/README.md .github/workflows infra/k8s scripts
npm run guard:sensitive
git diff --check -- infra/k8s .github/workflows docs/operations.md docs/screenshots/README.md scripts
```

Windows PowerShell:

```bash
npm run k8s:validate
npx prettier --check docs/api.md docs/kubernetes-deployment.md docs/local-development.md docs/operations.md docs/screenshots/README.md .github/workflows infra/k8s scripts
npm run guard:sensitive
git diff --check -- infra/k8s .github/workflows docs/operations.md docs/screenshots/README.md scripts
```

## Backup And Restore Drill

### Offline backup of a single file store

Use the following commands only for `TESTHISTORY_STORE_FILE` with its local sibling
`<file>.objects`. They do not cover S3, PostgreSQL, browser drafts or deployment secrets.
Keep the matching application version, upload limits and integration master key available
separately. A missing key prevents encrypted integrations and pending TestRail jobs from resuming.

1. Stop **all writers** cleanly, including the API. Check its exit status and resolve failed
   flushes before copying. Keep the service stopped until the backup finishes. A scan of a live
   folder cannot guarantee a common recovery point.
2. Use a private, encrypted target with room for a full copy. Create the parent directories first.
   The backup directory and the recovery directory must each be new. Use real paths without
   links. The tool refuses overwrites and linked or incomplete object trees.
3. Use a matching built checkout (`npm ci`, then `npm run build`) for the commands below.
   Replace the paths with the actual snapshot and fresh destination names.

```bash
npm run store:backup -- /data/store.json /vault/drill-001
npm run store:verify -- /vault/drill-001
npm run store:restore -- /vault/drill-001 /recovery/drill-001
```

In the API image, run `node scripts/file-store-backup.mjs` with `create`, `verify` or `restore`
and the same path arguments from `/app` in a one-off container. Mount the source read-only and
the target writable. The source remains untouched. Restore creates `store.json` and
`store.json.objects` under the new directory. A failed operation may leave an incomplete
directory. Preserve the last verified copy and retry into another fresh directory.

The verifier checks the snapshot version and hash, matching object pairs, stored and inflated
byte lengths, hashes and references including pending native upload parts. The manifest is
written last. Its hashes detect accidental damage. Protect the entire copy against tampering
and unauthorized reads. No scheduling, off-site replication, key management or encryption is
performed by these commands.

4. Start an isolated instance against the restored path with outbound access restricted.
   Check `/health`, counts, a launch, its result and a downloaded file. Check an unfinished
   upload or paused migration if present. Avoid concurrent production and restored workers
   contacting real integrations. Record the recovery time and the age of the restored data.
5. To switch over, stop the test process and point the single production API at the verified
   path. Keep the previous directory available until acceptance. Switching back after accepting
   new writes requires reconciling those writes first.

If a file autosave fails, health reports HTTP 503. New mutating requests are blocked until
a full save succeeds. Check disk space, permissions and the 256 MiB snapshot limit. The limit
applies to metadata, separate from the object directory. Avoid restarting while unsaved changes
are still in memory. Autosave retries on its normal interval.

### Sizing memory for the API

Allow for live catalog data, incoming writes, compression, object buffers and recovery work.
The file driver also serializes the full metadata snapshot when saving. The 256 MiB snapshot
limit does not bound process memory. Measure RSS and container memory alongside the JS heap.
Use the same project size and concurrency when comparing configurations.

On an isolated copy of a small installation, compare the default API process with
`node --max-semi-space-size=8 apps/api/dist/server.js` from the built application root.
Check CPU, p95 request latency, import times, throughput, retries and memory over time.
Repeat with backup verification active and enough data to match the largest expected catalog.
Keep the default if latency, errors or memory pressure increase. Remove the flag and restart
the process to revert the trial. The [local experiments](performance-architecture.md#comparing-memory-settings)
use synthetic data. They do not set a production heap limit.

### PostgreSQL and external storage

Define and test the deployment-specific policy before enabling production traffic.

- PostgreSQL base backup and point-in-time recovery target.
- Object storage backup or versioning policy for artifacts.
- ClickHouse and OpenSearch snapshot locations if analytics stores are enabled.
- Restore rehearsal into an isolated namespace or staging environment.
- Evidence capture: backup id, restore start/end time, migration version, smoke result, and operator.

Minimum restore rehearsal outline:

```bash
kubectl create namespace testhistory-restore-drill
# Restore database and object store into isolated dependencies.
# Deploy TestHistory with restored private dependency endpoints.
npm run k8s:validate
# Run API smoke against the restored API endpoint when exposed internally.
```

Restore Evidence Placeholder:

```text
backup_id=replace-with-backup-id
restore_started_at=replace-with-restore-start-time
restore_completed_at=replace-with-restore-end-time
migration_version=replace-with-migration-version
smoke_result=replace-with-smoke-result
operator=replace-with-operator
notes=replace-with-restore-notes
```

Do not commit real backup identifiers, artifact paths, database snapshots, or operator credentials. Store production restore evidence in the approved operations system for the environment, then reference only the sanitized result in release notes.

### Production evidence gate

Static repository checks do not prove that a restore or real provider drill ran. Before production
traffic, export a sanitized JSON attestation from the approved environment operations system to a
temporary file **outside this repository**, then run:

```bash
TESTHISTORY_PRODUCTION_EVIDENCE_FILE=/secure-temporary-path/readiness.json \
TESTHISTORY_PRODUCTION_ENVIRONMENT=production-eu \
TESTHISTORY_RELEASE_ID=sha-0123456789abcdef \
TESTHISTORY_ENABLED_OUTBOUND_PROVIDERS=notification:pachca,issue:jira \
TESTHISTORY_IDENTITY_DRILL_MODE=oidc-scim \
npm run production:evidence:check
```

PowerShell:

```powershell
$env:TESTHISTORY_PRODUCTION_EVIDENCE_FILE = Join-Path $env:TEMP 'testhistory-readiness.json'
$env:TESTHISTORY_PRODUCTION_ENVIRONMENT = 'production-eu'
$env:TESTHISTORY_RELEASE_ID = 'sha-0123456789abcdef'
$env:TESTHISTORY_ENABLED_OUTBOUND_PROVIDERS = 'notification:pachca,issue:jira'
$env:TESTHISTORY_IDENTITY_DRILL_MODE = 'oidc-scim'
npm run production:evidence:check
```

Set the outbound provider list explicitly to `none` when no outbound provider is enabled. Supported
values are `notification:generic`, `notification:slack`, `notification:teams`,
`notification:pachca`, `issue:jira`, `issue:youtrack`, `issue:github`, and `issue:generic`.
Identity mode must be `disabled`, `oidc`, or `oidc-scim`; disabled identity is an explicit deployment
decision, not an omitted check. Evidence is accepted for at most seven days by default; use
`TESTHISTORY_EVIDENCE_MAX_AGE_HOURS` (1-720) only when the environment release policy defines a
different window.

The gate is fail-closed. It checks the requested environment and release, independent performer and
approver roles, expiry, restore into isolation, PostgreSQL base/PITR recovery, artifact recovery,
migration and API smoke, S3 write/read/delete and retention, credential rotation, every explicitly
enabled outbound provider, and enabled OIDC/SCIM lifecycles. Provider drills must also attest endpoint
allowlists, secret-manager references, retry/dead-letter alerting, and credential rotation.

The JSON must contain references (`https:` without query/fragment or `urn:`) to evidence held by the
approved operations system, not secrets or raw logs. Secret-like fields, common credential material,
placeholder values, stale evidence, files inside the repository, symlinks, and files larger than
256 KiB are rejected. The command prints only a bounded pass/fail summary and never echoes the JSON.
The repository deliberately contains no passing production evidence fixture: unit tests construct
synthetic objects in the operating-system temporary directory and do not satisfy this gate.

Required top-level fields are `schemaVersion: 1`, `environment`, `releaseId`, `generatedAt`,
`validUntil`, `attestation`, `backupRestore`, `objectStorage`, `outboundProviders`, and `identity`.
Every executed drill has `status: "passed"`, an ISO `completedAt`, and an `evidenceRef`. The detailed
boolean assertions are named exactly as the checks above; use `npm run production:evidence:test` and
the validator source as the executable schema. Do not copy its synthetic test object into an
environment attestation. Produce the document from completed change-management records and provider
drill output, then have a different role approve it.

## Rollback And Canary Notes

Rollback should be release-aware and migration-aware:

- Prefer forward-compatible migrations: additive schema first, application rollout second, cleanup later.
- Treat destructive migrations as a separately approved operation with a tested restore point.
- For canary rollout, run one API replica on the new image after `testhistory-db-migrate` completes, then watch `/health`, upload ingestion status, worker heartbeat logs, and quality-gate endpoints.
- Keep worker and API image versions aligned while ingestion and cleanup queues are evolving.
- If canary fails before schema changes are used, scale the canary down and redeploy the previous image tag.
- If migration failure occurs, stop rollout, collect Job logs, keep API on the previous known-good image, and start the restore drill only after confirming rollback cannot safely continue.

## Readiness Evidence

Every operations change should keep these local checks green:

```bash
npm run k8s:validate
npm run guard:sensitive
git diff --check -- .github infra docker-compose.yml docs scripts
```

If Docker Desktop or `kubectl` is unavailable, record the skipped command and run the repository smoke checks that do not require the missing binary. `npm run k8s:validate` automatically skips the offline `kubectl kustomize` render step when `kubectl` is not installed.
