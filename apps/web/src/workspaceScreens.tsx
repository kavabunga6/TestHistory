import { lazy, type FunctionComponent } from "react";
import { commonText } from "./i18n/commonText.js";
import { workspaceText } from "./i18n/workspaceText.js";

function SectionUnavailable() {
  return (
    <section className="workspace-error-toast" role="alert">
      <strong>{workspaceText.sectionUnavailable}</strong>
      <button type="button" onClick={() => window.location.reload()}>
        {commonText.refresh}
      </button>
    </section>
  );
}

// Only recover failures to fetch a section. Errors inside a rendered component
// must remain observable. A reload obtains fresh asset URLs after a deployment.
function lazyScreen<Props extends object>(
  load: () => Promise<FunctionComponent<Props>>
): FunctionComponent<Props> {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: SectionUnavailable };
    }
  });
}

export const workspaceScreens = {
  OperationsScreen: lazyScreen(
    async () => (await import("./operations/OperationsScreen.js")).OperationsScreen
  ),
  JobsWorkspace: lazyScreen(async () => (await import("./JobsWorkspace.js")).JobsWorkspace),
  AnalyticsReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/AnalyticsReferenceScreen.js")).AnalyticsReferenceScreen
  ),
  DashboardReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/DashboardReferenceScreen.js")).DashboardReferenceScreen
  ),
  DefectsReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/DefectsReferenceScreen.js")).DefectsReferenceScreen
  ),
  LaunchesReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/LaunchesReferenceScreen.js")).LaunchesReferenceScreen
  ),
  ProjectSettingsReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/ProjectSettingsReferenceScreen.js"))
        .ProjectSettingsReferenceScreen
  ),
  ProjectsReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/ProjectsReferenceScreen.js")).ProjectsReferenceScreen
  ),
  TestCaseDetailReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/TestCaseDetailReferenceScreen.js"))
        .TestCaseDetailReferenceScreen
  ),
  RunsScreen: lazyScreen(
    async () => (await import("./referenceScreens/runs/RunsScreen.js")).RunsScreen
  ),
  AutomationReferenceScreen: lazyScreen(
    async () =>
      (await import("./referenceScreens/AutomationReferenceScreen.js")).AutomationReferenceScreen
  )
};
