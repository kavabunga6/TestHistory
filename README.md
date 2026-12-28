# TestHistory

Test management and execution history for teams using `allure-results`.

> [!WARNING]
> **Work in progress.** TestHistory is under active development and is not production-ready yet.
> APIs, storage formats, deployment manifests, migrations, and user-facing behavior may change
> without backward compatibility until the first stable release.

TestHistory connects manual scenarios to automated test results. Open a case to review its
steps alongside recent CI runs, follow a failure to the exact attempt and inspect its artifacts.
Build a regression plan from the catalog, record manual verdicts and track a release by milestone.

[Работа с кейсами](docs/tms-editor-feedback.md) · [Папки и массовые действия](docs/test-case-folders.md) · [Планы и прогоны](docs/test-runs.md) · [MCP](docs/tms-mcp.md)

## Screenshots

The screenshots below are generated from repository-owned synthetic fixtures. The complete UI
evidence set, including dialogs and settings screens, is documented in
[docs/screenshots/README.md](docs/screenshots/README.md).

### Launch results

![Launch results with filters, test details, execution steps, and metadata](docs/screenshots/final/launch-results.png)

### Manual case and automated history

![Full-page case with steps and automated results](docs/screenshots/final/selected-test-case.png)

### Full-screen case editor

![Editing steps, expectations and case properties](docs/screenshots/final/test-case-editor.png)

### Manual test run

![Recording manual results for a regression run](docs/screenshots/final/test-run.png)

### Project quality and failure triage

![Project trends, weighted success rate and links to failing launches](docs/screenshots/final/dashboard-trend.png)

Use `#dashboard` to compare branches and the last 5, 10 or 20 launches with results.
Open [automation coverage](docs/screenshots/final/dashboard-automation.png) at
`#dashboard/automation` to track the percentage of manual cases linked to at least one
automated test over 7, 30 or 90 days. Filter by link status or search by title, case ID
or automated test ID to open a case and review its links.
Open [failure triage](docs/screenshots/final/dashboard-failures.png) at `#dashboard/failures`
to investigate a single launch by owner, tag or duration. Saved THQL widgets remain available at
`#dashboard/widgets`.

Use the [widget settings](docs/screenshots/final/dialog-dashboard-widget-settings.png)
button in a dashboard panel to edit its title, THQL filter and display options.
For example, set the manual case list to `priority in ["critical", "high"] and linked = false`
to focus on high-priority cases that need automation. Check the match count before saving.
The server stores widget settings and the ordered **My widgets** list separately for
each signed-in user and project. Sign in on another device and open the same
project to load them. For the first upgrade, open the dashboard in the browser
with your existing settings before making changes elsewhere. TestHistory imports
settings for that account and project only if the server has no saved version.
Temporary searches, pagination and the current launch selection stay in the tab.
See [Dashboard preferences](docs/ui-design-audit.md#dashboard-preferences) for
conflict handling and storage requirements.

### Project integrations

![Project integration settings with link providers](docs/screenshots/final/settings-integrations.png)

## Community and Security

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before proposing a change.
- Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) in project spaces.
- Report vulnerabilities privately according to [SECURITY.md](SECURITY.md).
- TestHistory is licensed under the [Apache License 2.0](LICENSE). Third-party attributions and the
  distribution policy are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

TestHistory is an independent project. It is not affiliated with or endorsed by the Allure Report
or Qameta Software teams. Product and company names are used only to describe compatible formats
and integrations; their trademarks belong to their respective owners.

## Quick Start

Requirements:

- Windows 10 or later, Linux, or macOS
- Node.js 24+
- npm 11+
- Docker Desktop for local infrastructure when available

Install dependencies:

```bash
npm install
```

Run checks:

```bash
npm run check
```

Run the same checks inside the Docker checks container:

```bash
npm run docker:check
```

The `checks` container mounts the current workspace, keeps Linux `node_modules` and npm cache in
Docker volumes, runs `npm ci` when the lockfile changes, and then executes the command you pass.
For a faster web-only loop:

```bash
npm run docker:check:web
```

Start the production-like local stack with one command:

```bash
npm run docker:help
npm run docker:up
```

Stop it with:

```bash
npm run docker:down
```

Start API, worker, and web locally without Docker:

```bash
npm run local:dev
```

Start the same local stack and idempotently import the retained UI evidence archives plus a 100-result
showcase launch with mixed statuses, attachments, and nested steps:

```bash
npm run local:demo
```

Open API docs when the API is running:

```text
http://127.0.0.1:18080/docs
```

Start the web UI during local frontend work:

```bash
npm run dev -w @testhistory/web -- --host 127.0.0.1 --port 5173
```

## Workspace

The web app starts in Russian. Choose **Русский** or **English** on the sign-in screen or in
your profile. Save open edits before applying the selection. The browser reloads the same URL
and remembers the language on this device. See [UI languages and module boundaries](docs/web-architecture.md)
for the translation, dependency and size checks.

```text
apps/api        HTTP API
apps/worker     background workers
apps/web        frontend
apps/mcp        MCP server
packages/allure-parser
packages/artifacts
packages/contracts
packages/domain
infra/k8s
docs
```

