import { WorkspaceReader } from "./workspaceReader.js";
import type {
  ApiHistoryComparePermissionAuditInvariantReadModel,
  ApiHistoryComparePermissionAuditReadModel,
  ApiNormalizedResultReadModel,
  ApiTestCaseHistoryPageReadModel
} from "./m1WorkspaceApiTypes.js";

export const workspaceInitialHistoryLimit = 50;

// Keep all result links and history reads on the same identity as getTestCaseIdentity.
export function resultCaseId(result: ApiNormalizedResultReadModel): string {
  return result.testCaseId ?? result.fullName ?? result.historyId ?? result.name;
}

export async function loadTestCaseHistoryRead(
  projectId: string,
  result: ApiNormalizedResultReadModel,
  reader = new WorkspaceReader()
): Promise<ApiTestCaseHistoryPageReadModel | undefined> {
  const testCaseId = resultCaseId(result);
  if (!testCaseId.trim()) {
    return undefined;
  }

  return reader.get<ApiTestCaseHistoryPageReadModel>(
    `/api/v1/test-cases/${encodeURIComponent(testCaseId)}/history?projectId=${encodeURIComponent(
      projectId
    )}&limit=${workspaceInitialHistoryLimit}`
  );
}

export async function loadHistoryComparePermissionAuditRead(
  projectId: string,
  result: ApiNormalizedResultReadModel,
  reader = new WorkspaceReader()
): Promise<ApiHistoryComparePermissionAuditReadModel | undefined> {
  const testCaseId = resultCaseId(result);
  if (testCaseId.trim().length === 0) {
    return undefined;
  }

  return reader.get<ApiHistoryComparePermissionAuditReadModel>(
    `/api/v1/test-cases/${encodeURIComponent(
      testCaseId
    )}/history/compare/permission-audit?projectId=${encodeURIComponent(projectId)}&limit=3`,
    {
      headers: {
        "x-testhistory-scopes": "test-cases:read",
        "x-testhistory-project-scope": projectId,
        "x-testhistory-actor-id": "history-compare-ui"
      }
    }
  );
}

export async function loadHistoryComparePermissionAuditInvariantRead(
  projectId: string,
  result: ApiNormalizedResultReadModel,
  reader = new WorkspaceReader()
): Promise<ApiHistoryComparePermissionAuditInvariantReadModel | undefined> {
  const testCaseId = resultCaseId(result);
  if (testCaseId.trim().length === 0) {
    return undefined;
  }

  return reader.get<ApiHistoryComparePermissionAuditInvariantReadModel>(
    `/api/v1/test-cases/${encodeURIComponent(
      testCaseId
    )}/history/compare/permission-audit/replay/invariants?projectId=${encodeURIComponent(
      projectId
    )}&limit=3`,
    {
      headers: {
        "x-testhistory-scopes": "test-cases:read",
        "x-testhistory-project-scope": projectId,
        "x-testhistory-actor-id": "history-compare-ui"
      }
    }
  );
}
