import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchM1Workspace, loadLaunchResultDetail, resolveLaunchResultId } from "./m1Workspace.js";
import { jsonResponse } from "./m1Workspace.testResponses.js";
import { loadApiState } from "./apiState.js";

const point = {
  status: "failed",
  launchId: "l",
  launchName: "Launch",
  launchCreatedAt: "2026-03-01T10:00:00Z",
  testCaseId: "c",
  resultUuid: "r"
};
const result = { ...point, name: "Sample", uuid: "r", labels: {} };
const launch = { id: "l", projectId: "p", name: "Launch", status: "open", counters: {} };

afterEach(() => vi.restoreAllMocks());

function payload(url: string) {
  if (url === "/api/v1/projects") return [{ id: "p" }];
  if (url.includes("/launches?")) return { items: [launch] };
  if (url.includes("/results?")) return { items: [result] };
  if (url.includes("/results/")) return result;
  if (url.includes("/history/compare/")) return {};
  if (url.includes("/history?")) return { points: [point], totalPoints: 90 };
  if (url.includes("/test-cases?")) return { items: [] };
  if (url.includes("/test-cases/c?"))
    return { id: "c", name: "Sample", totalResults: 90, lastStatus: "failed" };
  throw new Error("Unexpected route " + url);
}

describe("workspace read cancellation", () => {
  it("checks capabilities without polling diagnostic panels that are not mounted", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ version: 1 }));
    const state = await loadApiState("p", { diagnostics: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/capabilities");
    expect(state).toMatchObject({ capabilities: { version: 1 }, loading: false });
  });

  it("aborts the diagnostic chain on project change", async () => {
    const controller = new AbortController();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({}))
      .mockImplementationOnce(async () => {
        controller.abort();
        return jsonResponse({ items: [] });
      });
    await expect(loadApiState("p", { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError"
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.signal).toBe(controller.signal);
  });

  for (const [label, request] of [
    [
      "case",
      (signal: AbortSignal) =>
        fetchM1Workspace({ routeScope: "test-case-detail", preferredTestCaseId: "c", signal })
    ],
    [
      "launch",
      (signal: AbortSignal) =>
        fetchM1Workspace({ routeScope: "launch-detail", preferredLaunchId: "l", signal })
    ],
    [
      "result",
      (signal: AbortSignal) =>
        fetchM1Workspace({
          routeScope: "result-detail",
          preferredLaunchId: "l",
          preferredResultId: "r",
          signal
        })
    ],
    ["selected result", (signal: AbortSignal) => loadLaunchResultDetail("l", "r", "p", signal)],
    ["link resolution", (signal: AbortSignal) => resolveLaunchResultId("l", "r", "c", signal)]
  ] as const) {
    it(
      "stops " + label + " at each network boundary even when the response arrives late",
      async () => {
        const fetchMock = vi.spyOn(globalThis, "fetch");
        const run = async (stop: number) => {
          const controller = new AbortController();
          const signals: Array<AbortSignal | null | undefined> = [];
          if (stop === 0) controller.abort();
          fetchMock.mockImplementation(async (input, init) => {
            signals.push(init?.signal);
            if (signals.length === stop) controller.abort();
            // Deliberately model a transport that ignores cancellation.
            return jsonResponse(payload(String(input)));
          });
          if (stop < 0) await request(controller.signal);
          else
            await expect(request(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
          for (const signal of signals) expect(signal).toBe(controller.signal);
          return signals.length;
        };
        const count = await run(-1);
        expect(count).toBeGreaterThan(0);
        for (let boundary = 0; boundary <= count; boundary++) {
          expect(await run(boundary)).toBe(boundary);
        }
      }
    );
  }
});
