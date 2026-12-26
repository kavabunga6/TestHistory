// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { TestCaseDetailReferenceScreen } from "./TestCaseDetailReferenceScreen.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("keeps comparison and audit scoped to the current case and latest automation after each filter change", () => {
  const [base, next] = demoM1Workspace.results;
  const automations = ["first", "second"].map((id) => ({
    id,
    name: id,
    workflowStatus: "active",
    totalResults: 1,
    passRate: 0,
    lastStatus: "failed" as const
  }));
  const sample = {
    ...base!,
    automations,
    latestAutomationId: "second",
    historyPoints: automations.map(({ id }) => ({
      testCaseId: id,
      attemptKey: base!.historyCompare!.to.launchId + "::testCaseId:" + id + "::parameters:",
      launchId: base!.historyCompare!.to.launchId,
      launchName: "Auth",
      resultUuid: "result-" + id,
      startedAt: base!.historyCompare!.to.startedAt,
      duration: "1s",
      status: "failed" as const,
      attempt: 1,
      retry: false,
      flaky: false
    }))
  };
  const container = document.createElement("div");
  const root = createRoot(container);
  const fetchEvidence = vi.fn();
  vi.stubGlobal("fetch", fetchEvidence);
  const render = (id: string, routeTab = "history") =>
    act(() =>
      root.render(
        <TestCaseDetailReferenceScreen
          results={[sample, next!]}
          selectedId={id}
          routeTab={routeTab}
        />
      )
    );
  try {
    render(sample.id);
    const filter = container.querySelector<HTMLSelectElement>('select[aria-label="Автотест"]')!;
    const digest = sample.historyCompare!.permissionAudit!.digest.projectionDigest;
    for (let index = 0; index < 12; index++) {
      const selected = ["first", "second", ""][(index * 7 + Math.floor(index / 3)) % 3]!;
      act(() => {
        filter.value = selected;
        filter.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.innerHTML.includes(digest)).toBe(selected !== "first");
      expect(container.querySelectorAll(".tc-detail-reference-history-table button")).toHaveLength(
        selected ? 1 : 2
      );
    }
    render(next!.id);
    expect(container.innerHTML).not.toContain(digest);
    expect(container.textContent).toContain("История разделена");
    render(sample.id, "overview");
    expect(container.innerHTML).not.toContain(digest);
    render(sample.id);
    expect(container.innerHTML).toContain(digest);
    expect(fetchEvidence).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows server revisions in the changelog independently of automated result attempts", async () => {
  const result = demoM1Workspace.results[0]!;
  const revisions = ["new", "old"].map((id) => ({
    id,
    action: "edited",
    actorId: "case-author",
    createdAt: "2026-03-01T10:00:00Z"
  }));
  const fetchRevisions = vi.fn(async (url: string) => {
    const id = url.split("/").at(-1);
    if (id === "revisions") return Response.json({ items: revisions });
    return Response.json({
      ...revisions.find((item) => item.id === id),
      snapshot: {
        expectedResult: id === "new" ? "Открыт профиль" : "Показан список"
      }
    });
  });
  vi.stubGlobal("fetch", fetchRevisions);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <TestCaseDetailReferenceScreen
          projectId="p&1"
          results={[result]}
          selectedId={result.id}
          routeTab="changelog"
        />
      )
    );
    const url = "/api/v1/projects/p%261/test-cases/" + result.id + "/revisions";
    expect(fetchRevisions.mock.calls.map(([path]) => path)).toEqual([
      url,
      url + "/old",
      url + "/new"
    ]);
    expect(container.textContent).toContain("case-author");
    expect(container.querySelector(".case-revisions__before")?.textContent).toContain(
      "Показан список"
    );
    expect(container.querySelector(".case-revisions__after")?.textContent).toContain(
      "Открыт профиль"
    );
    expect(container.textContent).not.toContain("Запуск #1285");
    expect(container.textContent).not.toContain("Попытка 1");
    expect(container.textContent).not.toContain("Сравнение истории");
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("opens a result from the loaded history with its launch and test-case IDs", () => {
  const onOpenResult = vi.fn();
  const result = {
    ...demoM1Workspace.results[0]!,
    id: "case-1042",
    historyPoints: [
      {
        launchId: "L-1289",
        launchName: "PR-1289 Checkout Regression",
        resultUuid: "result-uuid-123",
        testCaseId: "case-1042",
        startedAt: "2026-09-28T12:00:00Z",
        status: "failed" as const,
        duration: "1.24s",
        retry: false,
        flaky: false,
        attempt: 1
      }
    ]
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() =>
      root.render(
        <TestCaseDetailReferenceScreen
          results={[result]}
          selectedId={result.id}
          onOpenResult={onOpenResult}
        />
      )
    );
    const open = container.querySelector<HTMLButtonElement>(".tc-detail-reference-open-latest");
    expect(open?.textContent).toContain("Открыть результат");
    expect(open?.getAttribute("aria-label")).toContain("PR-1289 Checkout Regression");
    expect(open?.title).toContain("PR-1289 Checkout Regression");
    act(() => open?.click());
    expect(onOpenResult).toHaveBeenCalledWith("result-uuid-123", "L-1289", "case-1042");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("requests a stored step image only when expanded and hides the failure on collapse", async () => {
  const sample = demoM1Workspace.results[0]!;
  const screenshot = { ...sample.attachments!.find((file) => file.mediaType === "image/png")! };
  delete screenshot.previewUrl;
  const result = {
    ...sample,
    steps: [
      { name: "Screenshot", duration: "1ms", status: "passed" as const, attachments: [screenshot] }
    ]
  };
  const fetchImage = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetchImage);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() =>
      root.render(<TestCaseDetailReferenceScreen results={[result]} selectedId={result.id} />)
    );
    const collapsed = container.querySelector<HTMLButtonElement>(
      '[aria-expanded="false"] .tc-detail-reference-step-expander'
    );
    act(() => collapsed?.click());
    const preview = container.querySelector<HTMLDetailsElement>(
      ".tc-detail-reference-step-attachment-row details"
    )!;
    expect(preview.open).toBe(false);
    expect(preview.querySelector('[role="status"]')).toBeNull();
    expect(fetchImage).not.toHaveBeenCalled();
    const toggle = (open: boolean) =>
      act(async () => {
        preview.open = open;
        preview.dispatchEvent(new Event("toggle"));
      });
    await toggle(true);
    expect(fetchImage).toHaveBeenCalledTimes(1);
    expect(preview.querySelector('[role="alert"]')?.textContent).toContain("недоступен");
    await toggle(false);
    expect(preview.querySelector('[role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("opens a collapsed failure branch and focuses its failed step", () => {
  const result = {
    ...demoM1Workspace.results[0]!,
    status: "failed" as const,
    steps: [
      {
        name: "Длинный вложенный сценарий проверки оформления заказа",
        status: "failed" as const,
        duration: "20ms",
        steps: [
          {
            name: "Проверка ответа сервера с очень длинным описанием действия",
            status: "failed" as const,
            duration: "10ms",
            trace: { message: "Ответ сервера не совпал с ожидаемым", stack: [] }
          }
        ]
      }
    ]
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() =>
      root.render(<TestCaseDetailReferenceScreen results={[result]} selectedId={result.id} />)
    );
    const parent = container.querySelector<HTMLElement>('[data-failure-step-path="1"]');
    const expander = parent?.querySelector<HTMLButtonElement>(".tc-detail-reference-step-expander");
    act(() => expander?.click());
    expect(parent?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-failure-step-path="1.1"]')).toBeNull();

    const jump = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent?.includes("К шагу 1.1")
    );
    act(() => jump?.click());

    const failedStep = container.querySelector<HTMLElement>('[data-failure-step-path="1.1"]');
    expect(failedStep).not.toBeNull();
    expect(document.activeElement).toBe(failedStep);
    expect(failedStep?.textContent).toContain("Проверка ответа сервера");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it.each([
  [390, "Скрыть свойства"],
  [1440, "Развернуть сценарий"]
] as const)("hides and restores the properties rail at %i px", (width, label) => {
  const initialWidth = window.innerWidth;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  const result = demoM1Workspace.results[0]!;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() =>
      root.render(<TestCaseDetailReferenceScreen results={[result]} selectedId={result.id} />)
    );
    const toggle = container.querySelector<HTMLButtonElement>(
      'button[aria-controls="tc-detail-reference-side-rail"]'
    );
    expect(toggle?.textContent).toBe(label);
    const rail = container.querySelector<HTMLElement>("#tc-detail-reference-side-rail");
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    act(() => toggle?.click());
    expect(rail?.hidden).toBe(true);
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle?.textContent).toContain("Показать свойства");
    expect(container.querySelector(".tc-detail-reference-overview.is-wide")).not.toBeNull();
    act(() => toggle?.click());
    expect(rail?.hidden).toBe(false);
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: initialWidth });
    act(() => root.unmount());
    container.remove();
  }
});
