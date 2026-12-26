// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { getLaunchTotal } from "./LaunchesReferenceModel.js";
import { OverviewTab } from "./LaunchesReferenceOverview.js";
import { branchHistory } from "./LaunchesReferenceOverviewData.js";
import { OverviewDiagnostics } from "./LaunchesReferenceOverviewDiagnostics.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.restoreAllMocks());

describe("launch overview data scope", () => {
  const launch = {
    ...demoM1Workspace.launchItems[0]!,
    id: "release/13",
    projectId: "shop",
    createdAt: "2026-03-10T18:00:00Z",
    branch: "release",
    state: "closed",
    counters: { passed: 70, failed: 20, broken: 10, unknown: 0, skipped: 0, muted: 0 }
  };
  const baseline = {
    ...launch,
    id: "older",
    build: "12",
    createdAt: "2026-03-09T18:00:00Z",
    counters: { ...launch.counters, passed: 80, failed: 10 }
  };

  it("does not imply a failed pass rate on an empty launch", () => {
    const empty = { ...launch, counters: { ...launch.counters, passed: 0, failed: 0, broken: 0 } };
    const markup = renderToStaticMarkup(
      <OverviewTab
        launch={empty}
        launches={[baseline]}
        results={[]}
        onOpenSection={vi.fn()}
        onSelectAll={vi.fn()}
        onSelectResult={vi.fn()}
        onSelectStatus={vi.fn()}
      />
    );
    expect(markup).toContain("Нет результатов");
    expect(markup).not.toContain("0<span>%");
    expect(markup).not.toContain("is-attention");
    expect(markup).not.toContain("Успешность в ветке");
    expect(markup).toContain("Выбрать другой запуск");
  });

  it("only compares older completed launches with results from the same branch and project", () => {
    const earliest = { ...baseline, id: "first", createdAt: "2026-01-01T12:00:00Z" };
    const launches = [
      launch,
      baseline,
      { ...baseline, id: "other", branch: "other" },
      { ...baseline, id: "running", state: "open" },
      {
        ...baseline,
        id: "empty",
        counters: { ...baseline.counters, passed: 0, failed: 0, broken: 0 }
      },
      { ...baseline, id: "other-project", projectId: "unrelated" },
      earliest,
      { ...baseline, id: "newer", createdAt: "2026-04-10T18:00:00Z" }
    ];
    expect(branchHistory(launch, launches)).toEqual([earliest, baseline]);
    expect(branchHistory({ ...launch, branch: "" }, launches)).toEqual([]);
    expect(branchHistory({ ...launch, createdAt: "invalid" }, launches)).toEqual([]);
  });

  it("shows launch-wide diagnostics and opens the exact baseline used to calculate the delta", async () => {
    const onOpen = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).endsWith("errors/summary"))
        return Response.json({
          kind: "launch-error-summary",
          launchId: launch.id,
          totalResults: 100,
          failedResults: 20,
          brokenResults: 10,
          totalGroups: 1,
          groups: [{ name: "Timeout", failed: 20, broken: 10, examples: [] }]
        });
      return Response.json({
        kind: "launch-duration-chart",
        launchId: launch.id,
        totalResults: 100,
        measuredResults: 90,
        averageDurationMs: 2340,
        buckets: [10, 20, 45, 5, 4, 3, 2, 1].map((count, index) => ({
          label: String(index),
          count
        }))
      });
    });
    try {
      await act(async () =>
        root.render(<OverviewDiagnostics launch={launch} launches={[baseline]} onOpen={onOpen} />)
      );
      const buttons = container.querySelectorAll("button");
      expect(buttons[0]?.textContent).toContain("Групп с повторами · 1");
      expect(buttons[1]?.textContent).toContain("2,34 с");
      expect(buttons[1]?.textContent).toContain("От 10 с · 15 из 90");
      expect(buttons[2]?.textContent).toContain("-10 п. п.");
      await act(async () => buttons.forEach((button) => button.click()));
      expect(onOpen.mock.calls).toEqual([["errors"], ["charts"], ["comparison", "older"]]);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("pages only failed and broken tests independently of the selected result page", async () => {
    const onSelectResult = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    const requests: URL[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname.endsWith("/linked-issues"))
        return Response.json({
          kind: "launch-linked-issues",
          launchId: launch.id,
          items: [],
          page: { limit: 5, offset: 0, returned: 0, total: 0 }
        });
      requests.push(url);
      const offset = Number(url.searchParams.get("offset"));
      return Response.json({
        launchId: launch.id,
        items: Array.from({ length: 5 }, (_, index) => ({
          uuid: "error-" + (index + offset),
          name: "Test " + (index + offset),
          status: "broken"
        })),
        page: { offset, limit: 5, returned: 5, total: 30 }
      });
    });
    try {
      await act(async () =>
        root.render(
          <OverviewTab
            launch={launch}
            results={[]}
            pagedResults
            onSelectResult={onSelectResult}
            onSelectStatus={vi.fn()}
            onSelectAll={vi.fn()}
          />
        )
      );
      const card = container.querySelector(".launches-reference-overview-card-unresolved")!;
      expect(card.textContent).toContain("1-5 из 30");
      await act(async () =>
        card.querySelector<HTMLButtonElement>('button[aria-label="Следующая страница"]')!.click()
      );
      expect(card.textContent).toContain("6-10 из 30");
      expect(requests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "5"]);
      for (const url of requests) {
        expect(url.pathname).toBe("/api/v1/launches/release%2F13/results");
        expect(url.searchParams.get("status")).toBe("failed,broken");
      }
      await act(async () =>
        card.querySelector<HTMLButtonElement>(".launches-reference-compact-results button")!.click()
      );
      expect(onSelectResult).toHaveBeenCalledWith("error-5");
    } finally {
      await act(async () => root.unmount());
    }
  });
  it("does not present an unfetched defect count as zero", () => {
    const source = demoM1Workspace.launchItems[0]!;
    const launch = { ...source, counters: { ...source.counters, failed: 2, passed: 100 } };
    const markup = renderToStaticMarkup(
      <OverviewTab
        launch={launch}
        results={[]}
        onSelectAll={() => undefined}
        onSelectProblemResults={() => undefined}
        onSelectResult={() => undefined}
        onSelectStatus={() => undefined}
      />
    );

    expect(markup).toContain("Проблемные результаты");
    expect(markup).toContain("из них 0 загружено");
    expect(markup).toContain(`<em>${launch.counters.failed + launch.counters.broken}</em>`);
    expect(markup).toContain("Все проблемные");
    expect(markup).toContain("Загружаем связанные дефекты");
    expect(markup).not.toContain("На загруженной странице нет дефектов.");
    expect(markup).not.toContain("Остальные страницы не учтены.");
    expect(markup).toContain("Среди загруженных результатов нет проваленных или сломанных.");
    expect(markup).toContain("Результаты запуска");
    expect(markup).not.toContain("<h2>Распределение результатов</h2>");
    expect(markup).not.toContain("launches-reference-overview-donut");
    expect(markup).toContain('class="launches-reference-overview-score"');
    expect(markup).toContain("Успешно");
    const total = getLaunchTotal(launch);
    const passRate = Math.round((launch.counters.passed / total) * 100);
    expect(markup).toContain(
      `aria-label="Успешные: 100 из ${total} (${passRate}%). Открыть успешные результаты"`
    );
    expect(markup).toContain(`>${passRate}<span>%</span>`);
    expect(markup).toContain('aria-label="Распределение результатов по статусам"');
    expect(markup).toContain(
      `aria-label="Проваленные: 2 (${Math.round((2 / total) * 100)}%). Открыть результаты с этим статусом"`
    );
    expect(markup).not.toContain("launches-reference-overview-content is-clear");
  });

  it("opens the passed filter from the KPI and the selected status from a chart segment", async () => {
    const launch = demoM1Workspace.launchItems[0]!;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        kind: "launch-linked-issues",
        launchId: launch.id,
        page: { limit: 5, offset: 0, returned: 0, total: 0 },
        items: []
      })
    );
    const onSelectStatus = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <OverviewTab
            launch={launch}
            results={[]}
            onSelectAll={() => undefined}
            onSelectResult={() => undefined}
            onSelectStatus={onSelectStatus}
          />
        );
      });
      await act(async () =>
        container.querySelector<HTMLButtonElement>(".launches-reference-overview-score")?.click()
      );
      expect(onSelectStatus).toHaveBeenCalledWith("passed");

      await act(async () =>
        container
          .querySelector<HTMLButtonElement>(".launches-reference-overview-distribution .is-failed")
          ?.click()
      );
      expect(onSelectStatus).toHaveBeenLastCalledWith("failed");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
