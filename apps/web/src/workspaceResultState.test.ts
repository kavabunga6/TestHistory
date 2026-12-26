import { describe, expect, it } from "vitest";

import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import type { M1Workspace } from "./m1WorkspaceTypes.js";
import {
  findWorkspaceResult,
  updateLaunchResult,
  updateWorkspaceResults,
  withoutArchivedDefect,
  withoutLaunch,
  withoutDefect
} from "./workspaceResultState.js";

describe("workspace result updates", () => {
  it("uses the launch and UUID together for list and detail updates", () => {
    const launches = ["a", "b", "c"];
    const results = launches.map((launchId) => ({
      ...demoM1Workspace.results[0]!,
      id: "shared",
      launchId,
      muted: false
    }));
    for (const detail of results) {
      for (const selected of [...launches, "absent"]) {
        const workspace = { ...demoM1Workspace, results, selectedResultDetail: detail };
        expect(findWorkspaceResult(workspace, "shared", selected)?.launchId).toBe(
          selected === "absent" ? undefined : selected
        );
        const next = updateLaunchResult(workspace, selected, "shared", (item) => ({
          ...item,
          muted: true
        }));
        expect(next.results.map((item) => item.muted)).toEqual(
          launches.map((id) => id === selected)
        );
        expect(next.selectedResultDetail?.muted).toBe(detail.launchId === selected);
        expect(results.every((item) => !item.muted)).toBe(true);
      }
    }
  });

  it("clears pinned cards and adjusts page metadata once per archived row across generated sequences", () => {
    const make = (id: string) => ({ ...demoM1Workspace.results[0]!, id, defect: id, issues: [id] });
    for (const size of [0, 1, 5, 25]) {
      for (const offset of [0, 25]) {
        for (const extra of [0, 3]) {
          const results = Array.from({ length: size }, (_, i) => make(String(i)));
          const total = offset + size + extra;
          let state: M1Workspace = {
            ...demoM1Workspace,
            results,
            selectedDefectDetail: make("pinned"),
            defectPage: {
              offset,
              total,
              limit: 25,
              returned: size,
              cursor: offset ? String(offset) : null,
              nextCursor: extra ? String(offset + size) : null,
              hasMore: Boolean(extra)
            }
          };
          const remaining = new Set(results.map((item) => item.id));
          const sequence = ["missing", "pinned", ...results.flatMap((item) => [item.id, item.id])];
          for (const id of sequence) {
            const previous = state;
            state = withoutArchivedDefect(previous, id);
            remaining.delete(id);
            expect(state.results.map((item) => item.id)).toEqual([...remaining]);
            expect(state.selectedDefectDetail?.id).toBe(id === "missing" ? "pinned" : undefined);
            expect(state.defectPage).toMatchObject({
              total: offset + remaining.size + extra,
              returned: remaining.size,
              hasMore: Boolean(extra),
              nextCursor: extra ? String(offset + remaining.size) : null
            });
            expect(previous.defectPage?.returned).toBe(previous.results.length);
          }
          expect(results).toHaveLength(size);
        }
      }
    }
  });

  it("uses explicit launch IDs over history and preserves other rows with the same result ID", () => {
    const sample = demoM1Workspace.results[0]!;
    const point = {
      launchId: "deleted",
      launchName: "Old",
      resultUuid: "r",
      startedAt: "2026-01-01",
      duration: "1s",
      status: "passed" as const,
      retry: false,
      flaky: false,
      attempt: 1
    };
    for (const size of [0, 1, 7, 30]) {
      const results = Array.from({ length: size }, (_, i) => ({
        ...sample,
        id: "r",
        launchId: i % 3 === 0 ? "deleted" : "kept",
        historyPoints: [point]
      }));
      for (const launchId of ["kept", "deleted"]) {
        const detail = { ...sample, id: "r", launchId, historyPoints: [point] };
        const state = { ...demoM1Workspace, results, selectedResultDetail: detail };
        const next = withoutLaunch(state, "deleted");
        expect(next.results).toEqual(results.filter((item) => item.launchId === "kept"));
        expect(next.selectedResultDetail).toEqual(launchId === "deleted" ? undefined : detail);
        expect(withoutLaunch(next, "deleted")).toEqual(next);
        expect(state.results.length).toBe(size);
      }
    }
  });

  it("does not duplicate archived links on repeated updates", () => {
    const sample = {
      ...demoM1Workspace.results[0]!,
      defect: "d",
      issues: ["d", "other"],
      defectHistory: []
    };
    for (const action of ["archived", "result_unlinked"] as const) {
      const next = withoutDefect(sample, "d", "now", action);
      expect(next.defect).toBeUndefined();
      expect(next.issues).toEqual(["other"]);
      expect(next.defectHistory).toHaveLength(1);
      expect(withoutDefect(next, "d", "later", action)).toBe(next);
    }
  });
  it("updates the selected detail and a partial page without changing launch counters", () => {
    const result = demoM1Workspace.results[0]!;
    const launch = demoM1Workspace.launchItems[0]!;
    const workspace = {
      ...demoM1Workspace,
      launchItems: [
        {
          ...launch,
          counters: { broken: 8, failed: 20, muted: 0, passed: 62, skipped: 10, unknown: 0 }
        }
      ],
      resultPage: {
        cursor: null,
        hasMore: true,
        limit: 25,
        nextCursor: "25",
        offset: 0,
        returned: 1,
        total: 100
      },
      results: [{ ...result, muted: false }],
      selectedResultDetail: { ...result, muted: false }
    };

    const updated = updateWorkspaceResults(workspace, (candidate) =>
      candidate.id === result.id ? { ...candidate, muted: true } : candidate
    );

    expect(updated.results[0]?.muted).toBe(true);
    expect(updated.selectedResultDetail?.muted).toBe(true);
    expect(updated.launchItems[0]?.counters).toEqual(workspace.launchItems[0]?.counters);
    expect(workspace.selectedResultDetail.muted).toBe(false);
  });

  it("finds a routed result that is outside the current page", () => {
    const result = demoM1Workspace.results[0]!;
    const workspace = {
      ...demoM1Workspace,
      results: [],
      selectedResultDetail: result
    };

    expect(findWorkspaceResult(workspace, result.id)).toBe(result);
  });
});
