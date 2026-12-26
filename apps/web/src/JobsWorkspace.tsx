import { commonText } from "./i18n/commonText.js";
import { jobsText } from "./i18n/jobsText.js";
import { getArchiveIntakeUiModel, getRuntimeUiModel, type ApiState } from "./api.js";
import { ApiStateNotice } from "./ApiStateNotice.js";
import { AttachmentPreviewRetentionPanel } from "./AttachmentPanels.js";

import { ArchiveIntakeStatusPanel, RuntimeOperationsPanel } from "./RuntimePanels.js";

export function JobsWorkspace({ apiState }: { apiState: ApiState }) {
  return (
    <>
      <ApiStateNotice
        apiState={apiState}
        readyText={jobsText.jobsShowLaunchProcessingProgress}
        scope={jobsText.jobs}
      />
      <ArchiveIntakeStatusPanel
        context={commonText.jobs}
        model={getArchiveIntakeUiModel(apiState)}
      />
      <AttachmentPreviewRetentionPanel apiState={apiState} context={commonText.jobs} />
      <RuntimeOperationsPanel model={getRuntimeUiModel(apiState)} />
    </>
  );
}
