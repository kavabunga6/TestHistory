import { expect, it } from "vitest";
import { commonText } from "../i18n/commonText.js";
import { serverText } from "../i18n/serverText.js";
import { formatElapsed } from "./serverFormatters.js";

it("shows missing timestamps safely and drops empty units at time boundaries", () => {
  for (const seconds of [-1, Number.NaN, Infinity]) {
    expect(formatElapsed(seconds)).toBe(commonText.unspecified);
  }
  expect(formatElapsed(0)).toBe(commonText.milliseconds(0));
  expect(formatElapsed(59)).toBe(commonText.seconds("59"));
  for (const days of [0, 1, 31, 365]) {
    for (const hours of [0, 1, 23]) {
      for (const minutes of [0, 1, 59]) {
        const total = (days * 24 + hours) * 60 + minutes;
        if (!total) continue;
        const expected = [];
        if (days) expected.push(serverText.days(days));
        if (hours) expected.push(serverText.hours(hours));
        if (minutes) expected.push(serverText.minutes(minutes));
        for (const remainder of [0, 0.25, 59.9]) {
          expect(formatElapsed(total * 60 + remainder)).toBe(expected.join(" "));
        }
      }
    }
  }
});
