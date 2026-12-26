import { attachmentPreviewRetentionRead } from "./mcpAttachmentPreviewRetention.js";
import { attachmentPreviewRetentionScheduleRead } from "./mcpAttachmentPreviewRetentionSchedule.js";
import { archiveStatusRead } from "./mcpArchiveStatus.js";
import { archiveDiagnosticsReplayRead } from "./mcpArchiveDiagnosticsReplay.js";
import { archiveDiagnosticReplayFixturesRead } from "./mcpArchiveDiagnosticReplayFixtures.js";
import { archiveDiagnosticReplayMaterializedFixturesRead } from "./mcpArchiveDiagnosticReplayMaterializedFixtures.js";
import { fetchApiValue } from "./mcpApiClient.js";
import { historyCompareRead } from "./mcpHistoryCompare.js";
import { identityCorrectionAuditRead } from "./mcpIdentityCorrectionAudit.js";
import { securityAuditRead } from "./mcpSecurityAudit.js";
import {
  jsonSearchParam,
  securityAuditExportEvaluateRead,
  securityAuditExportRequestFromSearch
} from "./mcpSecurityAuditExportEvaluation.js";
import { securityAuditExportLifecycleReplayInvariantRead } from "./mcpSecurityAuditExportLifecycle.js";
import {
  summarizeAttachmentPreviewsRead,
  summarizeHistoryRead,
  summarizeLaunchRead,
  summarizeLaunchResultsRead,
  summarizeResultDetailRead,
  summarizeTestCaseRead
} from "./mcpLaunchResourceSummaries.js";
import {
  summarizeDefectMuteStatusRead,
  summarizeQualityGateMuteEffectsRead
} from "./mcpDefectMuteStatus.js";
import { defectMuteProjectionRead } from "./mcpDefectMuteProjection.js";
import { defectMuteProjectionInvariantRead } from "./mcpDefectMuteProjectionInvariant.js";
import { defectMuteProjectionInvariantMaterializedRead } from "./mcpDefectMuteProjectionMaterialized.js";
import { historyComparePermissionAuditRead } from "./mcpPermissionAudit.js";
import { historyComparePermissionAuditInvariantRead } from "./mcpPermissionAuditInvariant.js";
import { parseTestHistoryUri, resourceTextResult } from "./mcpResponses.js";
import type { JsonRpcResponse } from "./mcpTypes.js";
import { invalidParams } from "./mcpRpcUtils.js";
import {
  numberSearchParam,
  optionalBooleanString,
  optionalString,
  withQuery,
  isRecord
} from "./mcpValueUtils.js";

type ResourceRequest = Exclude<ReturnType<typeof parseTestHistoryUri>, string> & {
  id: JsonRpcResponse["id"];
  uri: string;
};

export async function readResource(
  id: string | number | null,
  params: unknown
): Promise<JsonRpcResponse> {
  const uri = isRecord(params) && typeof params.uri === "string" ? params.uri : "";
  if (uri.length === 0) {
    return invalidParams(id, "Missing required string parameter: uri");
  }

  const parsed = parseTestHistoryUri(uri);
  if (typeof parsed === "string") {
    return invalidParams(id, parsed);
  }

  const request = { ...parsed, id, uri };
  const { parts, apiUrl } = parsed;
  switch (parts[0]) {
    case "projects":
      return readProjectResource(request);
    case "launches":
      return readLaunchResource(request);
    case "test-cases":
      return readTestCaseResource(request);
    case "security":
      return readSecurityResource(request);
    case "uploads":
      if (parts.length === 4 && parts[2] === "archive" && parts[3] === "status") {
        return readArchiveStatus(request, { uploadId: parts[1] ?? "" });
      }
      break;
    case "defect-mutes":
      if (parts.length === 1) return readDefectMuteStatus(request);
      break;
    case "defects":
      if (parts.length === 1) {
        return resourceTextResult(id, uri, await fetchApiValue(apiUrl, "/api/v1/defects"));
      }
      break;
  }
  return unsupportedResource(request);
}

// Match decoded segments separately so an encoded slash cannot introduce a new segment.
function matchesPath(path: string[], ...expected: string[]) {
  return path.length === expected.length && expected.every((part, index) => path[index] === part);
}

function unsupportedResource({ id, uri }: ResourceRequest) {
  return invalidParams(id, `Unsupported TestHistory resource URI: ${uri}`);
}

// Only the specialized readers use strings for validation errors. The API can return JSON strings.
function checkedResource({ id, uri }: ResourceRequest, payload: unknown) {
  return typeof payload === "string"
    ? invalidParams(id, payload)
    : resourceTextResult(id, uri, payload);
}

function scopedReadOptions({ apiUrl, searchParams, options }: ResourceRequest) {
  return {
    apiUrl,
    actorId: optionalString(searchParams.get("actorId")),
    limit: options.limit,
    cursor: options.cursor
  };
}

