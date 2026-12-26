import { mergeHistoryComparePermissionAuditRead } from "../m1WorkspacePermissionAudit.js";
import { describe, expect, it } from "vitest";
import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { type TestResult } from "../m1Workspace.js";
import type {
  ApiResultDetailsReadModel,
  ApiTestCaseHistoryPointReadModel,
  ApiTestCaseSummaryReadModel
} from "../m1WorkspaceApiTypes.js";
import { mapApiTestCaseSummary } from "../m1WorkspaceMappers.js";
import { m5DeniedApiState } from "../testSupport/deniedAccess.js";
import { onlineApiState } from "../surfaceReadiness.fixtures.js";
import { renderSelectedCaseTab, renderWorkspaceSurface } from "../surfaceReadiness.helpers.js";

const sample = demoM1Workspace.results[0]!;
const comparison = sample.historyCompare!;
const audit = comparison.permissionAudit!;
const invariant = comparison.permissionAuditInvariant!;

function renderHistory(result: TestResult) {
  return renderSelectedCaseTab("history", onlineApiState, {
    ...demoM1Workspace,
    results: [result]
  });
}

describe("selected case history evidence", () => {
  it("only maps the latest final attempt, including ties, missing details and stale pages", () => {
    const point: ApiTestCaseHistoryPointReadModel = {
      launchId: comparison.to.launchId,
      launchName: comparison.to.launchName,
      launchCreatedAt: comparison.to.startedAt,
      resultUuid: "final",
      attemptKey: "browser=firefox",
      attemptNumber: 2,
      testCaseId: "at-firefox",
      status: "failed"
    };
    const earlierAttempt = { ...point, attemptNumber: 1, resultUuid: "first" };
    const otherVariant = {
      ...point,
      resultUuid: "other",
      attemptNumber: 5,
      attemptKey: "browser=chrome",
      testCaseId: "at-chrome"
    };
    const olderLaunch = {
      ...point,
      launchId: comparison.from.launchId,
      launchCreatedAt: comparison.from.startedAt,
      resultUuid: "old",
      attemptKey: "old"
    };
    const summary: ApiTestCaseSummaryReadModel = {
      id: "manual-case",
      name: "Login",
      totalResults: 4,
      lastStatus: "failed",
      history: [otherVariant, point, earlierAttempt, olderLaunch]
    };
    const details: ApiResultDetailsReadModel = {
      uuid: point.resultUuid,
      name: "Login",
      status: "failed",
      labels: {},
      historyCompare: comparison
    };
    for (const launchId of [point.launchId, undefined, "wrong-launch"]) {
      for (const testCaseId of [point.testCaseId, undefined, "at-chrome"]) {
        for (const uuid of ["first", "other", "old", "", "final"]) {
          for (const target of [point.launchId, olderLaunch.launchId, ""]) {
            const result = mapApiTestCaseSummary(summary, {
              ...details,
              uuid,
              ...(launchId !== undefined ? { launchId } : {}),
              ...(testCaseId !== undefined ? { testCaseId } : {}),
              historyCompare: { ...comparison, to: { ...comparison.to, launchId: target } }
            });
            const allowed =
              uuid === point.resultUuid &&
              target === point.launchId &&
              (launchId === undefined || launchId === point.launchId) &&
              (testCaseId === undefined || testCaseId === point.testCaseId);
            expect(
              result.historyCompare,
              JSON.stringify({ uuid, launchId, testCaseId, target })
            ).toEqual(allowed ? comparison : undefined);
            expect(result.id).toBe(summary.id);
            expect(result.latestAutomationId).toBe(point.testCaseId);
          }
        }
      }
    }
    for (const incomplete of [
      { ...summary, totalResults: 0 },
      { ...summary, history: [] },
      { ...summary, history: [{ ...point, launchId: "" }] },
      { ...summary, history: [{ ...point, resultUuid: " " }] },
      { ...summary, lastSeenAt: "2026-06-01T00:00:00Z" }
    ]) {
      expect(mapApiTestCaseSummary(incomplete, details).historyCompare).toBeUndefined();
    }
    expect(mapApiTestCaseSummary(summary).historyCompare).toBeUndefined();
    expect(renderHistory(mapApiTestCaseSummary(summary, details))).toContain("Изменился статус");
  });

  it("keeps off-page or missing selections completely separate from catalog and stale details", () => {
    const bare = { ...sample, id: "no-comparison" };
    delete bare.identity;
    delete bare.historyCompare;
    const workspace = {
      ...demoM1Workspace,
      projectId: "p1",
      testCasePage: {
        limit: 1,
        offset: 0,
        returned: 1,
        total: 2,
        cursor: null,
        nextCursor: "1",
        hasMore: true
      },
      results: [bare],
      selectedTestCaseDetail: sample
    };
    const histories = [
      renderSelectedCaseTab("history", onlineApiState, workspace, bare.id),
      renderSelectedCaseTab("history", onlineApiState, workspace, "missing"),
      renderSelectedCaseTab("history", m5DeniedApiState, workspace, sample.id),
      renderSelectedCaseTab("overview", onlineApiState, workspace, sample.id),
      renderWorkspaceSurface("case", onlineApiState, workspace),
      renderWorkspaceSurface("case", onlineApiState, workspace, sample.id, 0, {
        projectSelection: {
          projects: [{ id: "p2", key: "P2", name: "Other project" }],
          selectedProjectId: "p2",
          status: "ready"
        },
        testCaseRouteId: sample.id,
        testCaseRouteTab: "history"
      }),
      renderHistory(bare)
    ];
    for (const markup of histories) {
      expect(markup).not.toContain("case-history-evidence");
      expect(markup).not.toContain(audit.digest.projectionDigest);
      expect(markup).not.toContain(sample.identity!.actor);
    }
    const markup = renderSelectedCaseTab("history", onlineApiState, workspace, sample.id);
    expect(markup).toContain(audit.digest.projectionDigest);
    expect(markup).toContain(sample.identity!.actor);
    expect(renderHistory({ ...bare, historyCompare: comparison, totalResults: 0 })).not.toContain(
      "case-history-evidence"
    );
    expect(
      renderHistory({ ...bare, historyCompare: comparison, latestResultUnavailable: true })
    ).not.toContain("case-history-evidence");
  });

  it("treats each explicit denial as authoritative even if other sections contain visible data", () => {
    for (let mask = 1; mask < 8; mask++) {
      const result: TestResult = {
        ...sample,
        historyCompare: {
          ...comparison,
          availability: {
            state: mask & 1 ? "denied" : "ready",
            title: "private-title",
            message: "private-message",
            reason: "private-reason"
          },
          scope: {
            ...comparison.scope!,
            permission: mask & 2 ? "denied" : "allowed",
            redactedFields: ["private-field"]
          },
          permissionAudit: { ...audit, state: mask & 4 ? "denied" : "ready" }
        }
      };
      for (const status of ["ready", "partial", "empty", "denied"]) {
        const merged = mergeHistoryComparePermissionAuditRead(result.historyCompare, {
          kind: "test-case-history-compare-permission-audit",
          testCaseId: result.id,
          projectId: "private-project",
          availability: { status }
        });
        expect(merged).toEqual(result.historyCompare);
      }
      const markup = renderHistory(result);
      expect(markup).toContain("Доступ к сравнению истории запрещен");
      for (const hidden of [
        "private-",
        sample.identity!.actor,
        audit.actor,
        audit.project,
        audit.digest.projectionDigest,
        audit.digest.rawHistoryDigest,
        invariant.invariant.projectionDigest,
        comparison.from.launchName,
        comparison.to.launchName,
        "Изменился статус"
      ]) {
        expect(markup, String(mask)).not.toContain(hidden);
      }
    }
  });

  it("respects partial field restrictions on both endpoints and changes even when strings look public", () => {
    for (const key of ["unavailable", "redactedFields"]) {
      const fields = ["labels.team", "branchBuild", "executor", "project", "actor"];
      const endpoint = {
        branch: "excluded-branch",
        build: "excluded-build",
        executor: "excluded-executor"
      };
      const markup = renderHistory({
        ...sample,
        historyCompare: {
          ...comparison,
          availability: { state: "partial", unavailable: key === "unavailable" ? fields : [] },
          scope: {
            ...comparison.scope!,
            actor: "excluded-actor",
            project: "excluded-project",
            redactedFields: key === "redactedFields" ? fields : []
          },
          from: { ...comparison.from, ...endpoint },
          to: { ...comparison.to, ...endpoint },
          changes: comparison.changes.map((change) =>
            change.field === "labels" ||
            change.field === "branchBuild" ||
            change.field === "executor"
              ? {
                  ...change,
                  before: "excluded-before",
                  after: { state: "visible", text: "excluded-after" }
                }
              : change
          )
        }
      });
      expect(markup).toContain("Изменился статус");
      expect(markup).toContain("Изменился исполнитель");
      expect(markup).toContain("[redacted]");
      expect(markup).not.toContain("excluded-");
    }
  });

  it("screens visible and masked history values in both text and attributes", () => {
    for (const prefix of [
      "Bearer ",
      "authorization: ",
      "token=",
      "/tmp/",
      "C:\\private\\",
      "storage://",
      "https://x.test/a?X-Amz-Signature="
    ]) {
      const secret = prefix + "hidden-canary";
      const markup = renderHistory({
        ...sample,
        identity: {
          ...sample.identity!,
          actor: secret,
          reason: secret,
          previousHistoryIds: [secret]
        },
        historyCompare: {
          ...comparison,
          availability: { state: "partial", title: secret, message: secret, unavailable: [secret] },
          from: {
            ...comparison.from,
            branch: secret,
            build: secret,
            executor: secret,
            launchName: secret
          },
          scope: {
            ...comparison.scope!,
            actor: secret,
            project: { state: "visible", text: secret },
            redactedFields: [secret]
          },
          changes: [
            {
              ...comparison.changes[0]!,
              label: secret,
              before: { state: "visible", text: secret },
              after: secret
            }
          ],
          permissionAudit: {
            ...audit,
            actor: { state: "visible", text: secret },
            project: secret,
            evaluatedAt: secret,
            redactedFields: [secret]
          },
          permissionAuditInvariant: {
            ...invariant,
            actor: secret,
            items: [{ ordinal: 0, eventId: secret, redacted: true }]
          }
        }
      });
      expect(markup).toContain("Изменился статус");
      expect(markup).toContain("[redacted]");
      expect(markup).not.toContain("hidden-canary");
    }
  });
});
