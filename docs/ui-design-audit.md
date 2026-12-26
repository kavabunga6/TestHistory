# UI Design Audit

This audit captures the current TestHistory UI review direction. It is based on the
`docs/screenshots/final/*` evidence and the Allure TestOps reference target: dense operational
screens, clear list/detail hierarchy, restrained cards, and readable tables.

## Interface language and active screens

Use the [web module guide](web-architecture.md) to find the active views and translation
catalogs. Review the same route in both languages, including the accessible names of icon
buttons. Check the narrowest supported widths and the largest available font. Save a draft
before switching language. Browser storage holds the preference independently of the project.

The project token dialog lists active members by name and subject. Two people with the same
display name must remain distinguishable. Personal tokens remain accessible to people who cannot
edit the project. Verify that dismissing or revoking a token clears the matching secret.

## Review update · 2026-12-16

- [Widget settings](screenshots/final/dialog-dashboard-widget-settings.png) apply to one
  widget for the signed-in user and selected project across devices. The settings button highlights
  overrides. Use Reset followed by Save to restore the original settings. Cancel or
  Escape discards the draft. Project quality uses result filters on project analytics,
  launch widgets use the selected launch, and coverage widgets use manual case fields.
  The query check counts matches before the dashboard's branch, time window, page
  and quick search constraints. The case list also supports sorting and optional columns.
  The coverage chart evaluates the selected fields against each day's case revisions.
  Personal widgets support full aggregate expressions in their existing editor.

- [Project quality](screenshots/final/dashboard-trend.png) uses the project analytics
  series. The branch filter runs before the window of 5, 10 or 20 launches. The pass rate
  divides successful results by all results in that window. Skipped and unknown results
  remain visible. The p95 card is for the latest launch, and the graph shows each
  launch's own value. A missing measurement appears as a gap.
- [Automation coverage](screenshots/final/dashboard-automation.png) counts active and draft
  manual cases once each, including cases with several linked tests. A link counts even
  when the run history has expired. The chart reconstructs end-of-day UTC totals from case
  revisions and leaves gaps for incomplete dates and empty populations. The final point
  uses current data. Search and link filters apply only to the case list. Open a row to
  review or edit the links, then return to the same selection in the browser tab.
- [Failure triage](screenshots/final/dashboard-failures.png) uses the selected launch.
  It excludes muted results and links owner and tag groups to matching results. The
  longest ten failed or broken checks link to the individual reports. A single check
  can have several tags. The personal widgets tab retains saved THQL and launch selection.
- [Automated launches](screenshots/final/launch-detail.png) and
  [manual runs](screenshots/final/test-run.png) use separate measures. Manual progress
  counts cases with a verdict, including skipped and blocked cases. Choose a verdict
  to filter the list and choose it again to clear the filter.
- Projects, analytics and the six settings tabs share the same header and control layout.

## Earlier review · 2026-09-29

