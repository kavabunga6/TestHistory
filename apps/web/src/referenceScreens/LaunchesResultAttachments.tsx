import { storedVideoId } from "../AttachmentVideo.js";
import { attachmentsText } from "../i18n/attachmentsText.js";
import { commonText } from "../i18n/commonText.js";
import { LaunchAttachmentRetention } from "./LaunchAttachmentRetention.js";
import { ChevronDown, FileText, Image, Paperclip } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { canDownloadAttachment, canPreviewImage } from "../AttachmentImageSource.js";
import type { LaunchListItem, ResultAttachment, TestResult } from "../m1Workspace.js";
import {
  AttachmentDownloadButton,
  AttachmentPreview as AttachmentInlinePreview,
  AttachmentViewerButton
} from "../AttachmentViewer.js";
import { collectAttachments } from "./LaunchesReferenceModel.js";
export function ResultAttachmentsTab({
  result,
  launch
}: {
  result: TestResult;
  launch?: LaunchListItem | undefined;
}) {
  const attachments = collectAttachments(result);

  return (
    <div className="launches-reference-result-tab-panel">
      <section>
        <h4>{commonText.attachments}</h4>
        {attachments.length === 0 ? (
          <p className="launches-reference-muted">{attachmentsText.noAttachments}</p>
        ) : (
          <>
            <p className="launches-reference-attachment-context">
              {attachmentsText.allFilesAttachedResultSteps}
            </p>
            <AttachmentList attachments={attachments} />
            {launch?.state === "closed" &&
            launch.projectId &&
            (!result.launchId || result.launchId === launch.id) ? (
              <LaunchAttachmentRetention
                key={JSON.stringify([launch.projectId, launch.id])}
                projectId={launch.projectId}
                launchId={launch.id}
              />
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

export function AttachmentList({
  attachments,
  compact = false,
  depth = 0
}: {
  attachments: ResultAttachment[];
  compact?: boolean;
  depth?: number;
}) {
  const depthStyle = compact
    ? ({
        "--launches-step-indent": `calc(var(--launches-step-indent-unit, 24px) * ${depth})`
      } as CSSProperties)
    : undefined;
  return (
    <div
      className={`launches-reference-attachments ${compact ? "compact" : ""}`}
      style={depthStyle}
      aria-label={
        compact ? attachmentsText.stepAttachments : attachmentsText.allResultStepAttachments
      }
      role="group"
    >
      {attachments.map((attachment) => (
        <AttachmentRow attachment={attachment} key={`${attachment.source}-${attachment.name}`} />
      ))}
    </div>
  );
}

function AttachmentRow({ attachment }: { attachment: ResultAttachment }) {
  const [isOpen, setIsOpen] = useState(false);
  const hasPreview = hasInlinePreview(attachment);
  const canDownload = canDownloadAttachment(attachment);
  const canOpen = hasPreview || hasRemoteTextPreview(attachment);
  const heading = (
    <>
      <span className="launches-reference-attachment-icon">{getAttachmentRowIcon(attachment)}</span>
      <span className="launches-reference-attachment-name">
        <strong>{attachment.name}</strong>
        <small>
          {attachment.mediaType} {"\u00b7"} {attachment.size}
        </small>
      </span>
      <span className="launches-reference-attachment-tools">
        {canOpen || canDownload ? (
          <span
            className="launches-reference-attachment-actions"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            {canOpen ? (
              <span title={attachmentsText.openAttachmentWithValue(attachment.name)}>
                <AttachmentViewerButton attachment={attachment} label={commonText.open} />
              </span>
            ) : null}
            {canDownload ? (
              <span title={attachmentsText.downloadAttachment(attachment.name)}>
                <AttachmentDownloadButton attachment={attachment} label={commonText.download} />
              </span>
            ) : null}
          </span>
        ) : (
          <span className="launches-reference-attachment-unavailable">
            {attachmentsText.previewUnavailable}
          </span>
        )}
        {hasPreview ? (
          <>
            <span className="launches-reference-attachment-toggle-label">
              {attachmentsText.preview}
            </span>
            <ChevronDown aria-hidden="true" size={16} />
          </>
        ) : null}
      </span>
    </>
  );

  if (!hasPreview) {
    return (
      <div className="launches-reference-attachment">
        <div className="launches-reference-attachment-heading">{heading}</div>
      </div>
    );
  }

  return (
    <details
      className="launches-reference-attachment"
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary title={attachmentsText.showOrHidePreviewAttachment(attachment.name)}>
        {heading}
      </summary>
      {isOpen ? (
        <div className="launches-reference-attachment-body">
          <AttachmentInlinePreview attachment={attachment} loadRemote />
        </div>
      ) : null}
    </details>
  );
}

function hasInlinePreview(attachment: ResultAttachment): boolean {
  const mediaType = attachment.mediaType.toLowerCase();
  return (
    canPreviewImage(attachment) ||
    storedVideoId(attachment) !== undefined ||
    (mediaType.startsWith("video/") && attachment.previewUrl !== undefined) ||
    attachment.preview?.body.type === "redacted-text"
  );
}

function hasRemoteTextPreview(attachment: ResultAttachment): boolean {
  const kind = attachment.preview?.kind;
  return Boolean(
    attachment.preview?.artifactId && (kind === "text" || kind === "json" || kind === "xml")
  );
}

function getAttachmentRowIcon(attachment: ResultAttachment) {
  const mediaType = attachment.mediaType.toLowerCase();

  if (mediaType.startsWith("image/") || mediaType.startsWith("video/")) {
    return <Image aria-hidden="true" size={15} />;
  }

  if (mediaType.startsWith("text/") || attachment.preview?.body.type === "redacted-text") {
    return <FileText aria-hidden="true" size={15} />;
  }

  return <Paperclip aria-hidden="true" size={15} />;
}
