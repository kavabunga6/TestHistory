import { useEffect, useState } from "react";
import { requestJson } from "./apiHttp.js";
import { attachmentsText } from "./i18n/attachmentsText.js";
import { commonText } from "./i18n/commonText.js";
import type { ResultAttachment } from "./m1Workspace.js";

export function storedVideoId(attachment: ResultAttachment) {
  const id = attachment.preview?.artifactId;
  if (
    !attachment.previewUrl &&
    id &&
    /^[a-f0-9]{64}$/.test(id) &&
    /^video\/(mp4|webm|quicktime)(;|$)/i.test(attachment.mediaType)
  )
    return id;
}

export async function videoSource(id: string, signal?: AbortSignal) {
  const url = "/api/v1/artifacts/" + encodeURIComponent(id) + "/playback";
  const timeout = AbortSignal.timeout(20000);
  const grant = await requestJson<{ expiresInSeconds: number }>(url, {
    method: "POST",
    credentials: "same-origin",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  if (
    !Number.isSafeInteger(grant.expiresInSeconds) ||
    grant.expiresInSeconds < 60 ||
    grant.expiresInSeconds > 3600
  )
    throw new Error("Invalid media grant");
  return { url, renewMs: (grant.expiresInSeconds - 30) * 1000 };
}

export function StoredVideo({ id }: { id: string }) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function renew() {
      try {
        const result = await videoSource(id, controller.signal);
        if (controller.signal.aborted) return;
        setUrl(result.url);
        timer = setTimeout(() => void renew(), result.renewMs);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    if (!error) void renew();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, error]);
  if (error) return <p role="alert">{attachmentsText.videoPreviewUnavailable}</p>;
  if (!url) return <p role="status">{commonText.loadingProgress}</p>;
  return (
    <video
      className="attachment-viewer__media"
      src={url}
      controls
      preload="metadata"
      onError={() => setError(true)}
    />
  );
}
