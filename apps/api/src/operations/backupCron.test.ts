import type { BackupCronIssue } from "@testhistory/contracts";
import { expect, it } from "vitest";
import { nextBackupAt, previewBackupCron, validBackupSchedule } from "./backupSchedule.js";

const minute = 60_000;
const day = 1440 * minute;
const start = Date.parse("2026-01-05T00:00:00Z");
const cron = (expression: string, timeZone = "UTC") =>
  ({ kind: "cron", expression, timeZone }) as const;
const valid = (timing: unknown) =>
  validBackupSchedule({ revision: "env-0", timing, retentionDays: null });

it("rejects malformed, impossible and out-of-bounds inputs in both preview and save", () => {
  function rejected(timing: unknown, issue: BackupCronIssue) {
    expect(valid(timing)).toBe(false);
    expect(previewBackupCron(timing, start)).toEqual({ issue });
  }
  for (const expression of [
    "",
    "*",
    "* * * *",
    "0 0 3 * * *",
    "@daily",
    "0 3 * * * /bin/example",
    "0 3 * * *\n",
    "0 3 * * *\0",
    "  ".repeat(128) + "0 3 * * *",
    "TZ=UTC 0 3 * * *",
    "0 3 ? * MON",
    null,
    true,
    42,
    [],
    {}
  ])
    rejected({ ...cron(""), expression }, "syntax");
  for (const input of [
    null,
    undefined,
    {},
    false,
    "0 0 * * *",
    { ...cron("* * * * *"), path: "untrusted" },
    { ...cron("* * * * *"), kind: "weekly" }
  ])
    rejected(input, "syntax");
  for (const zone of ["", "Bogus/Zone", "../UTC", "-01:00"])
    rejected(cron("0 9 * * *", zone), "timeZone");
  const fields: Array<[BackupCronIssue, string[]]> = [
    ["minute", ["60", "-1", "1,,2", "10-9", "*/0", "*/61", "0-59/", "*/1/2", "*,", "1.5", "MON"]],
    ["hour", ["24", "0-24", "*/25", "JAN", "0-10-12"]],
    ["monthDay", ["0", "32", "3-0", "*/32", "1W"]],
    ["month", ["0", "13", "NOV-FEB", "JANUARY", "0-3", "FOO"]],
    ["weekDay", ["8", "9", "SUN-FUN", "day", "FRI-MON", "-1", "MON#2"]]
  ];
  for (const [index, [issue, invalid]] of fields.entries()) {
    for (const token of invalid) {
      const parts = ["*", "*", "*", "*", "*"];
      parts[index] = token;
      rejected(
        cron(parts.join(" ")),
        token.includes(".") || token.includes("#") ? "syntax" : issue
      );
    }
  }
  for (const expression of ["0 0 30 2 *", "0 0 31 4,6,9,11 *", "* * 30,31 FEB */2"])
    rejected(cron(expression), "date");
});

it("supports names, lists, ranges, steps, both Sunday values and either explicit day field", () => {
  function preview(expression: string, dates: string[]) {
    const timing = cron(expression);
    expect(valid(timing)).toBe(true);
    expect(previewBackupCron(timing, start)).toEqual({
      calculatedAt: new Date(start).toISOString(),
      runs: dates.map((d) => new Date(d + "Z").toISOString())
    });
  }
  preview("  0,15,45\t8-18/2   *  jan,mar mon-Fri  ", [
    "2026-01-05T08:00",
    "2026-01-05T08:15",
    "2026-01-05T08:45"
  ]);
  for (const sunday of ["0", "7", "Sun", "0,7", "SUN,7"])
    preview("0 3 * * " + sunday, ["2026-01-11T03:00", "2026-01-18T03:00", "2026-01-25T03:00"]);
  preview("0 6 1,15 * FRI", ["2026-01-09T06:00", "2026-01-15T06:00", "2026-01-16T06:00"]);
  preview("00 06 31 feb MON", ["2026-02-02T06:00", "2026-02-09T06:00", "2026-02-16T06:00"]);
  preview("0 0 1 */2 *", ["2026-03-01T00:00", "2026-05-01T00:00", "2026-07-01T00:00"]);
  preview("*/20 0-23/3 * * 1-5", ["2026-01-05T00:20", "2026-01-05T00:40", "2026-01-05T03:00"]);
  preview("*/15 * */2 * MON", ["2026-01-05T00:15", "2026-01-05T00:30", "2026-01-05T00:45"]);
  expect(previewBackupCron(cron("59 23 29 feb *"), Date.parse("2096-02-29T23:59Z"))).toEqual({
    calculatedAt: "2096-02-29T23:59:00.000Z",
    runs: ["2104-02-29T23:59:00.000Z", "2108-02-29T23:59:00.000Z", "2112-02-29T23:59:00.000Z"]
  });
});