## Current Product Surface

- **Test cases** opens a searchable catalog with folders, bulk edits and an archive. Each case
  has its own page, linked automation history, attachments and a comparison of saved revisions.
  The editor supports browser drafts, reusable steps and templates, per-step files and keyboard controls.
- **Test runs** groups manual runs, fixed and dynamic test plans, and release milestones.
  A run keeps its original membership when the plan changes.
- **Launches** shows imported results, retries, steps and artifacts. A case can link to several automated tests.
- **Defects**, **Dashboard** and **Analytics** cover failure triage, THQL widgets, trends and risk signals.
- **REST and MCP** expose project-scoped case, library, planning and execution operations.
  See the [API guide](docs/api.md#manual-cases-and-automated-runs) and [MCP examples](docs/tms-mcp.md).

## Development Docs

- [Local development](docs/local-development.md) covers setup and a repeatable [case-to-run walkthrough](docs/local-development.md#try-test-management).
- [Test management specification](docs/test-management.md) defines routes, data ownership, limits and acceptance criteria.
- [Migrate a TestRail Cloud or Server project](docs/testrail.md#переезд-проекта) with one preview and one confirmation. [Check progress, export the issue log](docs/testrail.md#прогресс-и-журнал) or [resume a stopped job](docs/testrail.md#остановка-и-повтор) from project settings. [Set the integration master key](docs/operations.md#testrail-background-imports-and-recovery) for durable imports and automatic recovery after a restart. TestHistory transfers folders, cases, fields, templates, shared steps, plans, runs, result history, milestones, project users, attachments, suites, baselines, configurations and archived source history in dependency order. Repeat the migration to pick up changes without duplicates.
- [THQL](docs/thql.md#test-case-fields) lists the fields supported by case search and dynamic plans.
- [Case UI audit](docs/test-cases-ui-audit.md) records the design decisions and reference workflows.
- [API documentation](docs/api.md): Swagger/OpenAPI entry points, auth, scopes, and route groups.
- [Integration guide](docs/integrations.md): Jira/external links, issue creation, notifications, CI webhooks, OIDC, SCIM, and provider extension examples.
- [Kubernetes deployment](docs/kubernetes-deployment.md): validate, deploy, status, migration, and undeploy commands.
- [Development plan and measured bottlenecks (RU)](docs/development-roadmap.md)
- [Encrypted backups and recovery drills](docs/backup-recovery.md)
- [Resumable CLI uploads and Jenkins step](docs/cli.md#recovery-and-read-checks)
- [Background jobs, server metrics and storage](docs/operations.md#operations-in-the-application)
- [Offline file backup and recovery](docs/operations.md#offline-backup-of-a-single-file-store)
- [Operations runbook](docs/operations.md): persistence boundaries, migrations, backup/restore,
  production evidence, canary, and rollback rules.
- [Release evidence](docs/release-evidence.md): PR-ready links for CI, screenshots, local stack, K8s, API docs, and load/soak.
- [CI gates](docs/ci-gates.md): required checks and local parity commands.
- [Upload modes](docs/upload-modes.md): JSON batch uploads and resumable chunked uploads.
- [Branch and push workflow](docs/branch-push-workflow.md): safe branch flow for parallel work.
- [Product architecture](docs/product-architecture.md): runtime topology, data plane, queues, and network boundaries.
- [UI design book](docs/design-book.md): canonical colors, typography, components, layouts, and screen acceptance rules.
- [UI reference](docs/ui-reference.md): local screenshots and implementation rules for dense
  operational screens.
- [Validation checklist](docs/validation-checklist.md): review gates for compatibility, ingestion, UI, MCP, and runtime safety.
- [Release readiness](docs/release-readiness.md): verified local capabilities, production blockers, and the exact release gate.

## License

Copyright 2026 TestHistory contributors.

Licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for project attribution and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled third-party components. Production web
builds expose the corresponding license texts under `/licenses/`.

## Production Release Boundary

Passing repository checks makes a build a release candidate; it does not by itself authorize
production traffic. The supported Kubernetes topology currently uses exactly one API replica while
worker and web workloads may scale independently. Before rollout, operators must:

1. prepare a cluster-specific overlay with immutable images, private dependency endpoints, TLS,
   storage, and externally managed secrets;
2. run `npm run k8s:validate:all` with `kubectl` available;
3. run the migration-first deployment and live API/web smoke described in
   [Kubernetes deployment](docs/kubernetes-deployment.md);
4. validate sanitized external evidence for restore, object storage, enabled outbound providers,
   and enabled identity integrations with `npm run production:evidence:check`.

Production evidence must stay outside this repository and must never contain credentials, raw
logs, signed URLs, customer artifacts, or database snapshots.

## First Milestone

The first implementation milestone is a compatibility MVP:

1. create project;
2. create launch;
3. upload `allure-results`;
4. parse result/container/environment/executor files;
5. display launch results and result details;
6. build history by `historyId` and `testCaseId`;
7. run quality gate from CI.

Sensitive real `allure-results`, screenshots, traces, tokens, and local user artifacts must not be
committed. Use only synthetic fixtures or scrubbed data.
