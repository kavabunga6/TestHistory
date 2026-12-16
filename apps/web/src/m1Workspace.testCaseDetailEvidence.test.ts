import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchM1Workspace,
  loadLaunchResultDetail,
  workspaceInitialHistoryLimit
} from "./m1Workspace.js";
import { jsonResponse, notFoundResponse } from "./m1Workspace.testResponses.js";
import type { ApiTestCaseHistoryPointReadModel } from "./m1WorkspaceApiTypes.js";
import { mapApiTestCaseSummary } from "./m1WorkspaceMappers.js";
import { selectLatestTestCaseResultPoint } from "./m1WorkspaceTestCaseEvidence.js";
import { collapseHistoryToFinalRunResults } from "./resultHistory.js";

const projectId = "project-evidence";
const caseId = "case-checkout";
const launchId = "launch-new";
const resultId = "new-final";
const historyPath = `/api/v1/test-cases/${caseId}/history?projectId=${projectId}&limit=${workspaceInitialHistoryLimit}`;
const resultPath = `/api/v1/launches/${launchId}/results/${resultId}`;

const previousPoint: ApiTestCaseHistoryPointReadModel = {
  launchId: "launch-old",
  launchName: "Previous run",
  launchCreatedAt: "2026-01-01T10:00:00.000Z",
  resultUuid: "old-result",
  testCaseId: caseId,
  status: "failed",
  attemptNumber: 1
};
const firstAttempt: ApiTestCaseHistoryPointReadModel = {
  launchId,
  launchName: "Latest run",
  launchCreatedAt: "2026-01-02T10:00:00.000Z",
  resultUuid: "new-retry",
  testCaseId: caseId,
  status: "passed",
  attemptNumber: 1
};
const finalAttempt: ApiTestCaseHistoryPointReadModel = {
  ...firstAttempt,
  resultUuid: resultId,
  status: "failed",
  attemptNumber: 2
};

afterEach(() => vi.restoreAllMocks());

function mockCatalog(
  detailResponse: Response,
  historyPoints = [previousPoint, firstAttempt, finalAttempt]
) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === `/api/v1/projects/${projectId}/launches?limit=25`) {
      return jsonResponse({ items: [] });
    }
    if (url === `/api/v1/test-cases?projectId=${projectId}&limit=25`) {
      return jsonResponse({
        items: [
          { id: caseId, name: "List name", totalResults: 3, lastStatus: "failed" },
          { id: "case-other", name: "Other", totalResults: 1, lastStatus: "passed" }
        ]
      });
    }
    if (url === `/api/v1/test-cases/${caseId}?projectId=${projectId}`) {
      return jsonResponse({
        id: caseId,
        name: "Catalog case name",
        totalResults: 3,
        lastStatus: "failed",
        testCase: {
          id: caseId,
          projectId,
          name: "Catalog case name",
          description: "Case description",
          tags: ["checkout"],
          members: ["QA"]
        }
      });
    }
    if (url === historyPath) {
      return jsonResponse({ totalPoints: historyPoints.length, points: historyPoints });
    }
    if (url === resultPath) {
      return detailResponse;
    }
    return notFoundResponse();
  });
}