The current pass builds on earlier ordinary-user and UI/UX reviews, uses 40 synthetic 1440×1000
screenshots for visual checks, and was checked against the official [TestOps 26.3 release notes](https://docs.qameta.io/reference/release-notes/),
[launches](https://docs.qameta.io/use-testops/test-plans-and-launches/launches-overview/),
[test results](https://docs.qameta.io/use-testops/results-and-analytics/test-results/), and
[dashboards](https://docs.qameta.io/use-testops/results-and-analytics/dashboards/) documentation.
This is a workflow and hierarchy comparison, not a claim of full feature parity.

Implemented in this pass: consistent 25/50/100 pagination for launch, result, defect, and
comparison lists; project launch lookup for comparison beyond the current list page; selected-item
context across pages; copyable result identifiers and direct data-section navigation; distinct
unknown and broken statuses, with skipped results shown in gray; a jump from the result diagnostic
to the failed scenario step; and visible expiry for API tokens. The dashboard now places the
selected launch summary above compact, content-sized widgets. Its saved THQL widget for failed
results grouped by owner renders the groups, and the screenshot set includes that state. The
launch duration chart now reads the complete launch from the API, independently of result-page
pagination. Test-case failure traces appear inside the terminal failed step; the launch list,
analytics signal panels, and defect owner/tag rows use less space without hiding their context.
Result durations use the same Russian units across detail surfaces. The screenshot set also
includes populated automation, launch errors, charts, comparison, result and test-case tabs,
settings, and dialogs.

The subsequent review added a project trend above the selected-launch widgets, with an explicit
one-launch state and a direct link to project analytics. Comparison now supports a 2–5 launch
matrix with shared test rows, status history, filters, pagination, and links to source results.
The errors view reads a bounded summary across the entire launch, opens a report immediately,
and keeps the selected error visible in the list. Automation and settings gained compact empty
states, mobile section navigation, visible action errors, and safer project switching. The
test-plan cards now open an edit form. The search field now has one clear action, and retention
columns show their units. When a project has only one launch, the dashboard shows a compact
explanation instead of repeating the same success rate above its widgets.

The screenshot fixtures cover both single-launch and multi-launch histories. For very large
projects, consider a dedicated aggregate to reduce the server-side cost of the general
analytics query.

The follow-up pass tightened the remaining screens at desktop and 390px widths. Test cases and
defects now keep selected detail reachable on mobile; the selected defect stays fully visible in
its list. Launches and charts use denser rows and Russian duration labels. Projects and settings
have clearer empty and error states, and settings save actions become available only after an
edit. Automation integrations show readable event names and copyable endpoint URLs. Analytics
uses the same localized durations as result details. Authentication fields now start empty,
support password visibility, and respect native form validation. The screenshot set includes a
visibility-settings state, and the button overflow check covers 320px and 390px as well as desktop widths.

The full-screen review checked every captured route at 1440px and 390px, plus the dashboard and
analytics at 820px. Mobile test-case and defect navigation now separates list and detail views;
the back action restores the list route. Result and error selection in launches also moves to the
report on mobile. Dashboard widgets and analytics signals have compact mobile layouts, and all
displayed durations use Russian units. Integration creation opens an empty, validated form rather
than an edit template. The evidence set adds registration, the defect list, and separate integration
create/edit dialogs. Capture supports alternate viewports and focused screen subsets without
overwriting desktop evidence. Mobile evidence scrolls to the grouped dashboard widget and the
test-case scenario so their content is visible below the compact headers. The button guard checks
both button content and page width at 320, 390, 820, 1120, and 1440px.
The selected test-case scenario now loads the latest real result instead of placeholder steps;
its nested failed step shows the exception beside the step, including in the mobile screenshot.

## Target UI Contract

- Use one application rhythm: left rail, breadcrumb/title, toolbar or tabs, then list/detail or
  table/detail content.
- Use cards only for KPI widgets, charts, repeated entities, and dialogs. Factual detail content
  should be rows, definition lists, tables, and section blocks.
- Make every section visually separable without decorative cards: plain section titles, restrained
  row separators, consistent 14-16px vertical rhythm, and no nested card stacks. Header bands are
  for dense tables and settings grids, not selected entity overview copy.
- Use Russian by default and translate all interface copy into English except project names, logins, suite/test identifiers, raw metadata keys, and
  external service names.
- Keep buttons compact and icon-led, with text clipping guarded by shared button overflow rules.
- Use the same modal contract everywhere with a backdrop, header, scrollable body,
  footer actions and aligned controls.
- Use the same tab contract everywhere with a visible active state, keyboard focus,
  stable dimensions and narrow-screen access to every tab.

## Current Review Outcomes

- Test case details use direct section headings and compact metadata instead of gray title bands.
  Empty rail groups render only a muted heading.
- The launch overview keeps the result chart framed and presents defects, variables, and unparsed
  results as dense lists with pagination or an explicit loaded-page scope.
- Dashboard and analytics expose their different data scopes. Defect details and settings use the
  same restrained list, table, and dialog rhythm as other entity screens.
- The screenshot set covers deep result routes and dialogs in the default Russian locale.
  Verify translated screens in English too. Keep project data, identifiers and external
  service names intact.

## Next Priorities

- Keep the dashboard and Analytics scope labels explicit as more project-wide charts are added.
- Exercise the multi-launch trend and matrix with larger, varied project histories.
- Add visual fixtures for longer URLs, token names, scopes, and custom field mappings.
- Continue making empty, loading, denied, error, and partial states consistent across less-used
  dialogs and project workflows.
- Keep table headers high-contrast enough for modal and settings tables.

## Evidence To Refresh

Run `npm run screenshots:capture` locally when Playwright Chromium is available, or use the CI
`ui-screenshot-evidence` artifact. The acceptance set includes:

- `auth-login`
- `auth-register`
- `dashboard`
- `dashboard-trend`
- `dashboard-failures`
- `dashboard-owner-groups`
- `launches`
- `launch-detail`
- `launch-results`
- `launch-result-history`
- `launch-result-defects`
- `launch-errors`
- `launch-charts`
- `launch-comparison`
- `launch-comparison-matrix`
- `selected-test-case`
- `selected-test-case-history`
- `selected-test-case-defects`
- `defects`
- `defects-list`
- `automation`, `automation-plans`, `automation-jobs`, and `automation-integrations`
- `analytics`
- all `settings-*`
- all `dialog-*`

## Dashboard preferences

The dashboard reads `GET /api/v1/projects/{projectId}/dashboard-preferences` when
opened and checks for a newer revision when the browser tab becomes visible again.
The server identifies the owner from the sign-in session. Each project member with
dashboard access can change their own view. Editing a card does not modify the
project's shared dashboards.

**Save** persists the title, THQL, columns, sort order and other widget options
through the matching `PUT`. The same revision also covers creation, editing and
deletion in **My widgets**. An intentionally empty list stays empty. The selected
launch, quick search and paging remain local navigation state.

On first use, open the dashboard in the browser that has the desired settings.
If no version exists on the server, the app imports only the local keys for the
signed-in user and selected project. It removes those keys after a successful
write. An older copy on a different device cannot overwrite a saved version.

A write includes the revision that was loaded. If another device changed a
different card, the app keeps both changes and retries once. On a conflict
within one card, the [editor keeps the draft open](screenshots/final/dialog-dashboard-widget-conflict.png). Cancel keeps the current
server version. Repeat the action to apply the draft. The app skips background
refresh while an editor is open. If a save fails, the dialog remains open for retry.

Use durable file storage for a single instance or apply the PostgreSQL migration
`202612160009_dashboard_preferences` before updating the API. The in-memory
development store lasts only for the lifetime of the API process.