async function readProjectResource(request: ResourceRequest): Promise<JsonRpcResponse> {
  const { id, uri, apiUrl, parts, searchParams } = request;
  if (parts.length === 1) {
    return resourceTextResult(id, uri, await fetchApiValue(apiUrl, "/api/v1/projects"));
  }
  const [, projectId = "", ...path] = parts;
  if (matchesPath(path, "launches")) {
    const launches = await fetchApiValue(
      apiUrl,
      withQuery(`/api/v1/projects/${encodeURIComponent(projectId)}/launches`, {
        status: optionalString(searchParams.get("status")),
        branch: optionalString(searchParams.get("branch"))
      })
    );
    return resourceTextResult(id, uri, launches);
  }

  const scope = { ...scopedReadOptions(request), projectId };
  if (matchesPath(path, "identity-corrections", "audit")) {
    return checkedResource(
      request,
      await identityCorrectionAuditRead({
        ...scope,
        originType: optionalString(searchParams.get("originType")),
        kind: optionalString(searchParams.get("kind")),
        beforeId: optionalString(searchParams.get("beforeId")),
        afterId: optionalString(searchParams.get("afterId")),
        parameterVariantSignature: optionalString(searchParams.get("parameterVariantSignature"))
      })
    );
  }
  if (
    matchesPath(path, "defect-mutes", "projection") ||
    matchesPath(path, "defect-mutes", "projection", "replay")
  ) {
    return checkedResource(
      request,
      await defectMuteProjectionRead({
        ...scope,
        launchId: optionalString(searchParams.get("launchId")),
        status: optionalString(searchParams.get("status"))
      })
    );
  }
  if (matchesPath(path, "defect-mutes", "projection", "replay", "invariants")) {
    return checkedResource(request, await defectMuteProjectionInvariantRead(scope));
  }
  if (matchesPath(path, "defect-mutes", "projection", "replay", "invariants", "materialized")) {
    return checkedResource(request, await defectMuteProjectionInvariantMaterializedRead(scope));
  }
  const auditPath = ["security", "audit", "export", "lifecycle", "replay", "invariants"];
  if (matchesPath(path, ...auditPath)) {
    return checkedResource(request, await securityAuditExportLifecycleReplayInvariantRead(scope));
  }
  if (matchesPath(path, ...auditPath, "materialized")) {
    return checkedResource(
      request,
      await securityAuditExportLifecycleReplayInvariantRead(scope, "materialized")
    );
  }
  if (matchesPath(path, "archive", "diagnostics", "replay", "fixtures")) {
    return checkedResource(request, await archiveDiagnosticReplayFixturesRead(scope));
  }
  if (matchesPath(path, "archive", "diagnostics", "replay", "fixtures", "materialized")) {
    return checkedResource(request, await archiveDiagnosticReplayMaterializedFixturesRead(scope));
  }
  return unsupportedResource(request);
}

async function readLaunchResource(request: ResourceRequest): Promise<JsonRpcResponse> {
  const { id, uri, apiUrl, parts, searchParams, options } = request;
  const [, launchId, ...path] = parts;
  if (launchId === undefined) return unsupportedResource(request);
  const launchPath = `/api/v1/launches/${encodeURIComponent(launchId)}`;
  if (path.length === 0 || matchesPath(path, "results")) {
    const launch = await fetchApiValue(apiUrl, launchPath);
    const value =
      path.length === 0
        ? summarizeLaunchRead(launch, options)
        : summarizeLaunchResultsRead(launch, options);
    return resourceTextResult(id, uri, value);
  }

  if (
    path[0] === "results" &&
    (path.length === 2 || (path.length === 3 && path[2] === "attachments"))
  ) {
    const resultUuid = path[1] ?? "";
    const result = await fetchApiValue(
      apiUrl,
      `${launchPath}/results/${encodeURIComponent(resultUuid)}`
    );
    const value =
      path.length === 2
        ? summarizeResultDetailRead(result, options)
        : summarizeAttachmentPreviewsRead(result, options);
    return resourceTextResult(id, uri, value);
  }

  if (matchesPath(path, "quality-gate") || matchesPath(path, "quality-gate", "mute-effects")) {
    const gate = await fetchApiValue(apiUrl, `${launchPath}/quality-gate`);
    const value =
      path.length === 1 ? gate : summarizeQualityGateMuteEffectsRead(gate, options, { launchId });
    return resourceTextResult(id, uri, value);
  }
  if (matchesPath(path, "uploads", "archive", "status")) {
    return readArchiveStatus(request, { launchId });
  }

  const scope = {
    ...scopedReadOptions(request),
    launchId,
    projectId: optionalString(searchParams.get("projectId"))
  };
  if (matchesPath(path, "archive", "diagnostics", "replay")) {
    return checkedResource(
      request,
      await archiveDiagnosticsReplayRead({
        ...scope,
        archiveRef: optionalString(searchParams.get("archiveRef"))
      })
    );
  }
  if (matchesPath(path, "attachment-previews", "retention", "preview")) {
    return checkedResource(
      request,
      await attachmentPreviewRetentionRead({
        ...scope,
        status: optionalString(searchParams.get("status")),
        batchSize: numberSearchParam(searchParams, "batchSize")
      })
    );
  }
  if (matchesPath(path, "attachment-previews", "retention", "dry-run", "schedule")) {
    return checkedResource(
      request,
      await attachmentPreviewRetentionScheduleRead({
        ...scope,
        scheduleDigest: optionalString(searchParams.get("scheduleDigest"))
      })
    );
  }
  return unsupportedResource(request);
}

