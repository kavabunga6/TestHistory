# Web UI modules and translations

## Changing languages

The sign-in screen and profile both offer **Русский** and **English**. Select a language,
save any open edits, then apply the selection. TestHistory reloads the same URL, including
the fragment identifying the current screen. All accounts using this site in the same
browser profile share the preference. A fresh profile or blocked storage defaults to Russian.
If saving fails the picker displays an error and leaves the current page open.

Project data, user-entered names, THQL expressions, external messages, file contents and
existing saved values retain their original text. The labels around those values follow
the selected language. A language change does not rewrite a dashboard, policy or access record.

## Editing the interface

Start with [WorkspaceSurface](../apps/web/src/WorkspaceSurface.tsx) to locate a route.
The [screen registry](../apps/web/src/workspaceScreens.tsx) loads the code for a section when
it first opens. Keep the sidebar outside the loading boundary. Move focus only after the new
heading mounts. Synchronous rendering tests use the same components through
[readyScreens](../apps/web/src/testSupport/readyScreens.ts).
Keep display components focused on the fields and actions they render.

| Responsibility                          | Where to make changes                                                                                                                                                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route selection and loading             | [useWorkspaceData](../apps/web/src/useWorkspaceData.ts), [workspaceReader](../apps/web/src/workspaceReader.ts), [useWorkspacePagination](../apps/web/src/useWorkspacePagination.ts)                                                                                       |
| Mutations, confirmations and navigation | [useWorkspaceActions](../apps/web/src/useWorkspaceActions.ts), [useResultNavigation](../apps/web/src/useResultNavigation.ts)                                                                                                                                              |
| Result status and quarantine            | [resultStatus](../apps/web/src/resultStatus.ts), [resultQuarantine](../apps/web/src/resultQuarantine.ts)                                                                                                                                                                  |
| Cases, steps and attachments            | [Case list](../apps/web/src/referenceScreens/CaseListPage.tsx), [details](../apps/web/src/referenceScreens/TestCaseDetails.tsx), [steps](../apps/web/src/referenceScreens/CaseResultSteps.tsx), [attachments](../apps/web/src/referenceScreens/CaseResultAttachments.tsx) |
| Launches and comparison                 | [Navigation](../apps/web/src/referenceScreens/useLaunchNavigation.ts), [comparisons](../apps/web/src/referenceScreens/useLaunchComparison.ts), [matrix](../apps/web/src/referenceScreens/useLaunchMatrix.ts)                                                              |
| Settings and tokens                     | [Project settings](../apps/web/src/referenceScreens/useProjectSettings.ts), [token operations](../apps/web/src/useTokenActions.ts), [personal tokens](../apps/web/src/usePersonalTokens.ts)                                                                               |

When changing read paths, pass the caller's abort signal into nested requests. A result UUID
can occur in different launches. Check the project and launch before applying an asynchronous
response. A confirmation belongs to the page that opened it. A case with several linked tests
must not inherit a sibling's quarantine. For uploads and settings, see the [API guide](api.md).

## Adding a translation

1. Choose the feature catalog under [i18n](../apps/web/src/i18n) or use a shared entry
   from [commonText](../apps/web/src/i18n/commonText.ts). Include accessible names, empty states,
   confirmation messages and request failures. Use `text(ru, en)` for static labels.
2. Use `message(ru, en)` for complete sentences with numbered substitutions beginning at
   `{0}`. Each language must use the same placeholders. Reordering them is supported.
   Use `searchable(ru, en)` for labels that saved queries can match in either language.
3. Format dates and numbers with [locale](../apps/web/src/i18n/language.ts).
   Use [localizedCounts](../apps/web/src/localizedCounts.ts) for plural forms and
   [unitFormatters](../apps/web/src/unitFormatters.ts) for units. Keep identifiers stable.
   [Dashboard storage values](../apps/web/src/referenceScreens/dashboardStorageValues.ts)
   include historical Russian strings that existing API records use as keys.
4. Exercise each visible change in Russian and English. Check a narrow window and a large
   font. Keep translated captions aligned with inputs, validation text and help buttons.
   CSS can use a translated `data-label` for responsive table rows.

## Verification

- `npm run check` builds the workspaces and runs tests and guards. `guard:translations`
  checks catalog usage, placeholders, raw text and locale literals. `guard:architecture`
  checks runtime cycles, unused UI components, imports from tests and dependencies of
  TestRail and test management services on HTTP code.
- `guard:module-size` covers the regular source directories. Limits are 700 lines per
  application module, 400 per production function, 1,000 per stylesheet, 650 per script
  and 1,200 per test module. Extract a complete responsibility when a module grows.
- `npm run guard:ui-design`, `npm run guard:ui-interactions` and
  `npm run guard:button-overflow` check styling, real navigation and rendered controls.
  Keep fixtures under [testSupport](../apps/web/src/testSupport) or in the browser test
  harness. Use the same entry points as the production app. See [UI smoke checks](ui-smoke-checks.md).
