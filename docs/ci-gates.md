# CI Gates

CI runs on every push and pull request branch. The workflows use Node.js 24 and `npm ci`.

## Required Gates

`CI` has these jobs:

- `Lint`: installs dependencies and runs `npm run lint`.
- `Build and test`: installs dependencies, runs `npm run check` and exercises backup and restore with `npm run test:recovery:postgres` against an isolated PostgreSQL 16 service. A separate `npm run perf:attachments -- --cycles=1` step sends synthetic reports over HTTP and verifies streamed attachments. It checks correctness without imposing a machine-dependent time limit on the throughput.
- `Security audit`: installs dependencies and runs `npm run security:audit`, failing on critical npm advisories.
- `API smoke`: waits for `Build and test`, builds the repository, then runs `npm run smoke:api`.
- `OpenAPI contract`: waits for `Build and test`, builds the API contract surface, then runs `npm run openapi:check` to validate the static spec and compare the runtime `/docs/json` document with `docs/openapi/openapi.yaml`.
- `Upload close UI smoke`: waits for `Build and test`, builds the API contract surface, then runs `npm run smoke:upload-close-ui`.
- **UI screenshot evidence** installs Chromium. The design contract runs first. `npm run guard:button-overflow -- --matrix` builds the web app, measures each manifest scenario in Russian and English across six desktop profiles and checks the original narrow desktop layout. Tab, shared-control, workspace and operations guards reuse the build. The job checks navigation, builds the API, runs `npm run smoke:video` and `npm run smoke:operations`, then captures the manifest screenshots. The separate one-day `ui-screenshot-evidence` artifact and `ui-state-evidence` artifact provide the canonical screenshots and additional state views respectively. Uploads are best effort. A failed layout, playback or capture check still fails CI.
- `Enterprise performance smoke`: waits for `Build and test`, then runs `npm run smoke:perf` to prove bounded frontend rendering and enterprise fixture performance guards.
- `Load soak evidence`: manual `workflow_dispatch` job only. It runs `npm run load:soak` with operator-provided result/upload concurrency inputs and uploads `.tmp/performance/load-soak-evidence.json` as the `load-soak-evidence` artifact.
- `Quality gate smoke`: waits for `Build and test`, then runs `npm run smoke:quality-gate` to prove deterministic CI-facing pass/fail explanations and non-zero failure behavior.
- `Kubernetes readiness smoke`: waits for `Build and test`, installs `kubectl`, then runs `npm run k8s:validate:all` with `TESTHISTORY_K8S_REQUIRE_KUBECTL=1` to verify required probes, placeholder-only secrets, ingress isolation for internal dependencies, and client-side dry-run for the base, local overlay, and production overlay.
- `Operations contract`: waits for `Lint`, checks operations docs and infrastructure formatting, runs deployment wrapper help, runs `npm run release:evidence:check`, reruns Kubernetes/operations smoke coverage, runs `npm run guard:sensitive`, and verifies whitespace for operations-owned files.

`guard:sensitive` also rejects workstation-specific absolute paths, private LAN addresses, and
unfinished-work markers in tracked documentation and examples. Use repository-relative paths,
environment variables, and reserved example hostnames instead.

Use [release evidence](release-evidence.md) as the PR summary template for links to CI jobs,
screenshots, local stack output, Kubernetes validation, API docs, and load/soak artifacts.

The operations smoke uses a real loopback API, an isolated file store and a fresh temporary
backup key. It checks JSON exports and a link to a slow result. It starts a backup, reloads
the page, cancels and then confirms cleanup. The failed test keeps its diagnostic log.
Restoring into a second file store must recover the original bytes of both logs.

The operations layout guard adds desktop role, empty, loading, failure, recovery and long-text
states to the normal screenshot set. It uses synthetic data in Russian and English. To keep
local evidence set `TESTHISTORY_UI_STATE_OUTPUT` to an ignored directory. For local PostgreSQL
recovery checks point `TESTHISTORY_TEST_POSTGRES_URL` at a dedicated disposable test database
named `testhistory_recovery_test`. The test creates temporary schemas. It covers two API
instances sharing a queue, project token issuance and revocation between instances,
consistency during launch close and restoring into a fresh schema.
The generated session has 257 results and 259 parts, including an empty part. The check
compares counters with database rows after each write. It injects failures in a later batch
of results and case history, then verifies rollback, replay and preservation of user edits.
`npm run perf:postgres` runs in a separate schema and checks query counts up to 512 files.
The checks do not depend on host-specific throughput.

