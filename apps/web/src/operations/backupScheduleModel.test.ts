import type { BackupSchedule, BackupTiming } from "@testhistory/contracts";
import { expect, it } from "vitest";
import {
  chooseFrequency,
  describeTiming,
  previewRun,
  draftErrors,
  nextRun,
  scheduleDraft,
  toSchedule,
  units,
  weekdays,
  zones
} from "./backupScheduleModel.js";

const calendar = { time: "23:59", timeZone: "Asia/Kathmandu" };
const original: BackupSchedule = {
  revision: "env-0",
  timing: { kind: "manual" },
  retentionDays: null
};

it("round-trips saved choices in the editor across generated times, weekdays and interval boundaries", () => {
  const timings: BackupTiming[] = [
    { kind: "manual" },
    { kind: "daily", ...calendar },
    { kind: "cron", expression: "10,40 */3 * * MON-FRI", timeZone: "UTC" }
  ];
  for (const { number: weekday } of weekdays)
    timings.push({ kind: "weekly", weekday, ...calendar });
  for (const minutes of [
    1,
    59,
    60,
    61,
    90,
    120,
    1440,
    2880,
    44640,
    ...Array.from({ length: 133 }, (_, i) => 1 + ((i * 431) % 44640))
  ])
    timings.push({ kind: "interval", minutes });
  for (const timing of timings) {
    for (const retentionDays of [1, 3650, null]) {
      const policy = { ...original, timing, retentionDays };
      const draft = scheduleDraft(policy);
      expect(Object.values(draftErrors(draft)).every((v) => !v)).toBe(true);
      expect(toSchedule(policy, draft)).toEqual(policy);
      expect(describeTiming(timing).length).toBeGreaterThan(0);
      if (timing.kind === "cron") expect(describeTiming(timing)).toBe(timing.expression);
    }
  }
  const instant = "2026-01-02T18:14:00Z";
  expect(nextRun(instant, "Unknown/Zone")).toBe(nextRun(instant, "UTC") + " UTC");
  expect(new Set(weekdays.map((d) => d.name)).size).toBe(7);
  expect(zones(calendar.timeZone)).toContain("UTC");
  expect(zones(calendar.timeZone)[0]).toBe(calendar.timeZone);
  expect(nextRun("2026-01-02T18:14:00Z", calendar.timeZone)).toMatch(/(?:11|23):59/);
});

it("converts the selected calendar time to cron and preserves an explicitly typed draft", () => {
  for (let i = 0; i < 80; i++) {
    const hour = (i * 17) % 24,
      minute = (i * 19) % 60,
      weekday = (i % 7) + 1;
    const time = [hour, minute].map((n) => String(n).padStart(2, "0")).join(":");
    const timing =
      i % 2
        ? ({ kind: "weekly", time, weekday, timeZone: "UTC" } as const)
        : ({ kind: "daily", time, timeZone: "UTC" } as const);
    const draft = scheduleDraft({ ...original, timing });
    const converted = { ...draft, ...chooseFrequency(draft, "cron") };
    expect(toSchedule(original, converted).timing).toEqual({
      kind: "cron",
      timeZone: "UTC",
      expression: minute + " " + hour + " * * " + (i % 2 ? weekday : "*")
    });
    const expression = "  */15    8-20 * * 1-5 ";
    const other = { ...converted, expression, ...chooseFrequency(converted, "manual") };
    const returned = { ...other, ...chooseFrequency(other, "cron") };
    expect(returned.expression).toBe(expression);
    expect(toSchedule(original, returned).timing).toMatchObject({
      expression: "*/15 8-20 * * 1-5"
    });
  }
  const instant = "2028-02-29T03:30:00Z";
  const { time, date } = previewRun(instant, "Asia/Kathmandu");
  expect(time).toContain("9:15");
  expect(date).toContain("2028");
  expect(previewRun(instant, "Unknown/Zone").time).toMatch(/UTC$/);
});

it("disables invalid input while allowing unlimited storage and a safe switch back to manual mode", () => {
  const draft = { ...scheduleDraft(original), kind: "interval" as const };
  for (const { factor } of units) {
    const max = Math.floor(44640 / factor);
    for (const interval of ["", "0", "-1", "1.5", "3e2", " 5", String(max + 1)])
      expect(draftErrors({ ...draft, factor, interval }).interval).toBeTruthy();
    for (const interval of ["1", String(max)]) {
      const current = { ...draft, factor, interval };
      expect(draftErrors(current).interval).toBe("");
      expect(toSchedule(original, current).timing).toEqual({
        kind: "interval",
        minutes: Number(interval) * factor
      });
    }
  }
  for (const days of ["0", "-3", "1.5", "2e4", "3651"]) {
    expect(draftErrors({ ...draft, days }).days).toBeTruthy();
    const manual = { ...draft, kind: "manual" as const, days };
    expect(draftErrors(manual).days).toBe("");
    expect(toSchedule(original, manual)).toEqual(original);
  }
  expect(toSchedule(original, draft).retentionDays).toBeNull();
  expect(draftErrors({ ...draft, kind: "daily", time: "" }).time).toBeTruthy();
  expect(draftErrors({ ...draft, kind: "weekly", time: "" }).time).toBeTruthy();
});