describe("test case evidence hydration", () => {
  it("uses the requested view for empty and paged catalogs without inventing a manual run", async () => {
    const manual = {
      id: "M-1",
      name: "Проверка оформления",
      totalResults: 0,
      lastStatus: "unknown",
      testCase: {
        id: "M-1",
        projectId,
        name: "Проверка оформления",
        manual: true,
        workflowStatus: "draft",
        caseProperties: { section: "Магазин", priority: "critical", type: "Smoke" },
        precondition: "Корзина не пуста",
        manualSteps: [{ action: "Перейдите в корзину", expected: "Показаны товары" }],
        scenario: "Перейдите в корзину",
        expectedResult: "Виден список товаров"
      }
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === `/api/v1/projects/${projectId}/launches?limit=25`)
        return jsonResponse({ items: [] });
      if (url === `/api/v1/test-cases?projectId=${projectId}&limit=25&view=manual`) {
        return jsonResponse({ items: [manual], canWrite: true });
      }
      if (
        url === `/api/v1/test-cases?projectId=${projectId}&limit=50&cursor=50&q=old&view=archived`
      ) {
        return jsonResponse({ items: [], canWrite: false });
      }
      if (url === `/api/v1/test-cases/M-1?projectId=${projectId}`) {
        return jsonResponse({ ...manual, history: [] });
      }
      return notFoundResponse();
    });
    const page = await fetchM1Workspace({
      projectId,
      caseView: "manual",
      routeScope: "test-case-list"
    });
    expect(page.canWriteTestCases).toBe(true);
    expect(page.results[0]).toMatchObject({
      id: "M-1",
      name: manual.name,
      caseType: "manual",
      workflow: "Draft",
      caseProperties: manual.testCase.caseProperties,
      precondition: manual.testCase.precondition,
      manualSteps: manual.testCase.manualSteps,
      scenario: manual.testCase.scenario,
      expectedResult: manual.testCase.expectedResult,
      totalResults: 0,
      suite: "",
      owner: "",
      duration: "n/a",
      status: "unknown",
      history: [],
      historyPoints: [],
      retryAttempts: [],
      steps: []
    });
    const detail = await fetchM1Workspace({
      projectId,
      caseView: "archived",
      listQuery: "old",
      listPageSize: 50,
      listPageCursor: "50",
      preferredTestCaseId: manual.id,
      routeScope: "test-case-detail"
    });
    expect(detail.results).toEqual([]);
    expect(detail.canWriteTestCases).toBe(false);
    expect(detail.selectedTestCaseDetail).toEqual(page.results[0]);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("keeps the previous workflow state for an archived draft", () => {
    const mapped = mapApiTestCaseSummary({
      id: "M-2",
      name: "Archived",
      totalResults: 0,
      lastStatus: "unknown",
      testCase: {
        id: "M-2",
        projectId,
        name: "Archived",
        manual: true,
        workflowStatus: "archived",
        previousWorkflowStatus: "draft",
        updatedAt: "2026-09-02T10:01:00Z"
      }
    });
    expect(mapped.workflow).toBe("Deprecated");
    expect(mapped.previousWorkflowStatus).toBe("draft");
  });

  it("keeps all embedded runs on the manual case and opens the exact latest automation attempt", async () => {
    const older = Array.from({ length: workspaceInitialHistoryLimit + 1 }, (_, index) => ({
      ...previousPoint,
      launchId: `L-${index}`,
      resultUuid: `R-${index}`
    }));
    const manual = {
      id: "M-1",
      name: "Manual checkout",
      totalResults: older.length + 2,
      lastStatus: "passed",
      testCase: {
        id: "M-1",
        projectId,
        name: "Manual checkout",
        manual: true,
        automationId: caseId,
        scenario: "Order two items",
        expectedResult: "Order created"
      }
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === `/api/v1/projects/${projectId}/launches?limit=25`)
        return jsonResponse({ items: [] });
      if (url === `/api/v1/test-cases?projectId=${projectId}&limit=25&view=automated`) {
        return jsonResponse({ items: [manual] });
      }
      if (url === `/api/v1/test-cases/M-1?projectId=${projectId}`) {
        return jsonResponse({
          ...manual,
          automation: { id: caseId, name: "Auto checkout", workflowStatus: "active" },
          history: [{ ...finalAttempt, durationMs: 312 }, ...older, firstAttempt]
        });
      }
      if (url === resultPath) {
        return jsonResponse({
          uuid: resultId,
          testCaseId: caseId,
          name: "Auto checkout",
          status: "failed",
          labels: {},
          steps: [{ name: "Check receipt", status: "failed" }],
          raw: { description: "Result-only description" }
        });
      }
      return notFoundResponse();
    });
    const workspace = await fetchM1Workspace({
      projectId,
      preferredTestCaseId: manual.id,
      caseView: "automated",
      routeScope: "test-case-detail"
    });
    const selected = workspace.selectedTestCaseDetail;
    expect(selected).toBe(workspace.results[0]);
    expect(selected).toMatchObject({
      id: manual.id,
      name: manual.name,
      caseType: "manual",
      automationId: caseId,
      automation: { id: caseId, name: "Auto checkout", workflowStatus: "active" },
      duration: "312ms",
      status: "failed",
      scenario: manual.testCase.scenario,
      expectedResult: manual.testCase.expectedResult,
      totalResults: older.length + 2,
      steps: [expect.objectContaining({ name: "Check receipt" })]
    });
    expect(selected?.description).toBeUndefined();
    expect(selected?.historyPoints).toHaveLength(older.length + 2);
    expect(selected?.history).toHaveLength(older.length + 1);
    expect(selected?.retryAttempts).toMatchObject([
      { launchId, resultUuid: firstAttempt.resultUuid, final: false },
      { launchId, resultUuid: finalAttempt.resultUuid, final: true }
    ]);
    expect(collapseHistoryToFinalRunResults(selected?.historyPoints ?? [])[0]).toMatchObject({
      launchId,
      resultUuid: resultId,
      testCaseId: caseId,
      status: "failed"
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(historyPath);
  });

  it("preserves reverse links and keeps parameter variants separate from retries", () => {
    const linkedCases = [{ id: "M-1", name: "Manual checkout", workflowStatus: "active" }];
    const detail = mapApiTestCaseSummary({
      id: caseId,
      name: "Autotest",
      canEdit: false,
      totalResults: 3,
      lastStatus: "passed",
      linkedCases,
      history: [
        { ...firstAttempt, attemptKey: "launch:one" },
        {
          ...finalAttempt,
          attemptKey: "launch:one",
          parameters: [
            { name: "browser", value: "Firefox" },
            { name: "pin", mode: "masked", value: "0123" },
            { name: "account", masked: true, value: "John" },
            { name: "id", excluded: true, value: "ignore" },
            { name: "private", mode: "hidden", value: "sensitive" }
          ]
        },
        {
          ...firstAttempt,
          attemptKey: "launch:two",
          resultUuid: "other-variant",
          parameters: [{ name: "browser", value: "Chrome" }]
        }
      ]
    });
    expect(detail.linkedCases).toEqual(linkedCases);
    expect(detail.canEdit).toBe(false);
    expect(detail.caseType).toBe("automated");
    expect(detail.history).toEqual(["passed", "failed"]);
    expect(detail.retryAttempts).toHaveLength(1);
    expect(
      collapseHistoryToFinalRunResults(detail.historyPoints ?? []).map((point) => point.resultUuid)
    ).toEqual(["other-variant", resultId]);
    expect(
      collapseHistoryToFinalRunResults(detail.historyPoints ?? []).map((point) => point.variant)
    ).toEqual(["browser=Chrome", "browser=Firefox · pin=[redacted] · account=[redacted]"]);
  });

  it("omits invisible variants and keeps long or sensitive parameter values out of run labels", () => {
    const mapped = mapApiTestCaseSummary({
      id: caseId,
      name: "Checkout",
      totalResults: 2,
      lastStatus: "failed",
      history: [
        {
          ...previousPoint,
          parameters: [
            { name: "hidden", mode: "hidden" },
            { name: "ignored", excluded: true }
          ]
        },
        {
          ...finalAttempt,
          parameters: [
            { name: "url", value: "https://example.test?token=private" },
            { name: "agent", value: "A".repeat(200) }
          ]
        }
      ]
    });
    expect(mapped.historyPoints?.[1]?.variant).toBeUndefined();
    const label = mapped.historyPoints?.[0]?.variant;
    expect(label).toHaveLength(80);
    expect(label).toMatch(/^url=\[redacted\] · agent=A+…$/);
  });

  it("loads history for a selected row on demand and retains retries across a page boundary", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === resultPath) {
        return jsonResponse({
          uuid: resultId,
          testCaseId: caseId,
          name: "Checkout",
          status: "failed",
          labels: {}
        });
      }
      if (url === historyPath) {
        return jsonResponse({ totalPoints: 51, points: [firstAttempt, finalAttempt] });
      }
      if (url === `${historyPath}&cursor=1`) {
        return jsonResponse({ totalPoints: 51, points: [finalAttempt] });
      }
      return notFoundResponse();
    });
    const selected = await loadLaunchResultDetail(launchId, resultId, projectId);
    expect(selected.retryAttempts?.map((row) => row.resultUuid)).toEqual(["new-retry", resultId]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await loadLaunchResultDetail(launchId, resultId);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe(resultPath);
  });

  it("selects the final attempt in the newest launch, irrespective of history order", () => {
    expect(selectLatestTestCaseResultPoint([finalAttempt, previousPoint, firstAttempt])).toEqual(
      finalAttempt
    );
  });

  it("recovers a selected historical run between the first and last pages by launch and UUID", async () => {
    const old = Array.from({ length: 50 }, (_, index) => ({
      ...previousPoint,
      launchId: `older-${index}`,
      resultUuid: resultId
    }));
    const recent = old.map((point, index) => ({
      ...point,
      launchId: `newer-${index}`,
      launchCreatedAt: "2026-03-01T10:00:00Z"
    }));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === resultPath) {
        return jsonResponse({
          uuid: resultId,
          testCaseId: caseId,
          name: "Checkout",
          status: "failed",
          labels: {}
        });
      }
      if (url === historyPath) return jsonResponse({ totalPoints: 102, points: old });
      if (url === `${historyPath}&cursor=52`) {
        return jsonResponse({ totalPoints: 102, points: recent });
      }
      if (url === `/api/v1/test-cases/${caseId}?projectId=${projectId}`) {
        return jsonResponse({
          id: caseId,
          history: [...old, firstAttempt, finalAttempt, ...recent]
        });
      }
      return notFoundResponse();
    });
    const selected = await loadLaunchResultDetail(launchId, resultId, projectId);
    expect(selected.historyPoints).toHaveLength(52);
    expect(selected.retryAttempts).toMatchObject([
      { launchId, resultUuid: firstAttempt.resultUuid, final: false },
      { launchId, resultUuid: resultId, final: true }
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("does not mistake an older history page for current evidence", () => {
    const mapped = mapApiTestCaseSummary({
      id: caseId,
      name: "Checkout",
      totalResults: 51,
      lastStatus: "passed",
      lastSeenAt: finalAttempt.launchCreatedAt,
      history: [previousPoint]
    });
    expect(mapped.status).toBe("passed");
    expect(mapped.historyPoints?.[0]?.resultUuid).toBe(previousPoint.resultUuid);
    expect(mapped.retryAttempts).toEqual([]);
    expect(mapped.duration).toBe("n/a");
  });

  it.each([true, false])(
    "preserves result history for the canonical case (on page: %s)",
    async (onPage) => {
      const fullName = "checkout/pay by card";
      const result = {
        uuid: resultId,
        projectId,
        launchId,
        fullName,
        name: "Pay by card",
        historyId: "variant-A",
        status: "failed",
        labels: {}
      };
      const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url === `/api/v1/projects/${projectId}/launches?limit=25`) {
          return jsonResponse({
            items: [
              {
                id: launchId,
                projectId,
                name: "Checkout",
                status: "closed",
                counters: { failed: 1 }
              }
            ]
          });
        }
        if (url === `/api/v1/launches/${launchId}/results?limit=25`) {
          return jsonResponse({ items: onPage ? [result] : [] });
        }
        if (url === resultPath) return jsonResponse(result);
        if (
          url ===
          `/api/v1/test-cases/${encodeURIComponent(fullName)}/history?projectId=${projectId}&limit=50`
        ) {
          return jsonResponse({
            totalPoints: 3,
            points: [previousPoint, firstAttempt, finalAttempt].map((point) => ({
              ...point,
              testCaseId: undefined,
              fullName,
              historyId: result.historyId
            }))
          });
        }
        return notFoundResponse();
      });
      const workspace = await fetchM1Workspace({
        projectId,
        preferredLaunchId: launchId,
        preferredResultId: resultId,
        resultPageSize: 25
      });
      expect(workspace.results).toHaveLength(onPage ? 1 : 0);
      expect(workspace.selectedResultDetail?.testCaseId).toBe(fullName);
      expect(workspace.selectedResultDetail?.retryAttempts).toHaveLength(2);
      expect(
        collapseHistoryToFinalRunResults(workspace.selectedResultDetail?.historyPoints ?? []).map(
          (point) => point.resultUuid
        )
      ).toEqual([resultId, previousPoint.resultUuid]);
      expect(
        fetchMock.mock.calls.filter(([url]) => String(url).includes("/history?"))
      ).toHaveLength(1);
    }
  );

  it("uses the real nested steps and exception while preserving catalog metadata and history", async () => {
    const fetchMock = mockCatalog(
      jsonResponse({
        uuid: resultId,
        testCaseId: caseId,
        name: "Result-specific name",
        status: "failed",
        labels: {},
        statusDetails: {
          message: "AssertionError: payment confirmation was missing",
          trace: "AssertionError: payment confirmation was missing\n  at Checkout.test.ts:42"
        },
        raw: {
          description: "Result-specific description",
          parameters: [
            { name: "browser", value: "Firefox" },
            { name: "private", value: "do not show", mode: "hidden" }
          ]
        },
        steps: [
          {
            name: "Open checkout",
            status: "passed",
            steps: [{ name: "Wait for page", status: "passed" }]
          },
          {
            name: "Pay by card",
            status: "failed",
            steps: [
              {
                name: "Verify confirmation",
                status: "failed",
                statusDetails: {
                  message: "AssertionError: payment confirmation was missing",
                  trace:
                    "AssertionError: payment confirmation was missing\n  at Checkout.test.ts:42"
                }
              }
            ]
          }
        ]
      })
    );

    const workspace = await fetchM1Workspace({
      projectId,
      preferredTestCaseId: caseId,
      routeScope: "test-case-detail"
    });
    const detail = workspace.selectedTestCaseDetail;
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(resultPath);
    expect(detail).toMatchObject({
      id: caseId,
      name: "Catalog case name",
      description: "Case description",
      tags: ["checkout"],
      members: ["QA"],
      parameters: [{ name: "browser", value: "Firefox" }],
      trace: { message: "AssertionError: payment confirmation was missing" }
    });
    expect(detail?.steps[1]?.steps?.[0]).toMatchObject({
      name: "Verify confirmation",
      status: "failed",
      trace: { message: "AssertionError: payment confirmation was missing" }
    });
    expect(detail?.historyPoints?.map((point) => point.resultUuid)).toEqual([
      "new-retry",
      resultId,
      "old-result"
    ]);
    expect(detail?.retryAttempts?.map((attempt) => attempt.final)).toEqual([false, true]);
    expect(workspace.results.find((result) => result.id === caseId)?.steps).toEqual(detail?.steps);
    expect(workspace.results.find((result) => result.id === "case-other")?.steps).toEqual([]);
  });

  it("shows no invented scenario if the latest result is unavailable", async () => {
    mockCatalog(notFoundResponse());
    const workspace = await fetchM1Workspace({
      projectId,
      preferredTestCaseId: caseId,
      routeScope: "test-case-detail"
    });

    expect(workspace.selectedTestCaseDetail).toMatchObject({
      id: caseId,
      description: "Case description",
      steps: [],
      historyPoints: expect.arrayContaining([expect.objectContaining({ resultUuid: resultId })])
    });
  });

  it("loads the latest history page when the first page cannot contain the current run", async () => {
    const latestHistoryPath = `${historyPath}&cursor=2`;
    const fetchMock = mockCatalog(notFoundResponse(), [previousPoint]);
    const initialImplementation = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === historyPath) {
        return jsonResponse({
          totalPoints: workspaceInitialHistoryLimit + 2,
          points: [previousPoint]
        });
      }
      if (url === latestHistoryPath) {
        return jsonResponse({
          totalPoints: workspaceInitialHistoryLimit + 2,
          points: [firstAttempt, finalAttempt]
        });
      }
      return initialImplementation?.(input, init) ?? notFoundResponse();
    });

    const workspace = await fetchM1Workspace({
      projectId,
      preferredTestCaseId: caseId,
      routeScope: "test-case-detail"
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(latestHistoryPath);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(resultPath);
    expect(workspace.selectedTestCaseDetail?.historyPoints?.[0]?.resultUuid).toBe("new-retry");
  });
});
