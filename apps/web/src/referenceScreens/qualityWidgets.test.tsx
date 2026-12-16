// @vitest-environment jsdom

import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRouteFromHash } from "../workspaceRouting.js";
import { ProjectQuality } from "./ProjectQuality.js";
import { WidgetSettingsProvider, type WidgetDraft } from "./WidgetSettings.js";
import { issueQuery, qualityLaunchHref, type LaunchPoint } from "./qualityMetrics.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const filter = 'name ~= "Вход"';
const storage = "testhistory.dashboard.settings.v1:" + JSON.stringify(["project", "test"]);

function point(id: number, issues = false): LaunchPoint {
  return {
    id: "run-" + id,
    name: "Прогон " + id,
    branch: id === 6 ? "dev" : "main",
    createdAt: "2026-03-0" + id + "T09:00:00Z",
    metrics: {
      count: 6,
      passRate: issues ? 0.5 : 1,
      statusCounters: issues ? { passed: 3, failed: 1, broken: 1, skipped: 1 } : { passed: 6 },
      p95DurationMs: id === 2 ? 900 : 200
    }
  };
}
const filtered = [point(1), point(2, true), point(3), point(4), point(5), point(6, true)];
const all = filtered.map((_, index) => point(index + 1));
function response(series: LaunchPoint[]) {
  return Response.json({ result: { series, metrics: { count: series.length * 6 } } });
}

