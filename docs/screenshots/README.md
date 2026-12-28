# Screenshot Evidence

This directory is reserved for production-readiness UI evidence captured from repo-owned synthetic
fixtures only.

Rules:

- Capture screenshots from the local web app or CI browser jobs using synthetic TestHistory data.
- Do not copy screenshots from messaging apps, download folders, desktops, customers, or other
  untrusted external sources into the repository.
- Do not commit images containing tokens, signed URLs, local filesystem paths, emails, or real
  project identifiers.
- Prefer CI artifacts for large screenshot sets; commit only small curated evidence when it is
  useful for review.
- Run `npm run smoke:upload-close-ui` before publishing final screen evidence for upload/close
  flows.

Expected final screen set:

- Auth login and registration
- Projects
- Dashboard
- Test case list
- Launch list
- Launch detail
- Launch result tabs
- Selected test case
- Selected test case tabs
- Test case editor and revision comparison
- Test runs, execution, plans and milestones
- Defect list and detail
- Automation
- Analytics
- Project settings tabs
- Main dialogs

## Final Screenshot Manifest

Committed final screenshots are captured from repo-owned synthetic fixtures with a desktop viewport
through `npm run screenshots:capture`. The required route list lives in
`expected-manifest.json`; the capture script validates its internal screen list against that file
before writing screenshots. The command also writes `final/manifest.json` with the route, auth state,
dialog flag, and byte size for every PNG. CI captures the full deep set below and uploads the whole
`docs/screenshots/final/*` directory as an artifact; local capture requires Chrome or Playwright
Chromium. The capture script tries the installed Google Chrome channel first, then Playwright's
headless shell or a regular Chromium executable from the local cache. If local browser download is
blocked, use the CI `ui-screenshot-evidence` artifact.
When a local dev server is already running, set `WEB_SCREENSHOT_BASE_URL=http://127.0.0.1:5173`
to reuse it instead of starting a second preview server.
Set `WEB_SCREENSHOT_PORT` to a free port if the default preview port 5174 is unavailable.
The browser uses Russian locale and Moscow time so the same fixture dates appear on each machine.

### Operations and alternate states

The `ui-state-evidence` CI artifact supplements the fixed manifest with synthetic views of
job history, server resources, backup status, storage cleanup and stability analysis. It also
covers restricted access, import errors, session expiry, OIDC, notification settings and case
retries, attachments and quarantine. For local review, build the web app, then run these commands
from the repository root in PowerShell.

```powershell
$env:TESTHISTORY_UI_STATE_OUTPUT = '.tmp/ui-states'
try {
  npm.cmd run guard:operations-layout
} finally {
  Remove-Item Env:TESTHISTORY_UI_STATE_OUTPUT
}
```

The guard measures all six desktop profiles in Russian and English. It saves Russian screenshots
at 1440 px with 14 px body text and 1024 px with 22 px body text, plus any failing layouts.
The filename includes the scenario, viewport width and body text size. Review these examples
alongside the main set. Use the same synthetic fixtures when adding a new state.

### Test management screenshots

The [catalog](final/test-cases.png) contains manual and imported cases, including unlinked
cases and a second page. Open [TC-1042](final/selected-test-case.png) to see its four manual
steps beside the latest runs of PAY-1042 and MOB-0003. The [editor](final/test-case-editor.png) shows
both automation links and [revision comparison](final/selected-test-case-changes.png) highlights
changes to expected results, prerequisites and properties.

The [run list](final/test-runs.png) includes active and completed runs.
The [execution view](final/test-run.png) shows an expanded comment on a failed case and links to
automation history. [Test plans](final/test-plans.png) show fixed selections, tags and THQL.
[Milestones](final/milestones.png) group results across runs.

To reproduce these screens from the repository root in PowerShell, use the synthetic dataset in
`scripts/ui-api-fixtures-tms.mjs` through the capture command. No API credentials are required.

```powershell
$env:WEB_SCREENSHOT_ONLY = 'test-cases,selected-test-case,test-case-editor,selected-test-case-scenario,selected-test-case-history,selected-test-case-changes,selected-test-case-defects,test-runs,test-run,test-plans,milestones'
$env:WEB_SCREENSHOT_OUTPUT_DIR = '.tmp/tms-screens'
npm.cmd run screenshots:capture
```

For a narrower desktop window, set `WEB_SCREENSHOT_WIDTH` to 1120 and `WEB_SCREENSHOT_HEIGHT`
to 900 and use a separate output directory. For a reviewed desktop refresh, set
`WEB_SCREENSHOT_OUTPUT_DIR` explicitly to `docs/screenshots/final` and run the same command with the
default viewport. The script checks unchanged files against the previous manifest and writes the
full manifest while replacing only the selected PNGs. In a separate output directory the manifest
contains only the requested screens. Clear the screenshot environment variables or open a fresh
shell for the full capture.