async function readArchiveStatus(
  request: ResourceRequest,
  target: { launchId: string } | { uploadId: string }
) {
  const { searchParams } = request;
  return checkedResource(
    request,
    await archiveStatusRead({
      ...scopedReadOptions(request),
      ...target,
      projectId: optionalString(searchParams.get("projectId")),
      ...("launchId" in target ? { status: optionalString(searchParams.get("status")) } : {}),
      diagnosticsLimit: numberSearchParam(searchParams, "diagnosticsLimit"),
      diagnosticsCursor: optionalString(searchParams.get("diagnosticsCursor"))
    })
  );
}

async function readTestCaseResource(request: ResourceRequest): Promise<JsonRpcResponse> {
  const { id, uri, apiUrl, parts, searchParams, options } = request;
  const projectId = optionalString(searchParams.get("projectId"));
  if (parts.length === 1) {
    const cases = await fetchApiValue(apiUrl, withQuery("/api/v1/test-cases", { projectId }));
    return resourceTextResult(id, uri, cases);
  }

  const [, testCaseId = "", ...path] = parts;
  const casePath = `/api/v1/test-cases/${encodeURIComponent(testCaseId)}`;
  if (path.length === 0) {
    const record = await fetchApiValue(apiUrl, withQuery(casePath, { projectId }));
    return resourceTextResult(id, uri, summarizeTestCaseRead(record, options));
  }
  if (matchesPath(path, "history")) {
    const history = await fetchApiValue(
      apiUrl,
      withQuery(`${casePath}/history`, {
        projectId,
        limit: String(options.limit),
        cursor: options.cursor
      })
    );
    return resourceTextResult(id, uri, summarizeHistoryRead(history, options));
  }

  const comparison = {
    ...scopedReadOptions(request),
    testCaseId,
    projectId,
    baseResultUuid: optionalString(searchParams.get("baseResultUuid")),
    targetResultUuid: optionalString(searchParams.get("targetResultUuid"))
  };
  if (matchesPath(path, "history", "compare")) {
    return checkedResource(
      request,
      await historyCompareRead({
        ...comparison,
        includeUnchanged: optionalBooleanString(searchParams.get("includeUnchanged"))
      })
    );
  }
  if (matchesPath(path, "history", "compare", "permission-audit")) {
    return checkedResource(request, await historyComparePermissionAuditRead(comparison));
  }
  const invariantsPath = ["history", "compare", "permission-audit", "replay", "invariants"];
  if (matchesPath(path, ...invariantsPath)) {
    return checkedResource(request, await historyComparePermissionAuditInvariantRead(comparison));
  }
  if (matchesPath(path, ...invariantsPath, "persisted")) {
    return checkedResource(
      request,
      await historyComparePermissionAuditInvariantRead(comparison, "persisted")
    );
  }
  return unsupportedResource(request);
}

async function readDefectMuteStatus(request: ResourceRequest) {
  const { id, uri, apiUrl, searchParams, options } = request;
  const projectId = optionalString(searchParams.get("projectId"));
  if (projectId === undefined) {
    return invalidParams(id, "projectId is required for defect mute status reads");
  }
  const defects = await fetchApiValue(apiUrl, withQuery("/api/v1/defects", { projectId }));
  return resourceTextResult(
    id,
    uri,
    summarizeDefectMuteStatusRead(defects, options, { projectId })
  );
}

async function readSecurityResource(request: ResourceRequest) {
  const { apiUrl, parts, searchParams, options } = request;
  if (matchesPath(parts, "security", "audit")) {
    return checkedResource(
      request,
      await securityAuditRead({
        apiUrl,
        projectId: optionalString(searchParams.get("projectId")),
        type: optionalString(searchParams.get("type")),
        outcome: optionalString(searchParams.get("outcome")),
        severity: optionalString(searchParams.get("severity")),
        limit: options.limit,
        cursor: options.cursor
      })
    );
  }
  if (matchesPath(parts, "security", "audit", "export", "evaluate")) {
    return checkedResource(
      request,
      await securityAuditExportEvaluateRead({
        apiUrl,
        request: securityAuditExportRequestFromSearch(searchParams),
        policy: jsonSearchParam(searchParams, "policy")
      })
    );
  }
  return unsupportedResource(request);
}