describe("project quality widget settings", () => {
  let host: HTMLDivElement;
  let root: Root;
  let queries: { entity: string; projectId: string; groupBy: string[]; thql?: string }[];
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    queries = [];
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  async function render(
    settings: Record<string, Partial<WidgetDraft>> = {},
    read = (thql?: string) => response(thql ? filtered : all)
  ) {
    localStorage.setItem(storage, JSON.stringify(settings));
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const { query } = JSON.parse(String(init?.body));
      queries.push(query);
      return read(query.thql);
    });
    await act(async () =>
      root.render(
        <StrictMode>
          <WidgetSettingsProvider projectId="project" scope="test">
            <ProjectQuality projectId="project" />
          </WidgetSettingsProvider>
        </StrictMode>
      )
    );
    return fetch;
  }
  function changeSelect(label: string, value: string) {
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!;
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  it("uses a single project request for all seven defaults and changes dashboard filters locally", async () => {
    const fetch = await render();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/v1/analytics/run");
    expect(fetch.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(queries).toEqual([{ entity: "results", projectId: "project", groupBy: ["status"] }]);
    expect(host.querySelectorAll('button[aria-label^="Настроить виджет"]')).toHaveLength(7);
    expect(host.querySelectorAll(".quality-hitboxes a")).toHaveLength(6);
    changeSelect("Количество последних запусков", "5");
    expect(host.querySelectorAll(".quality-hitboxes a")).toHaveLength(5);
    changeSelect("Ветка", "dev");
    expect(host.querySelector(".quality-single")?.textContent).toContain("Один запуск");
    expect(host.querySelectorAll(".quality-run")).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("shares one THQL response across custom titles, metrics, columns and different launch windows", async () => {
    await render({
      "quality-rate": {
        title: "Успешность входа",
        thql: filter,
        options: { window: "1", denominator: "executed" }
      },
      "quality-issues": { thql: filter, options: { kind: "broken" } },
      "quality-launches": { thql: filter, options: { display: "percent" } },
      "quality-duration": { thql: filter, options: { measure: "maximum" } },
      "quality-chart": { thql: filter, options: { metric: "issues" } },
      "quality-distribution": { thql: filter, options: { display: "percent" } },
      "quality-queue": { thql: filter, options: { rows: "3" }, columns: ["branch"] }
    });
    expect(queries.map((q) => q.thql)).toEqual([undefined, filter]);
    expect(host.querySelector('[aria-label="Настроить виджет «Успешность входа»"]')).not.toBeNull();
    expect(
      Array.from(host.querySelectorAll(".board-stat strong")).map((e) => e.textContent)
    ).toEqual(["60%", "2", "33,3%", "900 мс"]);
    const drilldown = (selector: string) =>
      getRouteFromHash(host.querySelector<HTMLAnchorElement>(selector)!.hash);
    expect(drilldown(".board-stat.purple a")).toMatchObject({
      launchId: "run-2",
      launchQuery: filter
    });
    expect(host.querySelector('.boards-switch [aria-pressed="true"]')?.textContent).toBe("Сбои");
    expect(drilldown(".quality-hitboxes a")).toMatchObject({
      launchId: "run-1",
      launchQuery: filter
    });
    expect(host.querySelector(".quality-share li b")?.textContent).toBe("83,3%");
    expect(host.querySelectorAll(".quality-run")).toHaveLength(3);
    expect(host.querySelector(".quality-run-name")?.textContent).toContain("dev");
    expect(host.querySelector(".quality-run-rate,.quality-duration")).toBeNull();
    expect(drilldown(".quality-issue-link")).toMatchObject({
      launchId: "run-6",
      launchQuery: "(" + filter + ") and " + issueQuery
    });
    act(() => host.querySelector<HTMLButtonElement>(".quality-more")!.click());
    expect(host.querySelectorAll(".quality-run")).toHaveLength(6);
    changeSelect("Ветка", "main");
    expect(host.querySelector(".board-stat.green strong")?.textContent).toBe("100%");
    expect(host.querySelector(".board-stat.red strong")?.textContent).toBe("1");
    expect(queries).toHaveLength(2);
  });

  it("does not replace missing matches with older launches and keeps settings available for empty results", async () => {
    await render({ "quality-chart": { thql: filter }, "quality-queue": { thql: filter } }, (thql) =>
      response(thql ? [point(1)] : all)
    );
    changeSelect("Количество последних запусков", "5");
    expect(host.querySelector(".quality-chart")?.textContent).toContain("Нет результатов");
    expect(host.querySelector(".quality-focus")).toBeNull();
    expect(host.querySelector(".quality-run")).toBeNull();
    expect(host.querySelector(".board-stat.green strong")?.textContent).toBe("100%");
    act(() =>
      host.querySelector<HTMLButtonElement>(".quality-chart .board-widget-settings")!.click()
    );
    expect(host.querySelector("textarea")?.value).toBe(filter);
    act(() => host.querySelector<HTMLButtonElement>(".board-edit-reset")!.click());
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(".board-edit .dashboard-reference-primary-button")!
        .click()
    );
    expect(host.querySelectorAll(".quality-hitboxes a")).toHaveLength(5);
    expect(host.querySelector(".quality-run")).toBeNull();
    expect(queries).toHaveLength(2);
  });

  it("applies metric and row edits without refetching or losing keyboard focus", async () => {
    await render();
    async function configure(widget: string, choice: string) {
      const trigger = host.querySelector<HTMLButtonElement>(widget + " .board-widget-settings")!;
      trigger.focus();
      act(() => trigger.click());
      const option = host.querySelectorAll<HTMLSelectElement>(".board-edit-options select")[1]!;
      act(() => {
        option.value = choice;
        option.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await act(async () =>
        host
          .querySelector<HTMLButtonElement>(".board-edit .dashboard-reference-primary-button")!
          .click()
      );
      expect(document.activeElement).toBe(trigger);
    }
    await configure(".quality-chart", "duration");
    expect(host.querySelector('.boards-switch [aria-pressed="true"]')?.textContent).toBe(
      "Время p95"
    );
    act(() => host.querySelector<HTMLButtonElement>(".quality-more")!.click());
    await configure(".quality-queue", "3");
    expect(host.querySelectorAll(".quality-run")).toHaveLength(3);
    expect(queries).toHaveLength(1);
  });

  it("isolates failed widget requests and refreshes each distinct query once", async () => {
    let fail = true;
    await render(
      { "quality-rate": { thql: filter }, "quality-issues": { thql: filter } },
      (thql) =>
        thql && fail ? new Response(null, { status: 500 }) : response(thql ? filtered : all)
    );
    expect(host.querySelector(".board-stat.green")?.textContent).toContain("Не удалось");
    expect(host.querySelector(".board-stat.red")?.textContent).toContain("Не удалось");
    expect(host.querySelectorAll(".quality-hitboxes a")).toHaveLength(6);
    fail = false;
    await act(async () => host.querySelector<HTMLButtonElement>(".board-refresh")!.click());
    expect(queries.map((q) => q.thql)).toEqual([undefined, filter, undefined, filter]);
    expect(host.querySelector(".board-stat.green strong")?.textContent).toBe("83,3%");
    expect(host.querySelector(".board-stat.red strong")?.textContent).toBe("4");
  });

  it("falls back to the launch overview only for fields unavailable in launch search or overlong combined filters", () => {
    expect(qualityLaunchHref("run", 'launchId = "run"')).toBe("#launch/run");
    expect(qualityLaunchHref("run", 'projectId = "project"', true)).toBe("#launch/run");
    expect(qualityLaunchHref("run", 'name = "' + "a".repeat(1980) + '"', true)).toBe("#launch/run");
    const name = 'name ~= "projectId"';
    expect(getRouteFromHash(qualityLaunchHref("run", name)).launchQuery).toBe(name);
  });
});
