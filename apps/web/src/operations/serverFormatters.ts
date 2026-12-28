import type { BackupListItem } from "@testhistory/contracts";
import { commonText } from "../i18n/commonText.js";
import { locale } from "../i18n/language.js";
import { serverText } from "../i18n/serverText.js";
import { formatDurationSeconds, formatFileSize } from "../unitFormatters.js";

export const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
export const milliseconds = (value: number) => commonText.milliseconds(decimal.format(value));

export function formatElapsed(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return commonText.unspecified;
  if (seconds < 60) return formatDurationSeconds(seconds);
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  return [
    days ? serverText.days(days) : "",
    hours ? serverText.hours(hours) : "",
    minutes % 60 ? serverText.minutes(minutes % 60) : ""
  ]
    .filter(Boolean)
    .join(" ");
}

const backupDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" });
export function formatBackup({ id, summary }: BackupListItem) {
  const created = backupDate.format(new Date(summary.createdAt));
  const reference = "#" + id.slice(-8);
  return {
    id,
    created,
    reference,
    caption: created + " " + reference,
    size: formatFileSize(summary.storedBytes + summary.snapshotBytes)
  };
}
