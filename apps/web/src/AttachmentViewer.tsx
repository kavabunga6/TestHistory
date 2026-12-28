import { uiTerms } from "./i18n/interfaceTerms.js";
import { storedVideoId, StoredVideo, videoSource } from "./AttachmentVideo.js";
import { formatFileSize } from "./unitFormatters.js";
import { attachmentsText } from "./i18n/attachmentsText.js";
import { commonText } from "./i18n/commonText.js";
import { Download, Eye, FileText, Image, Paperclip, PlaySquare, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { ModalCloseButton, ModalDialog } from "./ModalDialog.js";
import { getBinary, getJson } from "./apiHttp.js";
import { canDownloadAttachment, useAttachmentImageSource } from "./AttachmentImageSource.js";
import { RemoteImagePreview } from "./RemoteImagePreview.js";
import { maxArtifactPngBytes } from "./artifactPng.js";
import type { ResultAttachment } from "./m1Workspace.js";

const text = {
  closeViewer: attachmentsText.closeAttachmentViewer,
  download: commonText.download,
  downloadAttachment: commonText.downloadAttachment,
  filePreviewUnavailable: attachmentsText.filePreviewUnavailable,
  filePreviewUnavailableText: attachmentsText.onlySafeMetadataShownFile,
  fileTooLarge: attachmentsText.fileTooLargePreviewBrowser,
  imageNoInline: attachmentsText.imagePreviewUnavailable,
  imagePreviewUnavailable: attachmentsText.imagePreviewUnavailable,
  imagePreviewUnavailableText: attachmentsText.couldntDisplayImageTryOpening,
  notSaved: attachmentsText.notSaved,
  open: commonText.open,
  openAttachment: attachmentsText.openAttachment,
  openPreview: attachmentsText.openAttachmentPreview,
  saved: attachmentsText.saved,
  source: commonText.source,
  storage: commonText.retention,
  videoNoInline: attachmentsText.videoSavedWithoutInlinePreview,
  videoPreviewUnavailable: attachmentsText.videoPreviewUnavailable,
  videoPreviewUnavailableText: attachmentsText.videoWasSavedAttachmentBut
};

export function AttachmentViewerButton({
  attachment,
  className,
  compact = false,
  label = text.open
}: {
  attachment: ResultAttachment;
  className?: string;
  compact?: boolean;
  label?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        aria-label={`${text.openAttachment} ${attachment.name}`}
        className={className}
        type="button"
        onClick={() => setIsOpen(true)}
      >
        <Eye aria-hidden="true" size={compact ? 14 : 15} />
        {compact ? null : <span>{label}</span>}
      </button>
      {isOpen ? (
        <AttachmentViewerDialog attachment={attachment} onClose={() => setIsOpen(false)} />
      ) : null}
    </>
  );
}

export function AttachmentDownloadButton({
  attachment,
  className,
  compact = false,
  label = text.download
}: {
  attachment: ResultAttachment;
  className?: string;
  compact?: boolean;
  label?: string;
}) {
  const [downloadError, setDownloadError] = useState(false);
  const available = canDownloadAttachment(attachment);

  return (
    <>
      <button
        aria-label={`${text.downloadAttachment} ${attachment.name}`}
        className={className}
        disabled={!available}
        title={available ? undefined : attachmentsText.originalFileUnavailable}
        type="button"
        onClick={() => {
          setDownloadError(false);
          void downloadAttachment(attachment).catch(() => setDownloadError(true));
        }}
      >
        <Download aria-hidden="true" size={compact ? 14 : 15} />
        {compact ? null : <span>{label}</span>}
      </button>
      {downloadError
        ? createPortal(
            <div className="attachment-download-error" role="alert">
              <span>{commonText.cannotDownloadFileTryAgain}</span>
              <button
                aria-label={attachmentsText.dismissErrorMessage}
                type="button"
                onClick={() => setDownloadError(false)}
              >
                <X aria-hidden="true" size={16} />
              </button>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

export function AttachmentPreview({
  attachment,
  className,
  loadRemote = false
}: {
  attachment: ResultAttachment;
  className?: string;
  loadRemote?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const mediaType = attachment.mediaType.toLowerCase();
  const isImage = mediaType.startsWith("image/");
  const isVideo = mediaType.startsWith("video/");
  const imageSource = useAttachmentImageSource(attachment, loadRemote && isImage);

  if (!isImage && !isVideo && attachment.preview?.body.type !== "redacted-text") {
    return null;
  }

  const canOpenMedia =
    (isImage && imageSource.url !== undefined) ||
    (isVideo && (attachment.previewUrl !== undefined || storedVideoId(attachment) !== undefined));

  if (isImage && imageSource.url === undefined) {
    return (
      <div
        className="attachment-inline-preview-state"
        role={imageSource.failed ? "alert" : "status"}
      >
        {imageSource.loading ? attachmentsText.loadingImage : text.imageNoInline}
      </div>
    );
  }

  return (
    <>
      <button
        aria-label={`${text.openPreview} ${attachment.name}`}
        className={`attachment-inline-preview ${className ?? ""}`}
        type="button"
        disabled={!canOpenMedia}
        onClick={() => {
          if (canOpenMedia) {
            setIsOpen(true);
          }
        }}
      >
        {isImage && imageSource.url !== undefined ? (
          <img alt={attachment.name} src={imageSource.url} />
        ) : null}
        {isVideo && attachment.previewUrl !== undefined ? (
          <video muted preload="metadata" src={attachment.previewUrl} />
        ) : null}
        {isVideo && attachment.previewUrl === undefined ? (
          <span>{canOpenMedia ? attachmentsText.playVideo : text.videoNoInline}</span>
        ) : null}
        {attachment.preview?.body.type === "redacted-text" && !isImage && !isVideo ? (
          <pre>{attachment.preview.body.value}</pre>
        ) : null}
      </button>
      {isOpen ? (
        <AttachmentViewerDialog
          attachment={attachment}
          imageUrl={isImage ? imageSource.url : undefined}
          onClose={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
}

export function AttachmentViewerDialog({
  attachment,
  imageUrl,
  onClose
}: {
  attachment: ResultAttachment;
  imageUrl?: string | undefined;
  onClose: () => void;
}) {
  const titleId = useId();
  const isTextPreview = isTextPreviewAttachment(attachment);

  return createPortal(
    <ModalDialog
      className={`attachment-viewer__dialog${isTextPreview ? " attachment-viewer__dialog--text" : ""}`}
      labelledBy={titleId}
      backdropClassName="attachment-viewer"
      onClose={onClose}
      closeOnBackdrop
    >
      <header className="attachment-viewer__header">
        <div className="attachment-viewer__title">
          {getAttachmentIcon(attachment)}
          <div>
            <h3 id={titleId}>{attachment.name}</h3>
            <p>
              {attachment.mediaType} {"\u00b7"} <span>{attachment.size}</span>
            </p>
          </div>
        </div>
        <div className="attachment-viewer__actions">
          {canDownloadAttachment(attachment) ? (
            <AttachmentDownloadButton attachment={attachment} label={text.download} />
          ) : null}
          <ModalCloseButton
            className="attachment-viewer__close"
            label={text.closeViewer}
            onClose={onClose}
          />
        </div>
      </header>
      <div className="modal-dialog__body attachment-viewer__body">
        <AttachmentViewerContent attachment={attachment} imageUrl={imageUrl} />
      </div>
    </ModalDialog>,
    document.body
  );
}

export function AttachmentViewerContent({
  attachment,
  imageUrl
}: {
  attachment: ResultAttachment;
  imageUrl?: string | undefined;
}) {
  const mediaType = attachment.mediaType.toLowerCase();
  const useBoundedPngLoader =
    mediaType === "image/png" &&
    imageUrl === undefined &&
    attachment.previewUrl === undefined &&
    attachment.preview?.contentType?.toLowerCase() === "image/png" &&
    /^[a-f0-9]{64}$/.test(attachment.preview.artifactId) &&
    attachment.preview.originalBytes >= 8 &&
    attachment.preview.originalBytes <= maxArtifactPngBytes;
  const imageSource = useAttachmentImageSource(
    attachment,
    mediaType.startsWith("image/") && imageUrl === undefined && !useBoundedPngLoader
  );

  if (mediaType.startsWith("image/")) {
    if (useBoundedPngLoader && attachment.preview !== undefined) {
      return <RemoteImagePreview name={attachment.name} preview={attachment.preview} />;
    }
    return imageUrl !== undefined || imageSource.url !== undefined ? (
      <img
        alt={attachment.name}
        className="attachment-viewer__media"
        src={imageUrl ?? imageSource.url}
      />
    ) : (
      <ViewerUnavailable
        title={imageSource.loading ? attachmentsText.loadingImage : text.imagePreviewUnavailable}
        text={imageSource.loading ? attachmentsText.waitFileLoad : text.imagePreviewUnavailableText}
      />
    );
  }

  if (mediaType.startsWith("video/")) {
    const video = storedVideoId(attachment);
    if (video) return <StoredVideo key={video} id={video} />;
    return attachment.previewUrl !== undefined ? (
      <video
        className="attachment-viewer__media"
        controls
        preload="metadata"
        src={attachment.previewUrl}
      />
    ) : (
      <ViewerUnavailable
        title={text.videoPreviewUnavailable}
        text={text.videoPreviewUnavailableText}
      />
    );
  }

  if (attachment.preview?.body.type === "redacted-text") {
    return <TextPreviewContent body={attachment.preview.body} preview={attachment.preview} />;
  }

  if (isTextPreviewAttachment(attachment) && attachment.preview !== undefined) {
    return <RemoteTextPreview preview={attachment.preview} />;
  }

  return (
    <ViewerUnavailable title={text.filePreviewUnavailable} text={text.filePreviewUnavailableText}>
      <dl className="attachment-viewer__metadata">
        <div>
          <dt>{text.source}</dt>
          <dd>{attachment.source}</dd>
        </div>
        <div>
          <dt>{text.storage}</dt>
          <dd>{attachment.retained ? text.saved : text.notSaved}</dd>
        </div>
        {attachment.preview !== undefined ? (
          <div>
            <dt>{uiTerms.sha256}</dt>
            <dd>{attachment.preview.sha256}</dd>
          </div>
        ) : null}
      </dl>
    </ViewerUnavailable>
  );
}

function RemoteTextPreview({ preview }: { preview: NonNullable<ResultAttachment["preview"]> }) {
  const [loadedPreview, setLoadedPreview] = useState<
    NonNullable<ResultAttachment["preview"]> | undefined
  >();
  const [failed, setFailed] = useState(false);
  const tooLarge = preview.originalBytes > preview.maxPreviewBytes;

  useEffect(() => {
    const controller = new AbortController();
    setLoadedPreview(undefined);
    setFailed(false);
    if (tooLarge) return () => controller.abort();
    void getJson<NonNullable<ResultAttachment["preview"]>>(
      `/api/v1/artifacts/${encodeURIComponent(preview.artifactId)}/preview`,
      { signal: controller.signal }
    )
      .then((value) => {
        if (!controller.signal.aborted) setLoadedPreview(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [preview.artifactId, tooLarge]);

  if (tooLarge) {
    return (
      <ViewerUnavailable
        title={text.fileTooLarge}
        text={attachmentsText.previewsAreAvailableFilesUp(formatFileSize(preview.maxPreviewBytes))}
      />
    );
  }

  if (loadedPreview?.body.type === "redacted-text") {
    return <TextPreviewContent body={loadedPreview.body} preview={loadedPreview} />;
  }

  return (
    <div className="attachment-viewer__text-state" role={failed ? "alert" : "status"}>
      <FileText aria-hidden="true" size={24} />
      <strong>
        {failed ? attachmentsText.couldntLoadThePreview : attachmentsText.loadingPreview}
      </strong>
      <span>
        {failed ? attachmentsText.tryOpeningPreviewAgain : attachmentsText.onlyShortSafeExcerptWill}
      </span>
    </div>
  );
}

function TextPreviewContent({
  body,
  preview
}: {
  body: Extract<NonNullable<ResultAttachment["preview"]>["body"], { type: "redacted-text" }>;
  preview: NonNullable<ResultAttachment["preview"]>;
}) {
  return (
    <div className="attachment-viewer__text-preview">
      <div className="attachment-viewer__text-meta">
        <span>{previewKindLabel(preview.kind)}</span>
        <span>
          {body.lineCount} {commonText.linesMany}
        </span>
        {body.redacted ? <span>{attachmentsText.secretsHidden}</span> : null}
        {body.truncated ? (
          <span>
            {commonText.showingTheFirst} {formatFileSize(preview.previewBytes)}
          </span>
        ) : null}
      </div>
      <pre className="attachment-viewer__text">{body.value}</pre>
    </div>
  );
}

function isTextPreviewAttachment(attachment: ResultAttachment): boolean {
  const kind = attachment.preview?.kind;
  return kind === "text" || kind === "json" || kind === "xml";
}

function previewKindLabel(kind: NonNullable<ResultAttachment["preview"]>["kind"]): string {
  if (kind === "json") return "JSON";
  if (kind === "xml") return "XML";
  return commonText.text;
}

function ViewerUnavailable({
  children,
  text: copy,
  title
}: {
  children?: ReactNode;
  text: string;
  title: string;
}) {
  return (
    <div className="attachment-viewer__empty">
      <Paperclip aria-hidden="true" size={28} />
      <strong>{title}</strong>
      <span>{copy}</span>
      {children}
    </div>
  );
}

function getAttachmentIcon(attachment: ResultAttachment) {
  const mediaType = attachment.mediaType.toLowerCase();

  if (mediaType.startsWith("image/")) {
    return <Image aria-hidden="true" size={18} />;
  }

  if (mediaType.startsWith("video/")) {
    return <PlaySquare aria-hidden="true" size={18} />;
  }

  if (mediaType.startsWith("text/") || isTextPreviewAttachment(attachment)) {
    return <FileText aria-hidden="true" size={18} />;
  }

  return <Paperclip aria-hidden="true" size={18} />;
}

async function downloadAttachment(attachment: ResultAttachment) {
  if (!canDownloadAttachment(attachment)) return;
  const video = storedVideoId(attachment);
  if (video) {
    const { url } = await videoSource(video);
    saveDownload(url, attachment.name);
    return;
  }
  const blob =
    attachment.preview?.body.type === "redacted-text"
      ? new Blob([attachment.preview.body.value], { type: "text/plain;charset=utf-8" })
      : attachment.previewUrl?.startsWith("data:") === true
        ? new Blob([dataUrlToArrayBuffer(attachment.previewUrl)], { type: attachment.mediaType })
        : await getBinary(
            `/api/v1/artifacts/${encodeURIComponent(attachment.preview!.artifactId)}/content`
          );
  const url = URL.createObjectURL(blob);
  try {
    saveDownload(url, attachment.name);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function saveDownload(url: string, name: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeDownloadName(name);
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const [, encoded = ""] = dataUrl.split(",", 2);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function safeDownloadName(name: string): string {
  const sanitized = name.replace(/[\\/:*?"<>|]+/g, "-").trim();
  return sanitized.length > 0 ? sanitized : "attachment";
}
