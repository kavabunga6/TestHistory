import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  ApiResultDetailsReadModel,
  ApiResultQuarantineReadModel,
  ApiTestCaseHistoryPointReadModel,
  ApiTestCaseSummaryReadModel
} from "./m1WorkspaceApiTypes.js";
import { mapApiResult, mapApiTestCaseSummary } from "./m1WorkspaceMappers.js";
import { TestCaseQuarantineTab } from "./referenceScreens/TestCaseDetailRelationsTabs.js";
import { isResultQuarantined } from "./resultQuarantine.js";
import { mergeLaunchResultDetail } from "./workspaceResultState.js";

const point: ApiTestCaseHistoryPointReadModel = {
  launchName: "Launch",
  launchId: "launch-1",
  resultUuid: "result-1",
  launchCreatedAt: "2026-03-01T10:00:00Z",
  testCaseId: "auto-1",
  status: "failed",
  attemptNumber: 2
};
const summary: ApiTestCaseSummaryReadModel = {
  id: "case",
  name: "Sample",
  history: [point],
  totalResults: 1,
  lastStatus: point.status,
  lastSeenAt: point.launchCreatedAt
};
const details: ApiResultDetailsReadModel = {
  uuid: point.resultUuid,
  launchId: point.launchId,
  name: summary.name,
  status: point.status,
  labels: {}
};
const quarantine: ApiResultQuarantineReadModel = {
  status: "active",
  id: "q",
  origin: { type: "actor", actorId: "qa" },
  mutedAt: point.launchCreatedAt,
  reason: "Maintenance"
};

describe("quarantine evidence", () => {
  it("uses fresh details after another tab lifts or changes quarantine, including an omitted field", () => {
    const active = { ...details, quarantine };
    const stale = {
      ...mapApiResult(active, undefined, undefined, undefined, undefined),
      previousStatus: point.status
    };
    expect(isResultQuarantined(stale)).toBe(true);
    for (const updated of [
      details,
      { ...details, quarantine: { ...quarantine, status: "inactive" as const } },
      { ...details, quarantine: { ...quarantine, id: "other" } }
    ]) {
      const current = mapApiResult(active, updated, undefined, undefined, undefined);
      const merged = mergeLaunchResultDetail(stale, current);
      for (const result of [current, merged]) {
        expect(isResultQuarantined(result)).toBe(updated.quarantine?.status === "active");
        expect(result.defectMute?.id).toBe(
          updated.quarantine?.status === "active" ? "other" : undefined
        );
        expect(result.previousStatus).toBeUndefined();
      }
      expect(stale.defectMute?.id).toBe("q");
    }
  });
  it("uses the same state and audit as the launch across generated status, origin and retry combinations", () => {
    for (const status of ["unknown", "passed", "failed", "broken", "skipped"] as const) {
      for (const active of [undefined, false, true]) {
        for (const origin of [quarantine.origin, { type: "system", systemId: "ci" } as const]) {
          const result: ApiResultDetailsReadModel = {
            ...details,
            status,
            ...(active !== undefined
              ? {
                  quarantine: { ...quarantine, origin, status: active ? "active" : "inactive" }
                }
              : {})
          };
          const launch = mapApiResult(result, result, undefined, undefined, undefined);
          for (const count of [0, 1, 5]) {
            const previous = Array.from({ length: count }, (_, i) => ({
              ...point,
              attemptNumber: 1,
              resultUuid: "old-" + i,
              status: "broken" as const
            }));
            for (const history of [
              [...previous, { ...point, status }],
              [{ ...point, status }, ...previous]
            ]) {
              const card = mapApiTestCaseSummary(
                { ...summary, history, totalResults: history.length },
                result
              );
              expect(card.status).toBe(launch.status);
              expect(card.muted).toBe(active === true);
              expect(card.defectMute).toEqual(launch.defectMute);
              expect(isResultQuarantined(card)).toBe(isResultQuarantined(launch));
              expect(card.latestResultUnavailable).toBeUndefined();
              if (active) {
                expect(card.defectMute?.actor).toBe(origin.type === "actor" ? "qa" : "ci");
                expect(card.defectMute?.affectedTestCaseIds).toEqual([point.resultUuid]);
              }
            }
          }
        }
      }
    }
  });

  it("rejects foreign, missing or stale evidence without inferring an inactive policy", () => {
    const active = { ...details, quarantine, raw: { description: "other result" } };
    for (const evidence of [
      undefined,
      { ...active, uuid: "earlier" },
      { ...active, launchId: "other" }
    ]) {
      const result = mapApiTestCaseSummary(summary, evidence);
      expect(isResultQuarantined(result)).toBe(false);
      expect(result.latestResultUnavailable).toBe(true);
      expect(result.description).toBeUndefined();
    }
    const empty = mapApiTestCaseSummary({ ...summary, totalResults: 0, history: [] }, active);
    expect(empty.latestResultUnavailable).toBeUndefined();
    expect(isResultQuarantined(empty)).toBe(false);
    expect(isResultQuarantined({ status: "muted", muted: false })).toBe(true);
  });

  it("identifies which of several linked automations supplied the last quarantined result", () => {
    const history = [
      {
        ...point,
        launchId: "old",
        launchCreatedAt: "2026-02-01T10:00:00Z",
        testCaseId: "auto-2",
        resultUuid: "old"
      },
      point
    ];
    const linked = {
      ...summary,
      history,
      totalResults: 2,
      automations: ["auto-1", "auto-2"].map((id) => ({
        id,
        name: id,
        workflowStatus: "active",
        totalResults: 1,
        lastStatus: point.status,
        passRate: 0
      }))
    };
    const card = mapApiTestCaseSummary(linked, { ...details, quarantine });
    const html = renderToStaticMarkup(<TestCaseQuarantineTab result={card} />);
    expect(html).toContain("auto-1");
    expect(html).toContain("Maintenance");
    expect(html).not.toContain("auto-2");
    expect(
      isResultQuarantined(
        mapApiTestCaseSummary(linked, { ...details, quarantine, uuid: "old", launchId: "old" })
      )
    ).toBe(false);
    expect(
      isResultQuarantined(
        mapApiResult(
          { ...details, quarantine },
          { ...details, quarantine: { ...quarantine, status: "inactive" } },
          undefined,
          undefined,
          undefined
        )
      )
    ).toBe(false);
  });
});
