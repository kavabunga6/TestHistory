import { workspaceText } from "./i18n/workspaceText.js";
import type { ApiState, Capabilities } from "./apiTypes.js";
import {
  loadArchiveDiagnosticReplayFixtureState,
  loadArchiveUploadStatusState
} from "./apiArchiveState.js";
import {
  loadAttachmentPreviewRetentionDryRunScheduleState,
  loadAttachmentPreviewRetentionState
} from "./apiRetentionState.js";
import {
  loadDefectMuteProjectionState,
  loadDefectMuteReplayInvariantState
} from "./apiDefectMuteState.js";
import { WorkspaceReader } from "./workspaceReader.js";
import { PermissionDeniedHttpError } from "./apiPermissions.js";
import { loadSecurityAuditExportLifecycleInvariantState } from "./apiSecurityAuditState.js";
import { toUserErrorMessage } from "./userFacingErrors.js";

export async function loadApiState(
  projectId?: string,
  { signal, diagnostics = true }: { signal?: AbortSignal; diagnostics?: boolean } = {}
): Promise<ApiState> {
  const reader = new WorkspaceReader(signal);
  try {
    const capabilities = await reader.get<Capabilities>("/api/v1/capabilities");
    if (!diagnostics) return { capabilities, loading: false };
    const archiveDiagnosticReplayFixtures = await loadArchiveDiagnosticReplayFixtureState(
      projectId,
      reader
    );
    const archiveUploadStatus = await loadArchiveUploadStatusState(projectId, reader);
    const defectMuteProjection = await loadDefectMuteProjectionState(projectId, reader);
    const defectMuteReplayInvariants = await loadDefectMuteReplayInvariantState(projectId, reader);
    const attachmentPreviewRetention = await loadAttachmentPreviewRetentionState(projectId, reader);
    const attachmentPreviewRetentionSchedule =
      await loadAttachmentPreviewRetentionDryRunScheduleState(projectId, reader);
    const securityAuditExportLifecycleInvariants =
      await loadSecurityAuditExportLifecycleInvariantState(projectId, reader);

    return {
      archiveDiagnosticReplayFixtures,
      archiveUploadStatus,
      attachmentPreviewRetention,
      attachmentPreviewRetentionSchedule,
      capabilities,
      defectMuteReplayInvariants,
      defectMuteProjection,
      securityAuditExportLifecycleInvariants,
      loading: false
    };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof PermissionDeniedHttpError) {
      return {
        loading: false,
        denied: error.denied
      };
    }

    return {
      loading: false,
      error: toUserErrorMessage(error, workspaceText.cannotLoadData)
    };
  }
}
