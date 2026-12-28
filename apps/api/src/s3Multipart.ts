import type { ArtifactObjectStorePort } from "@testhistory/artifacts";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  type CompletedPart,
  type S3Client
} from "@aws-sdk/client-s3";

type StreamObject = Parameters<NonNullable<ArtifactObjectStorePort["putObjectStream"]>>[0];
const request = () => ({ abortSignal: AbortSignal.timeout(60000) });
const cleanup = { retried: 0, unconfirmed: 0 };

// Process totals only. Never retain object keys, upload IDs or provider errors.
export function multipartCleanupStats() {
  return { ...cleanup };
}

async function abortUpload(
  client: Pick<S3Client, "send">,
  location: { Bucket: string; Key: string; UploadId: string }
) {
  // A conditional completion may be rejected before the request body was
  // consumed. MinIO then resets the next request on that keep-alive socket.
  // Retrying cancellation by upload ID cannot affect a completed object.
  const abortSignal = AbortSignal.timeout(15000);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await client.send(new AbortMultipartUploadCommand(location), { abortSignal });
      return;
    } catch (error) {
      const failure = error as {
        code?: string;
        name?: string;
        $metadata?: { httpStatusCode?: number };
      } | null;
      const status = failure?.$metadata?.httpStatusCode;
      if (failure?.name === "NoSuchUpload") return;
      const retryable =
        status === undefined
          ? failure?.name === "TimeoutError" ||
            ["ECONNRESET", "EPIPE", "ETIMEDOUT", "ECONNREFUSED", "EAI_AGAIN"].includes(
              failure?.code ?? ""
            )
          : [408, 429, 500, 502, 503, 504].includes(status);
      if (attempt || abortSignal.aborted || !retryable) {
        cleanup.unconfirmed++;
        return;
      }
      cleanup.retried++;
    }
  }
}

// Keep one part in flight. AWS requires at least 5 MiB for non-final parts.
// Buffers are never mutated after they have been passed to the SDK.
export async function uploadMultipart(
  client: Pick<S3Client, "send">,
  target: { Bucket: string; Key: string; Metadata: Record<string, string> },
  object: StreamObject,
  createOnly = false
) {
  const { Bucket, Key } = target;
  const { body, storedBytes } = object;
  // The input can fail before the provider has allocated an upload. Async iteration
  // rethrows the stored stream error once we start reading the first part.
  const pendingError = () => undefined;
  body.once("error", pendingError);
  let uploadId: string | undefined;
  try {
    const created = await client.send(
      new CreateMultipartUploadCommand({
        ...target,
        ...(object.contentType ? { ContentType: object.contentType } : {})
      }),
      request()
    );
    uploadId = created.UploadId;
    if (!uploadId) throw new Error("Missing multipart identifier");
    const location = { Bucket, Key, UploadId: uploadId };
    const parts: CompletedPart[] = [];
    const capacity = Math.max(8 * 1024 * 1024, Math.ceil(storedBytes / 10000));
    let offset = 0;
    let used = 0;
    let part = Buffer.allocUnsafe(Math.min(capacity, storedBytes));
    for await (const bytes of body) {
      if (!Buffer.isBuffer(bytes) || offset + bytes.length > storedBytes)
        throw new Error("Invalid multipart content");
      let cursor = 0;
      while (cursor < bytes.length) {
        const size = Math.min(part.length - used, bytes.length - cursor);
        bytes.copy(part, used, cursor, cursor + size);
        used += size;
        cursor += size;
        offset += size;
        if (used === part.length) {
          const PartNumber = parts.length + 1;
          const { ETag } = await client.send(
            new UploadPartCommand({
              ...location,
              PartNumber,
              Body: part,
              ContentLength: part.length
            }),
            request()
          );
          if (!ETag) throw new Error("Missing multipart receipt");
          parts.push({ ETag, PartNumber });
          part = Buffer.allocUnsafe(Math.min(capacity, storedBytes - offset));
          used = 0;
        }
      }
    }
    if (!parts.length || offset !== storedBytes) throw new Error("Multipart length mismatch");
    await client.send(
      new CompleteMultipartUploadCommand({
        ...location,
        MultipartUpload: { Parts: parts },
        ...(createOnly ? { IfNoneMatch: "*" } : {})
      }),
      request()
    );
    return { key: object.key, storedBytes, writtenAt: new Date().toISOString() };
  } catch (error) {
    if (uploadId) await abortUpload(client, { Bucket, Key, UploadId: uploadId });
    throw error;
  } finally {
    body.destroy();
    body.off("error", pendingError);
  }
}
