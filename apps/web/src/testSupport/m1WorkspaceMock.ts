import type { M1Workspace, M1WorkspaceResponse } from "../m1WorkspaceTypes.js";
import { mockM1Launch } from "./m1WorkspaceMockLaunch.js";
import { mockM1Launches } from "./m1WorkspaceMockLaunches.js";
import { mockM1Results } from "./m1WorkspaceMockResults.js";
import { defaultResultSteps } from "./m1WorkspaceMockPreview.js";

const mockM1WorkspaceResponse: M1WorkspaceResponse = {
  launch: mockM1Launch,
  launches: mockM1Launches,
  results: mockM1Results,
  resultSteps: {
    "AUTH-483420": defaultResultSteps
  }
};

function mapM1WorkspaceResponse(response: M1WorkspaceResponse): M1Workspace {
  return {
    launch: response.launch,
    launchItems: response.launches,
    results: response.results.map((result) => ({
      ...result,
      steps: response.resultSteps[result.id] ?? defaultResultSteps
    }))
  };
}

export const demoM1Workspace = mapM1WorkspaceResponse(mockM1WorkspaceResponse);
