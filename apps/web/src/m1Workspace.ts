import { commonText } from "./i18n/commonText.js";
import { hydrateInitialResults, loadSelectedResultDetails } from "./m1WorkspaceResultReads.js";
export type {
  ArtifactPreviewDescriptor,
  ArtifactPreviewFlavor,
  ArtifactPreviewImageBody,
  ArtifactPreviewKind,
  ArtifactPreviewMetadataOnlyBody,
  ArtifactPreviewReason,
  ArtifactPreviewSupport,
  ArtifactPreviewTextBody,
  DefectMuteAudit,
  Launch,
  LaunchListItem,
  LaunchResultPage,
  M1SurfaceContract,
  M1Workspace,
  M1WorkspaceResponse,
  ResultAttachment,
  ResultParameter,
  ResultStatus,
  ResultTrace,
  ScenarioStep,
  TestCaseHistoryCompareAvailability,
  TestCaseHistoryCompareChange,
  TestCaseHistoryComparePage,
  TestCaseHistoryComparePermissionAudit,
  TestCaseHistoryComparePermissionAuditInvariant,
  TestCaseHistoryComparePermissionAuditInvariantItem,
  TestCaseHistoryComparePermissionAuditRecord,
  TestCaseHistoryComparePoint,
  TestCaseHistoryCompareScope,
  TestCaseHistoryCompareValue,
  TestCaseHistoryPoint,
  TestCaseIdentityAudit,
  TestCaseIdentityState,
  TestCaseLink,
  TestResult,
  TestResultAttempt,
  WorkspaceListPage
} from "./m1WorkspaceTypes.js";
export { assertM1SurfaceContract, M1_SURFACE_CONTRACT } from "./m1WorkspaceTypes.js";
export { mergeHistoryComparePermissionAuditRead } from "./m1WorkspacePermissionAudit.js";
import { WorkspaceReader } from "./workspaceReader.js";
import type {
  LaunchResultPage,
  M1Workspace,
  ResultStatus,
  TestResult,
  WorkspaceListPage
} from "./m1WorkspaceTypes.js";

import { workspaceInitialHistoryLimit } from "./m1WorkspaceHistoryReads.js";
import {
  caseListUrl,
  defectReadHeaders,
  emptyLaunchDetails,
  listPageParameters,
  mapDefectClustersToWorkspace,
  mapTestCaseSummariesToWorkspace
} from "./m1WorkspaceCatalog.js";
import type {
  ApiDefectListReadModel,
  ApiHistoryComparePermissionAuditInvariantReadModel,
  ApiHistoryComparePermissionAuditReadModel,
  ApiLaunchDetailsReadModel,
  ApiLaunchReadModel,
  ApiLaunchResultListReadModel,
  ApiNormalizedResultReadModel,
  ApiPagedList,
  ApiProjectReadModel,
  ApiResultDetailsReadModel,
  ApiTestCaseHistoryPageReadModel,
  ApiTestCaseListReadModel,
  ApiTestCaseSummaryReadModel
} from "./m1WorkspaceApiTypes.js";
import {
  mapApiLaunch,
  mapApiLaunchListItem,
  mapApiResult,
  mapApiTestCaseSummary
} from "./m1WorkspaceMappers.js";
import {
  loadLatestTestCaseHistoryPage,
  loadSelectedResultHistory,
  selectLatestTestCaseResultPoint
} from "./m1WorkspaceTestCaseEvidence.js";

export const emptyM1Workspace: M1Workspace = {
  launch: {
    branch: "",
    build: "",
    environment: "",
    name: commonText.noLaunches,
    owner: "",
    started: ""
  },
  launchItems: [],
  results: []
};
export const workspaceInitialLaunchLimit = 25;
export const workspaceInitialResultHydrationLimit = 25;
export const workspaceResultListLimit = 100;
export const workspaceDefaultResultPageSize = 25;
export { workspaceInitialHistoryLimit };
export const workspaceInitialTestCaseLimit = 25;
export const workspaceInitialDefectLimit = 25;

export type M1WorkspaceRouteScope =
  | "defect-list"
  | "defect-detail"
  | "launch-list"
  | "launch-detail"
  | "result-detail"
  | "test-case-list"
  | "test-case-detail";