The S3 recovery step starts a temporary MinIO server with one-time credentials using the
image selected in Compose. To run `npm run test:recovery:s3` locally supply a disposable
`TESTHISTORY_TEST_S3_ENDPOINT` on HTTP loopback (`127.0.0.1` with an explicit port),
`TESTHISTORY_TEST_S3_ACCESS` and `TESTHISTORY_TEST_S3_SECRET`. The test creates its own
random bucket. It checks multipart upload, cancellation, byte ranges spanning a part
boundary, encrypted recovery to another prefix and rejection of an overwrite. Use a
local provider with conditional multipart completion. No deployment S3 variables are used.

`npm run smoke:video` uses a local file store with a synthetic browser-generated VP8/WebM clip.
It imports the clip, plays it in the built web app, seeks, verifies the exact bytes in a range
response and confirms the revoked session can no longer read the media. Build the web app
and API first.

`npm run smoke:quality-gate` is a CI-facing synthetic gate scenario wired after `Build and test`.
It verifies deterministic quality gate pass/fail explanations and expected non-zero failure
behavior with synthetic in-memory launches.

`npm run load:soak` is an executable evidence collector, not a fast PR gate. It creates a synthetic
project and launch, uploads result files through chunked sessions, claims and processes queued upload
jobs, closes the launch, and writes `.tmp/performance/load-soak-evidence.json`. Use the manual
workflow for 10k+ evidence, and use local CLI flags for smaller debugging profiles.
The same manual job runs two rounds of `perf:attachments --matrix` in a Linux container
with two CPU cores, 2 GiB of memory, a read-only checkout, private scratch space and no
external network. It saves `attachments.ndjson` alongside the load report. Use each
record's process memory and descriptor samples to compare like-for-like workloads.

`npm run openapi:check` validates `docs/openapi/openapi.yaml`, imports the built Fastify API,
reads the runtime Swagger JSON through `/docs/json`, verifies every runtime path and operationId
is present in the static OpenAPI document, and rejects static-only API paths unless they are in the
explicit docs endpoint allowlist (`/docs`, `/docs/json`). This keeps Swagger UI, capabilities, API
implementation, and `docs/openapi/openapi.yaml` from drifting silently in either direction.

`Docker` builds container images for:

- `apps/api/Dockerfile`
- `apps/worker/Dockerfile`
- `apps/web/Dockerfile`
- `apps/mcp/Dockerfile`

Docker images are pushed to GHCR only for version tag pushes matching `v*`. Pull requests and ordinary branch pushes build images without pushing them.

The web job also starts the built image with a read-only root and an isolated network
on branch pushes and pull requests. A local HTTP receiver checks the static page and
proxy routes. It verifies the hashes of 8 and 16 MiB uploads and confirms that Nginx
rejects an oversized request before it reaches the API.

## Local Parity

Before pushing, run the same gates locally:

Local Windows GitHub CLI for Actions triage:

```powershell
$gh = (Get-Command gh -ErrorAction Stop).Source
& $gh auth status
& $gh pr checks --watch
```

If `gh` is not on `PATH`, install GitHub CLI or add its installation directory to `PATH`; do not
commit an absolute path from one workstation.

```bash
npm ci
npm run lint
npm run check
npm run security:audit
npm run build
npm run openapi:check
npx playwright install chromium
npm run guard:ui-design
npm run screenshots:capture
npm run guard:button-overflow -- --matrix
npm run guard:tab-layout
npm run guard:ui-controls
npm run guard:workspace-layout
npm run guard:operations-layout
npm run guard:ui-interactions
npm run smoke:perf
npm run smoke:quality-gate
npm run smoke:api
npm run k8s:validate:all
npm run smoke:upload-close-ui
npm run smoke:video
npm run perf:attachments -- --cycles=1
npm run load:soak -- --results=10000 --uploaders=10 --batch-size=250
```

For Docker parity:

```bash
docker compose build api worker web mcp
```

## Failure Triage

