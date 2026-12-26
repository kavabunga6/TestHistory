import { formatFileSize } from "./unitFormatters.js";
import { commonText } from "./i18n/commonText.js";
export function sanitizeArchiveText(value: string, fallback: string): string {
  if (containsSensitiveArchiveText(value)) {
    return fallback;
  }

  return value;
}

export function formatBytes(bytes: number): string {
  return bytes > 0 ? formatFileSize(bytes) : commonText.unspecified;
}

function containsSensitiveArchiveText(value: string): boolean {
  return (
    /[A-Za-z]:\\|\\\\|\/Users\/|\/home\/|\/var\/|\/tmp\/|Downloads/i.test(value) ||
    /\b(token|bearer|secret|password|api[-_ ]?key|storage[-_ ]?key|storage[-_ ]?ref|signed[-_ ]?url)\b/i.test(
      value
    ) ||
    /https?:\/\/\S*(?:[?&](?:token|signature|x-amz-signature|sig|key|secret)=)/i.test(value) ||
    /(?:s3|gs|az|azure|minio|storage|blob):\/\//i.test(value)
  );
}