export type LoadM1WorkspaceOptions = {
  signal?: AbortSignal;
  caseView?: "current" | "archived" | "manual" | "automated" | undefined;
  caseFolder?: string | undefined;
  includeFolders?: boolean;
  launchPageSize?: number | undefined;
  launchPageCursor?: string | undefined;
  listQuery?: string | undefined;
  listPageSize?: number | undefined;
  listPageCursor?: string | undefined;
  projectId?: string | undefined;
  preferredLaunchId?: string | undefined;
  preferredResultId?: string | undefined;
  preferredTestCaseId?: string | undefined;
  preferredDefectId?: string | undefined;
  resultPageSize?: number | undefined;
  resultPageCursor?: string | undefined;
  resultQuery?: string | undefined;
  resultStatusFilter?: ResultStatus | undefined;
  routeScope?: M1WorkspaceRouteScope | undefined;
};

export async function loadM1Workspace(options: LoadM1WorkspaceOptions = {}): Promise<M1Workspace> {
  return fetchM1Workspace(options);
}

export async function loadLaunchResultDetail(
  launchId: string,
  resultId: string,
  historyProjectId?: string,
  signal?: AbortSignal
): Promise<TestResult> {
  const reader = new WorkspaceReader(signal);
  const details = await reader.get<ApiResultDetailsReadModel>(
    `/api/v1/launches/${encodeURIComponent(launchId)}/results/${encodeURIComponent(resultId)}`
  );
  const result = { ...details, launchId };
  const history =
    historyProjectId === undefined
      ? undefined
      : await loadSelectedResultHistory(historyProjectId, result, undefined, reader);
  return { ...mapApiResult(result, result, undefined, undefined, history), launchId };
}

export async function resolveLaunchResultId(
  launchId: string,
  resultId: string,
  testCaseId?: string,
  signal?: AbortSignal
): Promise<string> {
  const reader = new WorkspaceReader(signal);
  const normalizedTestCaseId = testCaseId?.trim();
  let cursor: string | undefined;
  const candidates = new Set<string>();
  const visitedCursors = new Set<string>();
  do {
    const resultsPayload = await fetchLaunchResultPage(
      reader,
      launchId,
      workspaceResultListLimit,
      cursor
    );
    const exactResult = resultsPayload.items.find((result) => result.uuid === resultId);
    if (exactResult !== undefined) {
      return exactResult.uuid;
    }
    if (normalizedTestCaseId !== undefined && normalizedTestCaseId !== "") {
      for (const result of resultsPayload.items) {
        if (result.testCaseId === normalizedTestCaseId) {
          candidates.add(result.uuid);
        }
      }
    }
    cursor = resultsPayload.page?.nextCursor ?? undefined;
    if (cursor === undefined || visitedCursors.has(cursor)) {
      break;
    }
    visitedCursors.add(cursor);
  } while (true);

  // Only repair a stale link if it identifies a single unambiguous attempt.
  return candidates.size === 1 ? [...candidates][0]! : resultId;
}