- Lint failures usually mean formatting or TypeScript-aware ESLint issues.
- `npm run check` runs the full workspace build and package tests; start with the first workspace that fails.
- `npm run security:audit` fails when npm reports a critical dependency advisory.
- `npm run openapi:check` rebuilds the API contract surface and fails when the static spec is malformed, lacks operation IDs/responses, when runtime `/docs/json` exposes a path or operationId missing from `docs/openapi/openapi.yaml`, or when the static spec documents a non-allowlisted path that the runtime does not expose.
- `npm run guard:ui-design` verifies the design audit, required deep screenshot routes, dialog evidence, capture manifest contract, and CI screenshot-evidence wiring before any browser work starts.
- `npm run screenshots:capture` builds the web app, starts a local Vite preview, captures synthetic UI PNGs into `docs/screenshots/final`, and writes `docs/screenshots/final/manifest.json`. The browser helper tries the installed Google Chrome channel first, then Playwright's Chromium and any available Chromium executable in the local cache.
- `npm run guard:button-overflow` builds the web app, starts a local Vite preview, and fails when any `button` or `[role=button]` text/icon content overflows its control bounds across the reference routes. If Chromium is missing locally, it exits quickly with a setup hint instead of leaving the preview process open; the guard uses the same headless-shell-to-regular-Chromium fallback as screenshot capture.
- The UI checks target desktop browsers at widths of 1024 px and above. Phone and tablet layouts are outside the test matrix.
- `npm run guard:workspace-layout` checks the automation forms and tables, launch comparison, attachment actions, breadcrumbs and case editor in Russian and English across six desktop profiles. It measures fields within each logical group, card bounds, clipped controls, compact column labels, the current breadcrumb and column alignment inside scrollable tables. Button overflow also covers the dashboard widget deletion dialog.
- `npm run guard:tab-layout` reuses the web build from the button overflow check. It measures the selection indicator, spacing, labels and counters in Russian and English across six desktop viewport and font combinations. It also checks arrow controls and keyboard navigation at 1024 px and at the largest text size. To run it independently, build with `npm run build -w @testhistory/web` first.
- `npm run guard:ui-controls` checks copy buttons, dialog bounds and pagination controls using the same browser build, languages and size combinations as the tab checks. It uses synthetic data and a mock clipboard. Set `WEB_CONTROLS_SCREENSHOT_DIR` to save local screenshots.
- `npm run guard:ui-interactions` builds the web app, starts a local Vite preview, mocks auth/settings APIs, and verifies key settings dialogs, switches, token controls, and button/switch accessibility contracts. It uses the same local Chromium prerequisite and fallback as screenshot capture.
- `npm run smoke:perf` generates/uses enterprise-scale synthetic fixtures and verifies bounded frontend rendering contracts.
- `npm run load:soak` builds the API, starts a local API when `TESTHISTORY_API_URL`/`LOAD_SOAK_API_URL` is not set, runs chunked upload/drain/close, and writes a compact JSON evidence artifact without raw payloads.
- `npm run smoke:quality-gate` runs pure in-memory domain fixtures and also invokes its own failing fixture to confirm CI receives exit code `1` plus machine-readable reason lines. It does not start Docker, an API server, or write artifacts.
- `npm run smoke:api` starts the built API from `apps/api/dist/server.js`, checks `/health`, `/docs`, and `/api/v1/capabilities`, then stops the process.
- `npm run k8s:validate` runs Kubernetes readiness smoke and runs offline `kubectl kustomize infra/k8s` when `kubectl` is available.
- `npm run k8s:validate:all` is the PR/release baseline. It runs the same smoke once, then validates `infra/k8s`, `infra/k8s/overlays/local`, and `infra/k8s/overlays/prod` with client-side dry-run. CI sets `TESTHISTORY_K8S_REQUIRE_KUBECTL=1`, so a missing `kubectl` fails the job instead of producing a false green skip.
- Run `npm run smoke:upload-close-ui` before publishing screenshot evidence. It creates a synthetic project, uploads two results and closes a launch through the API. Use an isolated test API or leave the API URLs unset to start the built server on a free local port with temporary storage.
- Docker failures are often build-context or dependency-lock problems; reproduce with the exact image from the matrix first.
