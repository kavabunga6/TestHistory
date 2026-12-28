import {
  backupScheduleLimits,
  type BackupSchedule,
  type BackupTiming
} from "@testhistory/contracts";
import { backupText } from "../i18n/backupText.js";
import { locale } from "../i18n/language.js";
import { formatElapsed } from "./serverFormatters.js";

const day = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
export const weekdays = Array.from({ length: 7 }, (_, index) => {
  const date = Date.UTC(2024, 0, index + 1);
  return { number: index + 1, name: day.format(date), short: shortDay.format(date) };
});
export const frequency: Record<BackupTiming["kind"], string> = {
  manual: backupText.manual,
  interval: backupText.interval,
  daily: backupText.daily,
  weekly: backupText.weekly,
  cron: backupText.cron
};

export function describeTiming(timing: BackupTiming) {
  switch (timing.kind) {
    case "manual":
      return backupText.manual;
    case "interval":
      return backupText.each(formatElapsed(timing.minutes * 60));
    case "cron":
      return timing.expression;
    case "daily":
      return backupText.dailyAt(timing.time);
    case "weekly":
      return backupText.weeklyAt(weekdays[timing.weekday - 1]!.short, timing.time);
  }
}

export function nextRun(instant: string, timeZone?: string, showYear = false) {
  return formatRun(instant, timeZone, {
    day: "numeric",
    month: "short",
    ...(showYear && { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function previewRun(instant: string, timeZone: string) {
  return {
    date: formatRun(instant, timeZone, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric"
    }),
    time: formatRun(instant, timeZone, { hour: "2-digit", minute: "2-digit" })
  };
}

function draftTiming(draft: ScheduleDraft): BackupTiming {
  const { kind, time, timeZone, weekday } = draft;
  switch (kind) {
    case "interval":
      return { kind, minutes: Number(draft.interval) * draft.factor };
    case "daily":
      return { kind, time, timeZone };
    case "weekly":
      return { kind, time, timeZone, weekday };
    case "cron":
      return {
        kind,
        expression: (draft.expression ?? "").trim().replace(/[ \t]+/g, " "),
        timeZone
      };
    case "manual":
      return { kind };
  }
}

function formatRun(
  instant: string,
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions
) {
  const date = new Date(instant);
  try {
    return new Intl.DateTimeFormat(locale, { ...options, ...(timeZone && { timeZone }) }).format(
      date
    );
  } catch {
    // The browser's time zone database may predate the server's.
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(date) + " UTC";
  }
}

export function zones(current: string) {
  return [
    ...new Set([
      current,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      "UTC",
      ...(Intl.supportedValuesOf?.("timeZone") ?? [])
    ])
  ];
}

export const units = [
  { factor: 1, label: backupText.minutes },
  { factor: 60, label: backupText.hours },
  { factor: 1440, label: backupText.days }
];

export function scheduleDraft({ timing, retentionDays }: BackupSchedule) {
  const minutes = timing.kind === "interval" ? timing.minutes : 360;
  const factor = minutes % 1440 === 0 ? 1440 : minutes % 60 === 0 ? 60 : 1;
  return {
    kind: timing.kind,
    time: "time" in timing ? timing.time : "03:00",
    timeZone:
      "timeZone" in timing ? timing.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone,
    weekday: timing.kind === "weekly" ? timing.weekday : 1,
    expression: timing.kind === "cron" ? timing.expression : undefined,
    interval: String(minutes / factor),
    factor,
    days: retentionDays === null ? "" : String(retentionDays)
  };
}
export type ScheduleDraft = ReturnType<typeof scheduleDraft>;

export function chooseFrequency(draft: ScheduleDraft, kind: BackupTiming["kind"]) {
  if (kind !== "cron" || draft.expression !== undefined) return { kind };
  const [hour, minute] = (draft.time || "03:00").split(":").map(Number);
  const day = draft.kind === "weekly" ? draft.weekday : "*";
  return { kind, expression: minute + " " + hour + " * * " + day };
}

function integer(input: string, max: number) {
  return /^\d+$/.test(input) && Number(input) >= 1 && Number(input) <= max;
}
export function draftErrors(draft: ScheduleDraft) {
  const maxInterval = Math.floor(backupScheduleLimits.maxIntervalMinutes / draft.factor);
  const maxDays = backupScheduleLimits.maxRetentionDays;
  return {
    days:
      draft.kind !== "manual" && draft.days !== "" && !integer(draft.days, maxDays)
        ? backupText.bounds(maxDays)
        : "",
    interval:
      draft.kind === "interval" && !integer(draft.interval, maxInterval)
        ? backupText.bounds(maxInterval)
        : "",
    time:
      (draft.kind === "weekly" || draft.kind === "daily") && !draft.time
        ? backupText.timeRequired
        : ""
  };
}
export function toSchedule(original: BackupSchedule, draft: ScheduleDraft): BackupSchedule {
  const { kind, days } = draft;
  return {
    revision: original.revision,
    timing: draftTiming(draft),
    retentionDays: kind === "manual" ? original.retentionDays : days ? Number(days) : null
  };
}