export async function fetchM1Workspace(options: LoadM1WorkspaceOptions = {}): Promise<M1Workspace> {
  const reader = new WorkspaceReader(options.signal);
  const routeScope = resolveM1WorkspaceRouteScope(options);
  const listPageCursor = options.listPageCursor;
  const listQuery = options.listQuery?.trim();
  const resultPageSize = options.resultPageSize ?? workspaceResultListLimit;
  const resultPageCursor = options.resultPageCursor;
  const resultQuery = options.resultQuery;
  const resultStatusFilter = options.resultStatusFilter;
  const project =
    options.projectId !== undefined
      ? { id: options.projectId }
      : (await reader.get<ApiProjectReadModel[]>("/api/v1/projects"))[0];
  if (project === undefined) {
    throw new Error("No API projects available");
  }

  const launchPageSize =
    routeScope === "launch-list"
      ? (options.launchPageSize ?? workspaceInitialLaunchLimit)
      : workspaceInitialLaunchLimit;
  const launchPageCursor = routeScope === "launch-list" ? options.launchPageCursor : undefined;
  const launchListQuery = routeScope === "launch-list" ? listQuery : undefined;
  const launchesPayload = await reader.get<ApiLaunchReadModel[] | ApiPagedList<ApiLaunchReadModel>>(
    `/api/v1/projects/${encodeURIComponent(project.id)}/launches?${listPageParameters(
      launchPageSize,
      launchPageCursor,
      launchListQuery
    )}`
  );
  const launchPage = Array.isArray(launchesPayload) ? undefined : launchesPayload.page;
  const launches = (Array.isArray(launchesPayload) ? launchesPayload : launchesPayload.items)
    .slice()
    .sort((left, right) => Date.parse(right.createdAt ?? "") - Date.parse(left.createdAt ?? ""));
  let selectedLaunch =
    options.preferredLaunchId !== undefined
      ? (launches.find((launch) => launch.id === options.preferredLaunchId) ?? launches[0])
      : launches[0];
  if (
    options.preferredLaunchId !== undefined &&
    selectedLaunch?.id !== options.preferredLaunchId &&
    (routeScope === "launch-detail" || routeScope === "result-detail")
  ) {
    const requestedLaunch = await reader.get<ApiLaunchDetailsReadModel>(
      `/api/v1/launches/${encodeURIComponent(options.preferredLaunchId)}`
    );
    if (requestedLaunch.projectId !== project.id) {
      throw new Error("Requested launch is outside the selected project");
    }
    launches.unshift(requestedLaunch);
    selectedLaunch = requestedLaunch;
  }
  const catalogRoute =
    routeScope === "test-case-list" ||
    routeScope === "test-case-detail" ||
    routeScope === "defect-list" ||
    routeScope === "defect-detail";
  if (selectedLaunch === undefined && !catalogRoute) {
    return {
      ...emptyM1Workspace,
      projectId: project.id,
      ...(launchPage !== undefined ? { launchPage } : {})
    };
  }
  const catalogLaunchDetails =
    selectedLaunch === undefined
      ? emptyLaunchDetails(project.id)
      : launchSummaryToDetails(selectedLaunch, []);

  if (routeScope === "defect-list") {
    const listPageSize = options.listPageSize ?? workspaceInitialDefectLimit;
    const defectsPayload = await reader.get<ApiDefectListReadModel>(
      `/api/v1/defects?${listPageParameters(listPageSize, listPageCursor, listQuery, project.id)}`,
      { headers: defectReadHeaders(project.id) }
    );

    return mapDefectClustersToWorkspace({
      launchDetails: catalogLaunchDetails,
      launches,
      defects: defectsPayload.items,
      page: defectsPayload.page
    });
  }

  if (routeScope === "defect-detail") {
    const preferredDefectId = options.preferredDefectId;
    if (preferredDefectId === undefined || preferredDefectId.trim().length === 0) {
      throw new Error("No API defect selected");
    }

    const listPageSize = options.listPageSize ?? workspaceInitialDefectLimit;
    const [defectsPayload, selectedDefectPayload] = await Promise.all([
      reader.get<ApiDefectListReadModel>(
        `/api/v1/defects?${listPageParameters(listPageSize, listPageCursor, listQuery, project.id)}`,
        { headers: defectReadHeaders(project.id) }
      ),
      reader.get<ApiDefectListReadModel>(
        `/api/v1/defects?projectId=${encodeURIComponent(project.id)}&q=${encodeURIComponent(
          preferredDefectId
        )}&limit=1`,
        { headers: defectReadHeaders(project.id) }
      )
    ]);
    const selectedDefect = selectedDefectPayload.items.find(
      (defect) => defect.id === preferredDefectId
    );

    return mapDefectClustersToWorkspace({
      launchDetails: catalogLaunchDetails,
      launches,
      defects: defectsPayload.items,
      page: defectsPayload.page,
      selectedDefect
    });
  }

  if (routeScope === "test-case-list" || routeScope === "test-case-detail") {
    const listPageSize = options.listPageSize ?? workspaceInitialTestCaseLimit;
    const listPath = caseListUrl(project.id, listPageSize, options);
    const preferredTestCaseId =
      routeScope === "test-case-detail" ? options.preferredTestCaseId : undefined;
    if (routeScope === "test-case-detail" && !preferredTestCaseId?.trim()) {
      throw new Error("No API test case selected");
    }
    const [testCasesPayload, selectedTestCase] = await Promise.all([
      reader.get<ApiTestCaseListReadModel>(listPath),
      preferredTestCaseId === undefined
        ? undefined
        : loadTestCaseDetail(reader, project.id, preferredTestCaseId)
    ]);
    return mapTestCaseSummariesToWorkspace({
      launchDetails: catalogLaunchDetails,
      launches,
      testCases: testCasesPayload.items,
      folders: testCasesPayload.folders,
      canWrite: testCasesPayload.canWrite,
      page: testCasesPayload.page,
      selectedTestCase
    });
  }

  if (selectedLaunch === undefined) {
    return { ...emptyM1Workspace, projectId: project.id };
  }

  if (routeScope === "launch-list") {
    return mapLaunchDetailsToWorkspace({
      launchDetails: launchSummaryToDetails(selectedLaunch, []),
      launches,
      launchPage,
      resultDetails: []
    });
  }

  if (routeScope === "result-detail") {
    const preferredResultId = options.preferredResultId;
    if (preferredResultId === undefined || preferredResultId.trim().length === 0) {
      throw new Error("No API result selected");
    }

    const resultsPayload = await fetchLaunchResultPage(
      reader,
      selectedLaunch.id,
      resultPageSize,
      resultPageCursor,
      resultQuery,
      resultStatusFilter
    );
    const selectedIndex = resultsPayload.items.findIndex(
      (result) => result.uuid === preferredResultId
    );
    const listedResult = resultsPayload.items[selectedIndex];
    const selectedResultDetails = await loadSelectedResultDetails(
      reader,
      selectedLaunch.id,
      preferredResultId,
      listedResult
    );
    const prefetchedDetails = resultsPayload.items.map((result) =>
      result.uuid === selectedResultDetails?.uuid ? selectedResultDetails : undefined
    );
    const hydrationReads = await hydrateInitialResults(
      reader,
      project.id,
      selectedLaunch.id,
      resultsPayload.items.slice(0, workspaceInitialResultHydrationLimit),
      prefetchedDetails.slice(0, workspaceInitialResultHydrationLimit)
    );
    const selectedIsHydrated =
      selectedIndex >= 0 && selectedIndex < workspaceInitialResultHydrationLimit;
    const firstPage = hydrationReads.historyReads[selectedIndex];
    const selectedHistory =
      selectedResultDetails && (!selectedIsHydrated || firstPage)
        ? await loadSelectedResultHistory(
            project.id,
            { ...selectedResultDetails, launchId: selectedLaunch.id },
            firstPage,
            reader
          )
        : undefined;
    if (selectedIndex >= 0) hydrationReads.historyReads[selectedIndex] = selectedHistory;

    return mapLaunchDetailsToWorkspace({
      ...hydrationReads,
      launchDetails: launchSummaryToDetails(selectedLaunch, resultsPayload.items),
      launches,
      resultPage: normalizeLaunchResultPage(resultsPayload, resultPageSize, resultPageCursor),
      resultDetails:
        selectedResultDetails !== undefined && listedResult !== undefined && !selectedIsHydrated
          ? [...hydrationReads.resultDetails, selectedResultDetails]
          : hydrationReads.resultDetails,
      ...(selectedResultDetails !== undefined
        ? {
            selectedResultDetail: {
              ...mapApiResult(
                selectedResultDetails,
                selectedResultDetails,
                hydrationReads.permissionAuditReads[selectedIndex],
                hydrationReads.permissionAuditInvariantReads[selectedIndex],
                selectedHistory
              ),
              launchId: selectedLaunch.id
            }
          }
        : {})
    });
  }

  const resultsPayload = await fetchLaunchResultPage(
    reader,
    selectedLaunch.id,
    resultPageSize,
    resultPageCursor,
    resultQuery,
    resultStatusFilter
  );
  const launchDetails = launchSummaryToDetails(selectedLaunch, resultsPayload.items);
  const resultPage = normalizeLaunchResultPage(resultsPayload, resultPageSize, resultPageCursor);
  if (launchDetails.results.length === 0) {
    return mapLaunchDetailsToWorkspace({ launchDetails, launches, resultDetails: [], resultPage });
  }

  const hydrationReads = await hydrateInitialResults(
    reader,
    project.id,
    selectedLaunch.id,
    launchDetails.results.slice(0, workspaceInitialResultHydrationLimit)
  );

  return mapLaunchDetailsToWorkspace({
    ...hydrationReads,
    launchDetails,
    launches,
    resultPage
  });
}

