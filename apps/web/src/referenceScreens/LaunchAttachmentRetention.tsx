import { attachmentsText } from "../i18n/attachmentsText.js";
import { commonText } from "../i18n/commonText.js";
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ApiState } from "../apiTypes.js";
import {
  loadAttachmentPreviewRetentionDryRunScheduleState,
  loadAttachmentPreviewRetentionState
} from "../apiRetentionState.js";
import { AttachmentPreviewRetentionPanel } from "../AttachmentPanels.js";
import { WorkspaceReader } from "../workspaceReader.js";

export function LaunchAttachmentRetention({
  projectId,
  launchId
}: {
  projectId: string;
  launchId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="launches-reference-mini-section"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        {attachmentsText.attachmentPreviewRetention}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      {expanded ? (
        <RetentionPanel
          key={JSON.stringify([projectId, launchId])}
          projectId={projectId}
          launchId={launchId}
        />
      ) : null}
    </details>
  );
}

function RetentionPanel({ projectId, launchId }: { projectId: string; launchId: string }) {
  const [state, setState] = useState<ApiState>({ loading: true });
  useEffect(() => {
    const controller = new AbortController();
    const reader = new WorkspaceReader(controller.signal);
    void Promise.all([
      loadAttachmentPreviewRetentionState(projectId, reader, launchId),
      loadAttachmentPreviewRetentionDryRunScheduleState(projectId, reader, launchId)
    ])
      .then(([attachmentPreviewRetention, attachmentPreviewRetentionSchedule]) => {
        if (!controller.signal.aborted)
          setState({
            loading: false,
            attachmentPreviewRetention,
            attachmentPreviewRetentionSchedule
          });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState({ loading: false, error: attachmentsText.couldntLoadAttachmentRetentionRules });
      });
    return () => controller.abort();
  }, [projectId, launchId]);
  return (
    <AttachmentPreviewRetentionPanel
      apiState={state}
      context={commonText.attachments}
      compact
      showSchedule
    />
  );
}
