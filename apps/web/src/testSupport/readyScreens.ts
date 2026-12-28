import { OperationsScreen } from "../operations/OperationsScreen.js";
// Synchronous server rendering requires resolved components. Use the same
// component exports that the browser loads when a section first opens.
import { JobsWorkspace } from "../JobsWorkspace.js";
import { AnalyticsReferenceScreen } from "../referenceScreens/AnalyticsReferenceScreen.js";
import { DashboardReferenceScreen } from "../referenceScreens/DashboardReferenceScreen.js";
import { DefectsReferenceScreen } from "../referenceScreens/DefectsReferenceScreen.js";
import { LaunchesReferenceScreen } from "../referenceScreens/LaunchesReferenceScreen.js";
import { ProjectSettingsReferenceScreen } from "../referenceScreens/ProjectSettingsReferenceScreen.js";
import { ProjectsReferenceScreen } from "../referenceScreens/ProjectsReferenceScreen.js";
import { TestCaseDetailReferenceScreen } from "../referenceScreens/TestCaseDetailReferenceScreen.js";
import { RunsScreen } from "../referenceScreens/runs/RunsScreen.js";
import { AutomationReferenceScreen } from "../referenceScreens/AutomationReferenceScreen.js";
import type { workspaceScreens } from "../workspaceScreens.js";

export const readyScreens: typeof workspaceScreens = {
  OperationsScreen,
  JobsWorkspace,
  AnalyticsReferenceScreen,
  DashboardReferenceScreen,
  DefectsReferenceScreen,
  LaunchesReferenceScreen,
  ProjectSettingsReferenceScreen,
  ProjectsReferenceScreen,
  TestCaseDetailReferenceScreen,
  RunsScreen,
  AutomationReferenceScreen
};
