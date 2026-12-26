import { attachmentsText } from "../i18n/attachmentsText.js";
import { commonText } from "../i18n/commonText.js";
import { ChevronRight, FileText, Paperclip } from "lucide-react";
import { useState } from "react";

import { canPreviewImage } from "../AttachmentImageSource.js";
import {
  AttachmentDownloadButton,
  AttachmentPreview,
  AttachmentViewerButton
} from "../AttachmentViewer.js";
import type { ResultAttachment, TestResult } from "../m1Workspace.js";
import { CaseFileList } from "./CaseFiles.js";
import { collectAttachments } from "./TestCaseDetailReferenceUtils.js";

export function AttachmentsTab({ result, projectId }: { result: TestResult; projectId: string }) {
  const attachments = collectAttachments(result);

  return (
    <div className="tc-detail-reference-tab-panel">
      <CaseFileList projectId={projectId} testCaseId={result.id} caseFiles={result.caseFiles} />
      {result.totalResults !== 0 && (
        <section>
          <h3>{attachmentsText.attachmentsFromLatestAutomatedTest}</h3>
          {attachments.length === 0 ? (
            <p className="muted">{attachmentsText.resultIncludedNoAttachments}</p>
          ) : (
            <div className="tc-detail-reference-attachments">
              {attachments.map(({ attachment, ownerPath }) => (
                <AttachmentRow
                  attachment={attachment}
                  key={`${ownerPath}-${attachment.source}-${attachment.name}`}
                  ownerPath={ownerPath}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function CaseAttachmentControls({ attachment }: { attachment: ResultAttachment }) {
  const [expanded, setExpanded] = useState(false);
  const loadOnExpand = !attachment.previewUrl && canPreviewImage(attachment);
  return (
    <>
      <AttachmentViewerButton attachment={attachment} compact />
      <AttachmentDownloadButton attachment={attachment} compact />
      {loadOnExpand ? (
        <details
          className="case-image-preview"
          onToggle={(event) => setExpanded(event.currentTarget.open)}
        >
          <summary aria-label={attachmentsText.previewImage(attachment.name)}>
            <ChevronRight size={14} aria-hidden="true" />
            {commonText.preview}
          </summary>
          {expanded && <AttachmentPreview attachment={attachment} loadRemote />}
        </details>
      ) : (
        <AttachmentPreview attachment={attachment} />
      )}
    </>
  );
}

export function StepAttachmentRow({ attachment }: { attachment: ResultAttachment }) {
  return (
    <div className="tc-detail-reference-step-attachment-row">
      <Paperclip size={14} />
      <span>
        <strong>{attachment.name}</strong>
        <small>{attachment.mediaType}</small>
      </span>
      <em>{attachment.size}</em>
      <CaseAttachmentControls attachment={attachment} />
    </div>
  );
}

function AttachmentRow({
  attachment,
  ownerPath
}: {
  attachment: ResultAttachment;
  ownerPath: string;
}) {
  return (
    <article>
      <FileText size={15} />
      <span>
        <strong>{attachment.name}</strong>
        <small>
          {ownerPath} · {attachment.mediaType} · {attachment.size}
        </small>
      </span>
      <em>{attachment.retained ? attachmentsText.saved : commonText.cleanup}</em>
      <CaseAttachmentControls attachment={attachment} />
    </article>
  );
}