async function loadTestCaseDetail(
  reader: WorkspaceReader,
  projectId: string,
  testCaseId: string
): Promise<TestResult> {
  const path = `/api/v1/test-cases/${encodeURIComponent(testCaseId)}`;
  const scope = `projectId=${encodeURIComponent(projectId)}`;
  const summary = await reader.get<ApiTestCaseSummaryReadModel>(`${path}?${scope}`);
  // Current API embeds all attempts. Only older responses require a separate paged read.
  if (summary.history === undefined && summary.totalResults !== 0) {
    const page = await reader.get<ApiTestCaseHistoryPageReadModel>(
      `${path}/history?${scope}&limit=${workspaceInitialHistoryLimit}`
    );
    summary.history = (
      await loadLatestTestCaseHistoryPage(projectId, testCaseId, page, reader)
    ).points;
  }
  const latest = selectLatestTestCaseResultPoint(summary.history ?? [], summary.lastSeenAt);
  const result =
    latest === undefined
      ? undefined
      : await reader.optional(
          reader.get<ApiResultDetailsReadModel>(
            `/api/v1/launches/${encodeURIComponent(latest.launchId)}/results/${encodeURIComponent(latest.resultUuid)}`
          )
        );
  return mapApiTestCaseSummary(
    summary,
    result?.uuid === latest?.resultUuid &&
      (!result?.launchId || result.launchId === latest?.launchId) &&
      (!result?.projectId || result.projectId === projectId)
      ? result
      : undefined,
    latest
  );
}

