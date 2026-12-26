import { commonText } from "./i18n/commonText.js";
import { attachmentsText } from "./i18n/attachmentsText.js";
import { locale } from "./i18n/language.js";

const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false });
const size = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

export function formatDurationSeconds(
  duration: number,
  style: "compact" | "padded" = "compact"
): string {
  if (duration < 1) return commonText.milliseconds(Math.round(duration * 1000));
  if (duration < 60) return commonText.seconds(decimal.format(duration));
  const seconds = Math.round(duration);
  const remainder = String(seconds % 60).padStart(style === "padded" ? 2 : 1, "0");
  return commonText.minutesAndSeconds(Math.floor(seconds / 60), remainder);
}

export function formatFileSize(bytes: number | undefined): string {
  if (bytes === undefined) return attachmentsText.sizeUnknown;
  if (bytes < 1024) return commonText.bytes(bytes);
  if (bytes < 1024 ** 2) return attachmentsText.kb(size.format(bytes / 1024));
  if (bytes < 1024 ** 3) return attachmentsText.mb(size.format(bytes / 1024 ** 2));
  return attachmentsText.gb(size.format(bytes / 1024 ** 3));
}
