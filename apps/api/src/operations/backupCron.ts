import { backupScheduleLimits, type BackupCronIssue } from "@testhistory/contracts";

const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const weekdays = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const monthLengths = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function field(raw: string, min: number, max: number, names?: string[]) {
  function value(input: string) {
    if (/^\d{1,2}$/.test(input)) return Number(input);
    return names ? names.indexOf(input.toUpperCase()) + min : NaN;
  }

  const result = new Set<number>();
  for (const token of raw.split(",")) {
    const parts = token.split("/");
    const base = parts[0]!;
    if (parts.length > 2 || !base) return;
    let step = 1;
    if (parts[1] !== undefined) {
      if (!/^\d{1,2}$/.test(parts[1]) || (base !== "*" && !base.includes("-"))) return;
      step = Number(parts[1]);
      if (step < 1 || step > max - min + 1) return;
    }
    const ends = base.split("-");
    if (ends.length > 2) return;
    const start = base === "*" ? min : value(ends[0]!);
    const end = base === "*" ? max : ends[1] === undefined ? start : value(ends[1]);
    if (!(min <= start && start <= end && end <= max)) return;
    for (let i = start; i <= end; i += step) result.add(i);
  }
  return result;
}

export type CronPattern = {
  hours: number[];
  minutes: number[];
  matchesDate: (date: Date) => boolean;
};

// Only parse the five schedule fields. No seconds, command, inline zone or macros.
export function parseBackupCron(expression: unknown): CronPattern | BackupCronIssue {
  if (
    typeof expression !== "string" ||
    expression.length > backupScheduleLimits.maxCronLength ||
    !/^[a-zA-Z0-9*/,\t -]+$/.test(expression)
  )
    return "syntax";
  const parts = expression.trim().split(/[ \t]+/);
  if (parts.length !== 5) return "syntax";
  const minutes = field(parts[0]!, 0, 59);
  if (!minutes) return "minute";
  const hours = field(parts[1]!, 0, 23);
  if (!hours) return "hour";
  const days = field(parts[2]!, 1, 31);
  if (!days) return "monthDay";
  const inMonths = field(parts[3]!, 1, 12, months);
  if (!inMonths) return "month";
  const onWeekdays = field(parts[4]!, 0, 7, weekdays);
  if (!onWeekdays) return "weekDay";
  if (onWeekdays.has(7)) onWeekdays.add(0);

  // With two explicit day restrictions either day field may match. A wildcard
  // (including a stepped one) instead filters the other field.
  const either = !parts[2]!.includes("*") && !parts[4]!.includes("*");
  if (
    !either &&
    !Array.from(inMonths).some((month) => monthLengths[month - 1]! >= Math.min(...days))
  )
    return "date";
  return {
    hours: [...hours].sort((a, b) => a - b),
    minutes: [...minutes].sort((a, b) => a - b),
    matchesDate(date) {
      if (!inMonths.has(date.getUTCMonth() + 1)) return false;
      const byDay = days.has(date.getUTCDate());
      const byWeekday = onWeekdays.has(date.getUTCDay());
      return either ? byDay || byWeekday : byDay && byWeekday;
    }
  };
}