async function fetchLaunchResultPage(
  reader: WorkspaceReader,
  launchId: string,
  limit: number,
  cursor?: string,
  query?: string,
  status?: ResultStatus
): Promise<ApiLaunchResultListReadModel> {
  if (!Number.isInteger(limit) || limit < 1 || limit > workspaceResultListLimit) {
    throw new Error(`Result page size must be between 1 and ${workspaceResultListLimit}`);
  }

  const cursorQuery = cursor === undefined ? "" : `&cursor=${encodeURIComponent(cursor)}`;
  const searchQuery = query?.trim() ? `&q=${encodeURIComponent(query.trim())}` : "";
  const statusQuery = status === undefined ? "" : `&status=${encodeURIComponent(status)}`;
  return reader.get<ApiLaunchResultListReadModel>(
    `/api/v1/launches/${encodeURIComponent(launchId)}/results?limit=${limit}${cursorQuery}${searchQuery}${statusQuery}`
  );
}

function normalizeLaunchResultPage(
  payload: ApiLaunchResultListReadModel,
  requestedLimit: number,
  requestedCursor?: string
): LaunchResultPage {
  const offset = payload.page?.offset ?? Number(requestedCursor ?? 0);
  const returned = payload.page?.returned ?? payload.items.length;
  const total = payload.page?.total ?? offset + returned;
  const nextCursor =
    payload.page?.nextCursor ?? (offset + returned < total ? String(offset + returned) : null);
  return {
    limit: payload.page?.limit ?? requestedLimit,
    cursor: payload.page?.cursor ?? (offset > 0 ? String(offset) : null),
    offset,
    returned,
    total,
    nextCursor,
    hasMore: payload.page?.hasMore ?? nextCursor !== null
  };
}

function resolveM1WorkspaceRouteScope(options: LoadM1WorkspaceOptions): M1WorkspaceRouteScope {
  if (options.routeScope !== undefined) {
    return options.routeScope;
  }

  if (options.preferredResultId !== undefined) {
    return "result-detail";
  }

  if (options.preferredDefectId !== undefined) {
    return "defect-detail";
  }

  if (options.preferredTestCaseId !== undefined) {
    return "test-case-detail";
  }

  if (options.preferredLaunchId !== undefined) {
    return "launch-detail";
  }

  return "launch-list";
}

function launchSummaryToDetails(
  launch: ApiLaunchReadModel,
  results: ApiNormalizedResultReadModel[]
): ApiLaunchDetailsReadModel {
  return {
    ...launch,
    results
  };
}

export function mapLaunchDetailsToWorkspace({
  launchDetails,
  launches,
  launchPage,
  historyReads,
  permissionAuditInvariantReads,
  permissionAuditReads,
  resultPage,
  selectedResultDetail,
  resultDetails
}: {
  launchDetails: ApiLaunchDetailsReadModel;
  launches: ApiLaunchReadModel[];
  launchPage?: WorkspaceListPage | undefined;
  historyReads?: Array<ApiTestCaseHistoryPageReadModel | undefined>;
  permissionAuditInvariantReads?: Array<
    ApiHistoryComparePermissionAuditInvariantReadModel | undefined
  >;
  permissionAuditReads?: Array<ApiHistoryComparePermissionAuditReadModel | undefined>;
  resultPage?: LaunchResultPage;
  selectedResultDetail?: TestResult;
  resultDetails: Array<ApiResultDetailsReadModel | undefined>;
}): M1Workspace {
  const detailsByUuid = new Map(
    resultDetails
      .filter((details): details is ApiResultDetailsReadModel => details !== undefined)
      .map((details) => [details.uuid, details])
  );

  return {
    projectId: launchDetails.projectId,
    launch: mapApiLaunch(launchDetails),
    launchItems: launches.map(mapApiLaunchListItem),
    ...(launchPage !== undefined ? { launchPage } : {}),
    ...(resultPage !== undefined ? { resultPage } : {}),
    ...(selectedResultDetail !== undefined ? { selectedResultDetail } : {}),
    results: launchDetails.results.map((result, index) => ({
      ...mapApiResult(
        result,
        detailsByUuid.get(result.uuid),
        permissionAuditReads?.[index],
        permissionAuditInvariantReads?.[index],
        historyReads?.[index]
      ),
      launchId: launchDetails.id
    }))
  };
}
