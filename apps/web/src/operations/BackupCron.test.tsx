// @vitest-environment jsdom

import type { BackupCronPreview, BackupTiming } from "@testhistory/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { requestJson } from "../apiHttp.js";
import { useCronPreview, type CronPreview } from "./useCronPreview.js";

vi.mock("../apiHttp.js", () => ({ requestJson: vi.fn() }));

const start = Date.parse("2026-03-04T00:00Z");
const timing = { kind: "cron", expression: "* * * * *", timeZone: "UTC" } as const;
const runs = (from: number, at = Date.now()) => ({
  calculatedAt: new Date(at).toISOString(),
  runs: [from, from + 1, from + 2].map((n) => new Date(start + n * 60000).toISOString())
});

function fixture() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(start);
  const root = createRoot(document.createElement("div"));
  let view: CronPreview;
  function Probe({ value }: { value: BackupTiming }) {
    view = useCronPreview(value);
    return null;
  }
  onTestFinished(() => {
    act(() => root.unmount());
    vi.resetAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const render = (value: BackupTiming) => act(() => root.render(<Probe value={value} />));
  const pending: Array<{ signal: AbortSignal; resolve: (result: BackupCronPreview) => void }> = [];
  vi.mocked(requestJson).mockImplementation(
    (_url, init) =>
      new Promise((resolve) => {
        pending.push({ signal: init!.signal!, resolve });
      })
  );
  const advance = async (ms = 250) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  return { render, pending, advance, view: () => view };
}

it("debounces input and rejects stale results across zone, expression and mode changes", async () => {
  const { render, pending, advance, view } = fixture();
  render(timing);
  await advance(200);
  render({ ...timing, expression: "0 3 * * 1-5" });
  await advance(249);
  expect(pending).toHaveLength(0);
  await advance(1);
  expect(pending).toHaveLength(1);
  render({ ...timing, expression: "0 3 * * 1-5", timeZone: "Europe/Moscow" });
  expect(pending[0]!.signal.aborted).toBe(true);
  await advance();
  await act(async () => pending[1]!.resolve({ issue: "timeZone" }));
  await act(async () => pending[0]!.resolve(runs(1)));
  expect(view().zoneError).toBeTruthy();
  expect(view().ready).toBe(false);
  render(timing);
  await advance();
  render({ kind: "manual" });
  expect(view().ready).toBe(true);
  expect(pending[2]!.signal.aborted).toBe(true);
  render(timing);
  await act(async () => pending[2]!.resolve(runs(1)));
  expect(view().ready).toBe(false);
  await advance();
  await act(async () => pending[3]!.resolve(runs(1)));
  expect(view().ready).toBe(true);
  render({ ...timing, expression: "*/2 * * * *" });
  expect(view().ready).toBe(false);
  expect(view().runs).toBeUndefined();
});

it("blocks oversized, empty and malformed previews, retries and refreshes the next minute", async () => {
  const { render, pending, advance, view } = fixture();
  for (const expression of ["", "1,".repeat(130) + "3 * * * *"]) {
    render({ ...timing, expression });
    await advance();
    expect(view().ready).toBe(false);
    expect(view().expressionError).toBeTruthy();
    expect(pending).toHaveLength(0);
  }
  render(timing);
  await advance();
  await act(async () => pending[0]!.resolve({ ...runs(1), runs: runs(1).runs.reverse() }));
  expect(view().failed).toBe(true);
  expect(view().ready).toBe(false);
  act(() => view().retry());
  await advance();
  await act(async () => pending[1]!.resolve(runs(1)));
  expect(view().ready).toBe(true);
  await advance(start + 60000 - Date.now());
  expect(view().runs).toBeUndefined();
  await advance();
  await act(async () => pending[2]!.resolve(runs(2)));
  expect(view().runs).toEqual(runs(2).runs);
  render({ kind: "manual" });
  await advance(120000);
  expect(pending).toHaveLength(3);
});

it("rechecks a late preview only once, even with an inaccurate client clock", async () => {
  const { render, pending, advance, view } = fixture();
  vi.setSystemTime(start + 86400000);
  render(timing);
  await advance();
  const expired = runs(1, start + 59950);
  await advance(100);
  await act(async () => pending[0]!.resolve(expired));
  expect(view().ready).toBe(false);
  expect(view().runs).toBeUndefined();
  await advance();
  await act(async () => pending[1]!.resolve(runs(2, start + 60300)));
  expect(view().ready).toBe(true);
  expect(view().runs).toEqual(runs(2).runs);
  render({ ...timing, timeZone: "Europe/Moscow" });
  for (const index of [2, 3]) {
    await advance(400);
    await act(async () => pending[index]!.resolve(expired));
    expect(view().ready).toBe(false);
  }
  await advance(5000);
  expect(pending).toHaveLength(4);
  expect(view().failed).toBe(true);
});
