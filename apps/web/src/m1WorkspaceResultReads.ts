import type {
  ApiResultDetailsReadModel,
  ApiNormalizedResultReadModel,
  ApiTestCaseHistoryPageReadModel,
  ApiHistoryComparePermissionAuditReadModel,
  ApiHistoryComparePermissionAuditInvariantReadModel
} from "./m1WorkspaceApiTypes.js";
import type { WorkspaceReader } from "./workspaceReader.js";
import {
  loadHistoryComparePermissionAuditInvariantRead,
  loadHistoryComparePermissionAuditRead,
  loadTestCaseHistoryRead
} from "./m1WorkspaceHistoryReads.js";

export async function loadSelectedResultDetails(
  reader: WorkspaceReader,
  launchId: string,
  resultId: string,
  listedResult: ApiNormalizedResultReadModel | undefined
): Promise<ApiResultDetailsReadModel | undefined> {
  const detail = await reader.optional(
    reader.get<ApiResultDetailsReadModel>(
      `/api/v1/launches/${encodeURIComponent(launchId)}/results/${encodeURIComponent(resultId)}`
    )
  );
  if (detail || !listedResult) return detail;
  return { ...listedResult, labels: listedResult.labels ?? {} };
}

export async function hydrateInitialResults(
  reader: WorkspaceReader,
  projectId: string,
  launchId: string,
  initialResults: ApiNormalizedResultReadModel[],
  prefetchedResultDetails: Array<ApiResultDetailsReadModel | undefined> = []
): Promise<{
  historyReads: Array<ApiTestCaseHistoryPageReadModel | undefined>;
  permissionAuditInvariantReads: Array<
    ApiHistoryComparePermissionAuditInvariantReadModel | undefined
  >;
  permissionAuditReads: Array<ApiHistoryComparePermissionAuditReadModel | undefined>;
  resultDetails: Array<ApiResultDetailsReadModel | undefined>;
}> {
  const resultDetails = await Promise.all(
    initialResults.map((result, index) => {
      const prefetchedDetails = prefetchedResultDetails[index];
      if (prefetchedDetails !== undefined) {
        return prefetchedDetails;
      }

      return reader.optional(
        reader.get<ApiResultDetailsReadModel>(
          `/api/v1/launches/${encodeURIComponent(launchId)}/results/${encodeURIComponent(result.uuid)}`
        )
      );
    })
  );
  const permissionAuditReads = await Promise.all(
    initialResults.map((result) =>
      reader.optional(loadHistoryComparePermissionAuditRead(projectId, result, reader))
    )
  );
  const permissionAuditInvariantReads = await Promise.all(
    initialResults.map((result) =>
      reader.optional(loadHistoryComparePermissionAuditInvariantRead(projectId, result, reader))
    )
  );
  const historyReads = await Promise.all(
    initialResults.map((result) =>
      reader.optional(loadTestCaseHistoryRead(projectId, result, reader))
    )
  );

  return {
    historyReads,
    permissionAuditInvariantReads,
    permissionAuditReads,
    resultDetails
  };
}
