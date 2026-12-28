import { expect, it } from "vitest";
import { nextBackupAt, validBackupSchedule } from "./backupSchedule.js";

const minute = 60_000;
const day = 1440 * minute;
const time = "03:00";
const timeZone = "UTC";
const daily = { kind: "daily", time, timeZone } as const;
const weekly = { ...daily, kind: "weekly", weekday: 1 } as const;
const schedule = { revision: "env-0", timing: daily, retentionDays: null };

it("validates the complete policy without coercing malformed input into retention or a schedule", () => {
  for (const timing of [
    { kind: "manual" },
    { kind: "interval", minutes: 1 },
    daily,
    weekly,
    { kind: "cron", expression: "*/10 7-19 * * MON-FRI", timeZone }
  ]) {
    expect(validBackupSchedule({ ...schedule, timing })).toBe(true);
    for (const extra of ["keyFile", "path", "delete", "scope", "cron"]) {
      expect(validBackupSchedule({ ...schedule, timing: { ...timing, [extra]: "secret" } })).toBe(
        false
      );
      expect(validBackupSchedule({ ...schedule, timing, [extra]: "secret" })).toBe(false);
    }
    for (const key of Object.keys(timing))
      expect(validBackupSchedule({ ...schedule, timing: { ...timing, [key]: undefined } })).toBe(
        false
      );
  }
  for (const value of [
    undefined,
    false,
    1,
    [],
    {},
    "env-0",
    { ...schedule, revision: "-".repeat(36) }
  ])
    expect(validBackupSchedule(value)).toBe(false);
  for (const value of [
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    -1,
    -0,
    0.5,
    1,
    1.1,
    7,
    8,
    3650,
    3651,
    44640,
    44641,
    "1",
    "30",
    true,
    false,
    [1],
    {}
  ]) {
    const number = typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
    expect(validBackupSchedule({ ...schedule, retentionDays: value })).toBe(
      value === null || (number && value <= 3650)
    );
    expect(validBackupSchedule({ ...schedule, timing: { kind: "interval", minutes: value } })).toBe(
      number && value <= 44640
    );
    expect(validBackupSchedule({ ...schedule, timing: { ...weekly, weekday: value } })).toBe(
      number && value <= 7
    );
  }
  for (const invalid of ["", "3:00", "03:60", "24:00", "12:00:00", "-0:01", "03:00Z", null, 300]) {
    expect(validBackupSchedule({ ...schedule, timing: { ...daily, time: invalid } })).toBe(false);
    expect(validBackupSchedule({ ...schedule, timing: { ...weekly, time: invalid } })).toBe(false);
  }
  for (const invalid of [
    "Europe/Unknown",
    "",
    "UTC+3",
    "../UTC",
    "UTC\n",
    "A".repeat(81),
    null,
    0
  ]) {
    expect(validBackupSchedule({ ...schedule, timing: { ...daily, timeZone: invalid } })).toBe(
      false
    );
  }
});

it("finds the first strictly future daily or ISO-weekly slot over generated dates, zones and boundaries", () => {
  const anchors = [
    ["UTC", 0],
    ["Asia/Kathmandu", 345],
    ["Pacific/Kiritimati", 840],
    ["America/Phoenix", -420]
  ] as const;
  const start = Date.UTC(2023, 11, 26);
  expect(nextBackupAt({ kind: "manual" }, start)).toBeUndefined();
  for (let i = 0; i < 350; i++) {
    const [zone, offset] = anchors[i % anchors.length]!;
    const hour = (i * 17) % 24,
      mins = (i * 13) % 60;
    const origin = start + i * 5 * day;
    const slot = origin + (hour * 60 + mins - offset) * minute;
    const localClock = [hour, mins].map((value) => String(value).padStart(2, "0")).join(":");
    const timing = { ...daily, timeZone: zone, time: localClock };
    const weekday = ((i * 3 + Math.floor(i / 7)) % 7) + 1;
    for (const delta of [-1, 0, 1]) {
      const after = slot + delta;
      expect(nextBackupAt(timing, after)).toBe(slot + (delta < 0 ? 0 : day));
      let expected = slot;
      while (
        expected <= after ||
        (new Date(expected + offset * minute).getUTCDay() || 7) !== weekday
      )
        expected += day;
      expect(nextBackupAt({ ...timing, kind: "weekly", weekday }, after)).toBe(expected);
      const minutes = 1 + ((i * 1009) % 44640);
      expect(nextBackupAt({ kind: "interval", minutes }, after)).toBe(after + minutes * minute);
    }
  }
});

it.each([
  ["America/New_York", "02:30", "2026-03-08T05:00Z", "2026-03-08T07:30Z"],
  ["America/New_York", "02:30", "2026-03-08T07:30Z", "2026-03-09T06:30Z"],
  ["Europe/Berlin", "02:30", "2026-10-24T23:59Z", "2026-10-25T00:30Z"],
  ["Europe/Berlin", "02:30", "2026-10-25T00:31Z", "2026-10-26T01:30Z"],
  ["Australia/Lord_Howe", "02:15", "2026-10-03T14:00Z", "2026-10-03T15:45Z"]
])(
  "shifts gaps forward and runs once in a fold in %s at %s after %s",
  (zone, localTime, after, expected) => {
    const timing = { ...daily, timeZone: zone, time: localTime };
    expect(validBackupSchedule({ ...schedule, timing })).toBe(true);
    expect(nextBackupAt(timing, Date.parse(after))).toBe(Date.parse(expected));
  }
);

it("skips the second occurrence of a repeated hour in a weekly schedule", () => {
  const timing = { ...weekly, weekday: 7, time: "02:30", timeZone: "Europe/Berlin" };
  expect(nextBackupAt(timing, Date.parse("2026-10-25T00:30Z"))).toBe(
    Date.parse("2026-11-01T01:30Z")
  );
});

it("keeps a shifted evening slot on the correct weekday across a midnight clock change", () => {
  const zone = "America/Nuuk";
  const midnight = Date.parse("2026-03-29T01:00Z");
  for (let i = 1; i < 60; i += 3) {
    const time = "23:" + String(i).padStart(2, "0");
    const expected = midnight + i * minute;
    for (const timing of [
      { ...daily, time, timeZone: zone },
      { ...weekly, weekday: 6, time, timeZone: zone }
    ]) {
      expect(nextBackupAt(timing, midnight)).toBe(expected);
      expect(nextBackupAt(timing, expected - 1)).toBe(expected);
      expect(nextBackupAt(timing, expected)).toBe(
        expected + (timing.kind === "daily" ? 23 : 167) * 60 * minute
      );
    }
  }
});
