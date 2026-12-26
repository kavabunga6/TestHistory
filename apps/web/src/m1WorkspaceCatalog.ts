import { commonText } from "./i18n/commonText.js";
import type {
  ApiDefectClusterReadModel,
  ApiDefectListReadModel,
  ApiLaunchDetailsReadModel,
  ApiLaunchReadModel,
  ApiTestCaseSummaryReadModel
} from "./m1WorkspaceApiTypes.js";
import {
  mapApiDefectCluster,
  mapApiLaunch,
  mapApiLaunchListItem,
  mapApiTestCaseSummary
} from "./m1WorkspaceMappers.js";
import type { M1Workspace, TestResult, WorkspaceListPage } from "./m1WorkspaceTypes.js";
import type { LoadM1WorkspaceOptions } from "./m1Workspace.js";
import { isLikelyThqlQuery } from "./thqlQueryDetection.js";

export function listPageParameters(
  limit: number,
  cursor?: string,
  query?: string,
  projectId?: string
): string {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("List page size must be between 1 and 500");
  }
  const parameters = new URLSearchParams();
  if (projectId !== undefined) {
    parameters.set("projectId", projectId);
  }
  parameters.set("limit", String(limit));
  if (cursor !== undefined) {
    parameters.set("cursor", cursor);
  }
  if (query !== undefined && query !== "") {
    parameters.set("q", query);
  }
  return parameters.toString();
}

// The catalog and cross-page selection must apply identical project, view and
// folder constraints. An empty folder means unfiled cases, not the whole tree.
export function caseListUrl(projectId: string, limit: number, options: LoadM1WorkspaceOptions) {
  const search = options.listQuery?.trim();
  const thql = search && isLikelyThqlQuery(search) ? search : undefined;
  const query = listPageParameters(
    limit,
    options.listPageCursor,
    thql ? undefined : search,
    projectId
  );
  return (
    "/api/v1/test-cases?" +
    query +
    (options.caseView ? "&view=" + encodeURIComponent(options.caseView) : "") +
    (thql ? "&thql=" + encodeURIComponent(thql) : "") +
    (options.includeFolders ? "&includeFolders=true" : "") +
    (options.caseFolder === undefined ? "" : "&folder=" + encodeURIComponent(options.caseFolder))
  );
}

export function emptyLaunchDetails(projectId: string): ApiLaunchDetailsReadModel {
  return {
    id: "",
    projectId,
    name: commonText.noLaunches,
    status: "closed",
    counters: { passed: 0, failed: 0, broken: 0, skipped: 0, unknown: 0 },
    results: []
  };
}

export function mapTestCaseSummariesToWorkspace({
  launchDetails,
  launches,
  testCases,
  folders,
  canWrite,
  page,
  selectedTestCase
}: {
  launchDetails: ApiLaunchDetailsReadModel;
  launches: ApiLaunchReadModel[];
  testCases: ApiTestCaseSummaryReadModel[];
  folders?: M1Workspace["caseFolders"];
  canWrite?: boolean | undefined;
  page?: WorkspaceListPage | undefined;
  selectedTestCase?: TestResult | undefined;
}): M1Workspace {
  return {
    projectId: launchDetails.projectId,
    launch: mapApiLaunch(launchDetails),
    launchItems: launches.map(mapApiLaunchListItem),
    results: testCases.map((testCase) =>
      testCase.id === selectedTestCase?.id ? selectedTestCase : mapApiTestCaseSummary(testCase)
    ),
    ...(page !== undefined ? { testCasePage: page } : {}),
    ...(folders !== undefined ? { caseFolders: folders } : {}),
    ...(canWrite !== undefined ? { canWriteTestCases: canWrite } : {}),
    ...(selectedTestCase !== undefined ? { selectedTestCaseDetail: selectedTestCase } : {})
  };
}

export function mapDefectClustersToWorkspace({
  launchDetails,
  launches,
  defects,
  page,
  selectedDefect
}: {
  launchDetails: ApiLaunchDetailsReadModel;
  launches: ApiLaunchReadModel[];
  defects: ApiDefectListReadModel["items"];
  page?: WorkspaceListPage | undefined;
  selectedDefect?: ApiDefectClusterReadModel | undefined;
}): M1Workspace {
  return {
    projectId: launchDetails.projectId,
    launch: mapApiLaunch(launchDetails),
    launchItems: launches.map(mapApiLaunchListItem),
    results: defects.map((defect) =>
      mapApiDefectCluster(defect.id === selectedDefect?.id ? selectedDefect : defect)
    ),
    ...(page !== undefined ? { defectPage: page } : {}),
    ...(selectedDefect !== undefined
      ? { selectedDefectDetail: mapApiDefectCluster(selectedDefect) }
      : {})
  };
}

export function defectReadHeaders(projectId: string) {
  return {
    "x-testhistory-actor-id": "defects-ui",
    "x-testhistory-project-scope": projectId,
    "x-testhistory-scopes": "defects:read"
  };
}
