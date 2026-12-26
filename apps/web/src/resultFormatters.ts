import { locale } from "./i18n/language.js";
import type { TestCaseHistoryPoint } from "./m1WorkspaceTypes.js";

const historyDateFormat = new Intl.DateTimeFormat(locale, {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit"
});

export function formatHistoryDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return historyDateFormat.format(date);
}

const shortHistoryDateFormat = new Intl.DateTimeFormat(locale, {
  day: "2-digit",
  month: "2-digit"
});

function formatShortHistoryDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return shortHistoryDateFormat.format(date);
}

export function formatHistoryRailLabel(point: TestCaseHistoryPoint): string {
  if (point.startedAt) {
    return formatShortHistoryDate(point.startedAt);
  }

  if (point.launchName.trim().length > 0) {
    return point.launchName;
  }

  return `#${point.attempt}`;
}

export function uniqueStrings(values: Array<string | undefined>): string[] {
  return Array.from(
    new Set(values.filter((value): value is string => value !== undefined && value.trim() !== ""))
  );
}

export function isExternalUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}