| File                                | Screen             | Evidence purpose                                                                         |
| ----------------------------------- | ------------------ | ---------------------------------------------------------------------------------------- |
| `final/projects.png`                | Projects           | Project navigation and project state surface.                                            |
| `final/dashboard.png`               | Dashboard          | Project metrics and status distribution with only one launch available.                  |
| `final/dashboard-trend.png`         | Dashboard          | Five launches, weighted pass rate, interactive trend and links to results with failures. |
| `final/dashboard-automation.png`    | Dashboard          | Manual case coverage over time, linked and unlinked cases, and links to case details.    |
| `final/dashboard-failures.png`      | Dashboard          | Unmuted failures and broken checks by owner, tag and duration for one launch.            |
| `final/dashboard-owner-groups.png`  | Dashboard          | Saved problem-owner grouping and active-result metric.                                   |
| `final/test-cases.png`              | Test case list     | Folder counts, linked automation, filters, selection and pagination.                     |
| `final/launches.png`                | Launch list        | Launch table, filters, counters, and lifecycle state.                                    |
| `final/launch-detail.png`           | Launch detail      | A 100-result launch with status counters, artifacts, and close/upload context.           |
| `final/selected-test-case.png`      | Selected test case | Full-page manual case with linked automation, steps and recent results.                  |
| `final/defects.png`                 | Defects            | Defect grouping, mute/readiness state, and operational actions.                          |
| `final/automation.png`              | Automation         | Empty test-plan state.                                                                   |
| `final/automation-plans.png`        | Test plans         | Populated plans with selectors and lifecycle states.                                     |
| `final/automation-jobs.png`         | CI tasks           | Populated jobs with provider, plan, and varied statuses.                                 |
| `final/automation-integrations.png` | Integrations       | Notifications, issue trackers, and recent deliveries.                                    |
| `final/analytics.png`               | Analytics          | Analytics metrics, risk signals, and table output.                                       |

The capture script also records deeper route and dialog states for design review and CI evidence:

- `final/auth-login.png`
- `final/auth-register.png`
- `final/launch-results.png` shows the 100-result launch with a 25-row first page and test detail.
- `final/launch-result-attachment.png` shows a stored PNG preview inside an expanded result step.
- `final/launch-result-history.png`
- `final/launch-result-defects.png`
- `final/launch-errors.png` shows grouped failures and their selected result.
- `final/launch-charts.png` shows duration distribution for the complete 100-result launch.
- `final/launch-comparison.png` shows a populated comparison against a second synthetic launch.
- `final/launch-comparison-matrix.png` shows test status history across three launches, including a test present only in the intermediate run.
- [Automation history](final/selected-test-case-history.png) shows twelve results and browser variants.
- [Automated scenario](final/selected-test-case-scenario.png) shows nested steps and the exception inside the failed step.
- [Related defects](final/selected-test-case-defects.png) shows the issue linked to the failed payment.
- `final/defects-list.png` from `#defects`
- `final/defects.png` from `#defects/PAY-337`
- `final/dialog-dashboard-widget-delete.png`
- [Widget settings](final/dialog-dashboard-widget-settings.png) shows a validated THQL filter for high-priority cases without automation, sorting and visible columns.
- [Concurrent edit](final/dialog-dashboard-widget-conflict.png) shows the local draft after another device changed the same widget.
- `final/settings-access.png`
- `final/settings-visibility.png`
- `final/settings-tokens.png`
- `final/settings-integrations.png`
- `final/settings-retention.png`
- `final/settings-fields.png`
- `final/dialog-role-matrix.png`
- `final/dialog-member-edit.png`
- `final/dialog-integration-edit.png`
- `final/dialog-integration-add.png`
- `final/dialog-api-token.png`
- `final/quarantine-empty.png` shows the empty filtered state with a reset action.
- `final/dialog-delete-launch.png`

CI attempts to upload the same set as the one-day `ui-screenshot-evidence` artifact. The upload is supplemental and best effort because GitHub storage quota can reject it after all browser checks and screenshot capture have passed; the committed set and its checked `manifest.json` remain the required evidence.

The committed `expected-manifest.json` is the review contract for designers and CI:

- every `name` must be represented in `scripts/ui-screenshot-screens.mjs`;
- every route/dialog must stay listed here for reviewer orientation;
- the generated `final/manifest.json` must keep the same names, hashes, auth flags, dialog flags,
  and `1440x1000` viewport before evidence is accepted.