it("agrees with an independent minute scan for generated schedules and anchor dates", () => {
  const zones = [
    ["UTC", 0],
    ["Asia/Kathmandu", 345],
    ["America/Phoenix", -420],
    ["Pacific/Kiritimati", 840]
  ] as const;
  for (let i = 0; i < 96; i++) {
    const [zone, offset] = zones[i % zones.length]!;
    const after = start + day * i * 19 + minute * ((37 * i) % 1440) + (i % 3) - 1;
    const every = (i % 23) + 1;
    const from = i % 12;
    const step = (i % 5) + 1;
    const weekday = (i * 17) % 7;
    const timing = cron("*/" + every + " " + from + "-23/" + step + " * * " + weekday, zone);
    const expected: string[] = [];
    const first = (Math.floor(after / minute) + 1) * minute;
    for (let at = first; at < first + 15 * day && expected.length < 3; at += minute) {
      const wall = new Date(at + offset * minute);
      const hour = wall.getUTCHours();
      if (
        wall.getUTCDay() === weekday &&
        hour >= from &&
        (hour - from) % step === 0 &&
        wall.getUTCMinutes() % every === 0
      )
        expected.push(new Date(at).toISOString());
    }
    expect(expected).toHaveLength(3);
    expect(previewBackupCron(timing, after)).toEqual({
      calculatedAt: new Date(after).toISOString(),
      runs: expected
    });
    let previous = after;
    for (const instant of expected) {
      const next = nextBackupAt(timing, previous)!;
      expect(next).toBeGreaterThan(previous);
      expect(next).toBe(Date.parse(instant));
      previous = next;
    }
  }
});

it("keeps all pending slots when the spring gap crosses midnight in Nuuk", () => {
  const timing = cron("15,45 23 * * SAT", "America/Nuuk");
  const after = Date.parse("2026-03-29T00:55:00Z");
  const runs = ["2026-03-29T01:15:00.000Z", "2026-03-29T01:45:00.000Z", "2026-04-05T00:15:00.000Z"];
  const calculatedAt = new Date(after).toISOString();
  expect(previewBackupCron(timing, after)).toEqual({ calculatedAt, runs });
  for (let i = 0; i < 60; i++) {
    const anchor = Date.parse("2026-03-29T01:00Z") + i * minute;
    expect(nextBackupAt(timing, anchor)).toBe(Date.parse(runs[i < 15 ? 0 : i < 45 ? 1 : 2]!));
  }
  // The missing Saturday 23:15 and Sunday 00:15 resolve to the same instant.
  expect(previewBackupCron(cron("15,45 0,23 * * *", "America/Nuuk"), after)).toEqual({
    calculatedAt,
    runs: [runs[0], runs[1], "2026-03-30T00:15:00.000Z"]
  });
});

it("matches existing calendar schedules across generated DST boundaries and avoids duplicate triggers", () => {
  const transitions = [
    ["Europe/Berlin", "2026-10-25T00:00Z"],
    ["America/New_York", "2026-03-08T07:00Z"],
    ["Australia/Lord_Howe", "2026-10-03T15:30Z"]
  ] as const;
  for (const [timeZone, at] of transitions) {
    for (let i = 0; i < 84; i++) {
      const after = Date.parse(at) + (i - 42) * 7 * minute;
      const hour = i % 5,
        minutes = (i * 13) % 60;
      const time = [hour, minutes].map((n) => String(n).padStart(2, "0")).join(":");
      const weekly = i % 2 === 0;
      const calendar = weekly
        ? ({ kind: "weekly", weekday: 7, time, timeZone } as const)
        : ({ kind: "daily", time, timeZone } as const);
      const timing = cron(minutes + " " + hour + " * * " + (weekly ? "0" : "*"), timeZone);
      expect(nextBackupAt(timing, after)).toBe(nextBackupAt(calendar, after));
    }
  }
  expect(
    previewBackupCron(cron("0,30 2,3 * * *", "America/New_York"), Date.parse("2026-03-08T06:59Z"))
  ).toEqual({
    calculatedAt: "2026-03-08T06:59:00.000Z",
    runs: ["2026-03-08T07:00:00.000Z", "2026-03-08T07:30:00.000Z", "2026-03-09T06:00:00.000Z"]
  });
  expect(
    previewBackupCron(cron("0,30 2,3 * * *", "Europe/Berlin"), Date.parse("2026-10-25T00:00Z"))
  ).toEqual({
    calculatedAt: "2026-10-25T00:00:00.000Z",
    runs: ["2026-10-25T00:30:00.000Z", "2026-10-25T02:00:00.000Z", "2026-10-25T02:30:00.000Z"]
  });
});
