import {
  backupScheduleLimits,
  type BackupCronIssue,
  type BackupCronPreview,
  type BackupSchedule,
  type BackupTiming
} from "@testhistory/contracts";
import { parseBackupCron, type CronPattern } from "./backupCron.js";

const minute = 60_000;
const day = 1440 * minute;
type Calendar = { pattern: CronPattern; format: Intl.DateTimeFormat };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && !!value && !Array.isArray(value);
}

export function validRevision(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(?:env-\d{1,5}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(value)
  );
}

function integer(value: unknown, maximum: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maximum;
}

function clock(timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });
}

function validClock(value: unknown) {
  if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_+./-]{0,79}$/.test(value)) return;
  try {
    return clock(value);
  } catch {
    return;
  }
}

function cronTiming(value: unknown): Calendar | BackupCronIssue {
  if (!record(value) || value.kind !== "cron" || Object.keys(value).length !== 3) return "syntax";
  const pattern = parseBackupCron(value.expression);
  if (typeof pattern === "string") return pattern;
  const format = validClock(value.timeZone);
  return format ? { pattern, format } : "timeZone";
}

function validTiming(timing: unknown): timing is BackupTiming {
  if (!record(timing)) return false;
  const count = Object.keys(timing).length;
  if (timing.kind === "manual") return count === 1;
  if (timing.kind === "interval")
    return count === 2 && integer(timing.minutes, backupScheduleLimits.maxIntervalMinutes);
  if (timing.kind === "cron") return typeof cronTiming(timing) !== "string";
  if (timing.kind === "weekly") {
    if (count !== 4 || !integer(timing.weekday, 7)) return false;
  } else if (timing.kind !== "daily" || count !== 3) return false;
  return (
    typeof timing.time === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timing.time) &&
    !!validClock(timing.timeZone)
  );
}

// Reject rather than coerce inputs such as false, zero or "30" into a deletion policy.
export function validBackupSchedule(value: unknown): value is BackupSchedule {
  return (
    record(value) &&
    Object.keys(value).length === 3 &&
    validRevision(value.revision) &&
    validTiming(value.timing) &&
    (value.retentionDays === null ||
      integer(value.retentionDays, backupScheduleLimits.maxRetentionDays))
  );
}

function wallTime(format: Intl.DateTimeFormat, at: number) {
  const values = Object.fromEntries(
    format.formatToParts(at).map(({ type, value }) => [type, Number(value)])
  );
  return Date.UTC(values.year!, values.month! - 1, values.day!, values.hour!, values.minute!);
}

// The day's two offsets also cover skipped and repeated local times. In a fold
// the earlier offset wins. In a gap it advances the clock by the size of the gap.
function instant(format: Intl.DateTimeFormat, wall: number, before: number, later: number) {
  const first = wall - before;
  if (before === later || wallTime(format, first) === wall) return first;
  const second = wall - later;
  return wallTime(format, second) === wall ? second : first;
}

function fixedTime(timing: Extract<BackupTiming, { time: string }>): Calendar {
  const [hour, minuteOfHour] = timing.time.split(":").map(Number);
  return {
    format: clock(timing.timeZone),
    pattern: {
      hours: [hour!],
      minutes: [minuteOfHour!],
      matchesDate: (date) => timing.kind === "daily" || (date.getUTCDay() || 7) === timing.weekday
    }
  };
}

// Search calendar dates, never every elapsed minute. One Gregorian cycle bounds
// the search even for a leap day paired with a stepped weekday field.
function nextLocalSlot({ pattern, format }: Calendar, after: number) {
  const local = new Date(wallTime(format, after));
  // A gap can cross midnight. Yesterday's shifted slots may still be pending,
  // interleaved with today's ordinary slots (e.g. 23:45 and 00:15 in Nuuk).
  local.setUTCHours(-24, 0, 0, 0);
  let next = Infinity;
  for (let i = -1; i <= 146097; i++, local.setUTCDate(local.getUTCDate() + 1)) {
    const start = local.getTime();
    if (start - day >= next) return next;
    if (!pattern.matchesDate(local)) continue;
    const before = wallTime(format, start - day) - (start - day);
    const later = wallTime(format, start + 2 * day) - (start + 2 * day);
    const minOffset = Math.min(before, later);
    const maxOffset = Math.max(before, later);
    if (start + day - minOffset <= after) continue;
    for (const hour of pattern.hours) {
      for (const minuteOfHour of pattern.minutes) {
        const wall = start + (hour * 60 + minuteOfHour) * minute;
        // Across a spring gap a later wall time may actually run earlier. Compare
        // all candidates in the offset window and coalesce coincident slots.
        if (wall - minOffset <= after) continue;
        if (wall - maxOffset >= next) return next;
        const at = instant(format, wall, before, later);
        if (at > after && at < next) next = at;
      }
    }
    if (next <= start + day - maxOffset) return next;
  }
  return Number.isFinite(next) ? next : undefined;
}

export function previewBackupCron(input: unknown, after = Date.now()): BackupCronPreview {
  const cron = cronTiming(input);
  if (typeof cron === "string") return { issue: cron };
  const calculatedAt = new Date(after).toISOString();
  const runs: string[] = [];
  for (let i = 0; i < backupScheduleLimits.previewCount; i++) {
    const at = nextLocalSlot(cron, after);
    if (at === undefined) return { issue: "date" };
    runs.push(new Date(at).toISOString());
    after = at;
  }
  return { calculatedAt, runs };
}

export function nextBackupAt(timing: BackupTiming, after: number): number | undefined {
  switch (timing.kind) {
    case "manual":
      return undefined;
    case "interval":
      return after + timing.minutes * minute;
    case "cron": {
      const cron = cronTiming(timing);
      return typeof cron === "string" ? undefined : nextLocalSlot(cron, after);
    }
    default:
      return nextLocalSlot(fixedTime(timing), after);
  }
}
