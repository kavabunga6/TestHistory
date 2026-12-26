// @vitest-environment jsdom

import type { LaunchDashboardAggregateReadModel } from "@testhistory/contracts";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { demoM1Workspace } from "./testSupport/m1WorkspaceMock.js";
import { type TestResult } from "./m1Workspace.js";
import { type ProjectAccessChange } from "./projectSettings.js";
import { demoProjectSettings } from "./testSupport/projectSettingsDemo.js";
import { DashboardLaunchSummary } from "./referenceScreens/DashboardLaunchSummary.js";
import { defaultDashboardWidgets } from "./referenceScreens/DashboardReferenceModel.js";
import { settingsStorageKey } from "./referenceScreens/DashboardReferenceStorage.js";
import { DefectsReferenceScreen } from "./referenceScreens/DefectsReferenceScreen.js";
import { LaunchesReferenceScreen } from "./referenceScreens/LaunchesReferenceScreen.js";
import { AccessTab } from "./referenceScreens/ProjectSettingsAccessTab.js";
import { IntegrationsTab } from "./referenceScreens/ProjectSettingsIntegrationsTab.js";
import { TestCaseDetailReferenceScreen } from "./referenceScreens/TestCaseDetailReferenceScreen.js";
import { WidgetSettingsProvider } from "./referenceScreens/WidgetSettings.js";
import { onlineApiState } from "./surfaceReadiness.fixtures.js";
import {
  renderSelectedCaseTab,
  renderWorkspaceSurface,
  withoutOptional
} from "./surfaceReadiness.helpers.js";
import * as filtersApi from "./thqlSavedFiltersApi.js";
import { getRouteFromHash } from "./workspaceRouting.js";

const point = {
  launchId: demoM1Workspace.launchItems[0]!.id,
  launchName: "Regression run",
  resultUuid: "result/one",
  startedAt: "2026-03-08T15:40:00Z",
  status: "failed" as const,
  duration: "1.25s",
  retry: false,
  flaky: false,
  attempt: 1
};
const result: TestResult = {
  ...demoM1Workspace.results[0]!,
  id: "case-101",
  launchId: point.launchId,
  duration: point.duration,
  historyPoints: [point],
  defect: "defect:0123abcd",
  issues: ["QA-42"],
  tags: ["checkout"],
  testKeys: ["QA/101"],
  links: ["https://example.test/legacy"],
  linkDetails: [{ label: "QA-42", url: "https://example.test/issues/QA-42" }]
};
const workspace = {
  ...demoM1Workspace,
  launchItems: [{ ...demoM1Workspace.launchItems[0]!, branch: "feature/checkout" }],
  results: [result]
};

function markup(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function renderLaunch(tab: string, selected = result) {
  return markup(
    renderWorkspaceSurface(
      "launch",
      onlineApiState,
      { ...workspace, results: [selected] },
      selected.id,
      1,
      {
        launchRouteResultTab: tab
      }
    )
  );
}

function element<T extends HTMLElement = HTMLElement>(parent: ParentNode, selector: string): T {
  const match = parent.querySelector<T>(selector);
  if (!match) throw new Error(`Missing element ${selector}`);
  return match;
}

describe("project settings, catalog and splitter interactions", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("only opens the participants' role matrix on request and restores focus on Escape", () => {
    act(() =>
      root.render(
        <AccessTab
          canEdit
          enterpriseReady={false}
          settings={demoProjectSettings}
          onSave={vi.fn()}
        />
      )
    );
    const open = element(container, 'button[aria-label="Показать матрицу прав"]');
    expect(open.title).toBe("Показать матрицу прав");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).not.toContain("Матрица прав");
    open.focus();
    act(() => open.click());
    const dialog = element(container, '[role="dialog"]');
    expect(dialog.querySelector("h2")?.textContent).toBe("Матрица прав");
    expect(dialog.querySelector('[role="table"]')?.textContent).toContain("Просмотр запусков");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(open);
  });

  it("discards cancelled and invalid provider drafts and sends just one valid change", async () => {
    const settings = demoProjectSettings;
    const providers = [...settings.integrationProviders];
    const save = vi.fn<(change: ProjectAccessChange) => void>();
    const render = (integrationProviders = providers) =>
      act(() =>
        root.render(
          <IntegrationsTab canEdit settings={{ ...settings, integrationProviders }} onSave={save} />
        )
      );
    render();

    const click = async (target: ParentNode, name: string) => {
      const button = Array.from(target.querySelectorAll("button")).find(
        (item) => item.textContent?.trim() === name
      );
      if (!button) throw new Error(`Missing button ${name}`);
      await act(async () => button.click());
    };
    const dialog = () => element(container, '[role="dialog"]');
    const fill = (name: string, value: string) => {
      const input = element<HTMLInputElement>(dialog(), `input[name="${name}"]`);
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const names = () =>
      Array.from(
        container.querySelectorAll('[role="table"] [role="row"] strong'),
        (node) => node.textContent
      );
    const originalNames = providers.map((provider) => provider.name);

    await click(container, "Добавить");
    await click(dialog(), "Добавить");
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      "Укажите название интеграции."
    );
    expect(document.activeElement).toBe(dialog().querySelector('[name="name"]'));
    fill("name", "Черновик");
    expect(names()).toEqual(originalNames);
    await click(dialog(), "Отмена");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(names()).toEqual(originalNames);
    await click(container, "Добавить");
    expect(element<HTMLInputElement>(dialog(), '[name="name"]').value).toBe("");
    fill("name", "QA Tracker");
    fill("source", "QA_KEY");
    fill("template", "https://example.test/issues/{value}");
    expect(save).not.toHaveBeenCalled();
    expect(names()).toEqual(originalNames);

    await click(dialog(), "Добавить");
    expect(save).toHaveBeenCalledExactlyOnceWith({
      section: "integrationProviders",
      integrationProviders: [
        ...providers,
        expect.objectContaining({
          name: "QA Tracker",
          source: { kind: "label", matchMode: "first", name: "QA_KEY" },
          baseUrl: "https://example.test/issues/",
          suffixTemplate: "{value}"
        })
      ]
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const change = save.mock.calls[0]![0];
    if (change.section !== "integrationProviders") throw new Error("Unexpected section");
    render(change.integrationProviders);
    expect(names()).toEqual([...originalNames, "QA Tracker"]);
    expect(settings.integrationProviders).toEqual(providers);
  });

  it("keeps a dedicated catalog and case page, with working back, tag and history buttons", async () => {
    vi.spyOn(filtersApi, "loadThqlFiltersFromApi").mockResolvedValue([]);
    const onSelect = vi.fn();
    const onOpenList = vi.fn();
    const onOpenResult = vi.fn();
    const onOpenLaunchResultsByTag = vi.fn();
    const render = async (selectedId?: string) =>
      act(async () =>
        root.render(
          <TestCaseDetailReferenceScreen
            results={[result]}
            selectedId={selectedId}
            onSelect={onSelect}
            onOpenList={onOpenList}
            onOpenResult={onOpenResult}
            onOpenLaunchResultsByTag={onOpenLaunchResultsByTag}
          />
        )
      );
    await render();
    const catalog = element(container, ".case-list-page");
    expect(container.querySelector('.case-detail-page, [role="separator"]')).toBeNull();
    const row = element(catalog, `button[data-case-id="${result.id}"]`);
    act(() => row.click());
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(result.id);
    await render(result.id);
    const page = element(container, ".case-detail-page");
    expect(container.querySelector('.case-list-page, [role="separator"]')).toBeNull();
    expect(page.querySelector(".tc-detail-reference-duration-card")).toBeNull();
    expect(page.textContent).not.toContain("Ожидаемая длительность");
    expect(page.querySelector('[title="Ожидаемая длительность"]')).toBeNull();
    const facts = element(page, 'dl[aria-label="Основные данные тест-кейса"]');
    expect(facts.querySelector('[title="Длительность"] dd')?.textContent).toBe("1,25 с");
    expect(facts.querySelector('[title="Слой"] dd')?.textContent).toBe(result.layer);
    expect(facts.querySelector('[title="Владелец"] dd')?.textContent).toBe(result.owner);

    const rail = element(page, ".tc-detail-reference-side-rail");
    const groups = Array.from(rail.querySelectorAll('[role="group"]'), (group) =>
      group.getAttribute("aria-label")
    );
    expect(groups).toEqual(
      expect.arrayContaining([
        "Теги",
        "Кастомные поля",
        "Ключи теста",
        "Ссылки",
        "Дефекты и задачи"
      ])
    );
    expect(rail.querySelector('[aria-label="Ключи теста"] h3')?.textContent).toBe("Ключи теста");
    expect(
      rail.querySelector('[aria-label="Ключи теста"] .rail-section--chips span')?.textContent
    ).toBe("QA/101");
    const link = element(rail, '[aria-label="Ссылки"] a');
    expect(link.getAttribute("href")).toBe("https://example.test/issues/QA-42");
    expect(link.textContent).toBe("QA-42");
    expect(rail.textContent).not.toContain("https://example.test/legacy");
    const tag = element(rail, '[aria-label="Теги"] button');
    act(() => tag.click());
    expect(onOpenLaunchResultsByTag).toHaveBeenCalledExactlyOnceWith("checkout", result.id);

    const history = element(rail, "button.tc-detail-reference-history-item.failed");
    expect(history.getAttribute("aria-label")).toContain("Regression run: Провален");
    expect(history.textContent).not.toContain("Провален");
    act(() => history.click());
    expect(onOpenResult).toHaveBeenCalledExactlyOnceWith(
      point.resultUuid,
      point.launchId,
      result.id
    );
    act(() => element(page, 'button[aria-label="К списку тест-кейсов"]').click());
    expect(onOpenList).toHaveBeenCalledTimes(1);
    await render();
    expect(document.activeElement).toBe(element(container, `button[data-case-id="${result.id}"]`));
  });

  it("observes launch width, restores it across tabs and ends cancelled drags", async () => {
    vi.spyOn(filtersApi, "loadThqlFiltersFromApi").mockResolvedValue([]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({}, { status: 503 })));
    let containerWidth = 1400;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(30, 0, containerWidth, 800)
    );
    const observers = new Map<Element, () => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private target?: Element;
        constructor(private readonly callback: () => void) {}
        observe(target: Element) {
          this.target = target;
          observers.set(target, this.callback);
        }
        disconnect() {
          if (this.target) observers.delete(this.target);
        }
      }
    );
    const key = "testhistory:launch-detail-list-width-v3";
    localStorage.setItem("testhistory:launch-results-list-width", "970");
    const render = async (tab: "results" | "errors") => {
      await act(async () =>
        root.render(
          <LaunchesReferenceScreen
            key={tab}
            launchItems={workspace.launchItems}
            results={[]}
            routeLaunchId={point.launchId}
            routeLaunchTab={tab}
          />
        )
      );
      return element(container, ".launches-reference-split");
    };
    const width = () =>
      Number(element(container, '[role="separator"]').getAttribute("aria-valuenow"));
    const split = await render("results");
    expect(width()).toBe(Math.round(containerWidth * 0.43));
    for (containerWidth of [980, 1120, 2000, 3400, 1400]) {
      act(() => observers.get(split)!());
      const max = Math.min(1080, containerWidth - 512);
      expect(width()).toBe(Math.min(max, Math.round(containerWidth * 0.43)));
      expect(Number(element(split, '[role="separator"]').getAttribute("aria-valuemax"))).toBe(max);
    }
    const handle = element(split, '[role="separator"]');
    const send = (target: EventTarget, type: string, id: number, x = 0) =>
      act(() => {
        const event = new MouseEvent(type, { bubbles: true, clientX: x });
        Object.defineProperty(event, "pointerId", { value: id });
        target.dispatchEvent(event);
      });
    let preferred = width();
    for (const end of ["pointercancel", "lostpointercapture", "blur", "pointerup"]) {
      send(handle, "pointerdown", 7);
      expect(document.body.classList.contains("launches-reference-is-resizing")).toBe(true);
      send(window, "pointermove", 8, 420);
      expect(width()).toBe(preferred);
      preferred += 19;
      send(window, "pointermove", 7, preferred + 30);
      expect(width()).toBe(preferred);
      send(end === "lostpointercapture" ? handle : window, end, 7);
      expect(document.body.classList.contains("launches-reference-is-resizing")).toBe(false);
      send(window, "pointermove", 7, 600);
      expect(width()).toBe(preferred);
      expect(localStorage.getItem(key)).toBe(String(preferred));
    }
    send(handle, "pointerdown", 7);
    const errors = await render("errors");
    expect(observers.has(split)).toBe(false);
    expect(document.body.classList.contains("launches-reference-is-resizing")).toBe(false);
    expect(width()).toBe(preferred);
    containerWidth = 960;
    act(() => observers.get(errors)!());
    expect(width()).toBe(448);
    containerWidth = 1700;
    act(() => observers.get(errors)!());
    expect(width()).toBe(preferred);
  });

  it.each([
    {
      mode: "defects",
      key: "testhistory:defect-list-width",
      variable: "--defects-reference-list-width",
      selector: ".defects-reference-screen"
    },
    {
      mode: "launch",
      key: "testhistory:launch-detail-list-width-v3",
      variable: "--launch-split-list-width",
      selector: ".launches-reference-split"
    }
  ])(
    "clamps and restores the $mode list width after keyboard navigation",
    async ({ mode, key, variable, selector }) => {
      vi.spyOn(filtersApi, "loadThqlFiltersFromApi").mockResolvedValue([]);
      // jsdom has no layout. Give the launch split enough room for both columns.
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 1700, 800)
      );
      localStorage.setItem(key, "400");
      const render = async (version: number) => {
        await act(async () =>
          root.render(
            mode === "defects" ? (
              <DefectsReferenceScreen
                key={version}
                results={[result]}
                routeDefectId={result.defect}
              />
            ) : (
              <LaunchesReferenceScreen
                key={version}
                launchItems={workspace.launchItems}
                results={[]}
                routeLaunchId={point.launchId}
                routeLaunchTab="results"
              />
            )
          )
        );
      };
      await render(1);
      const separator = element(container, 'button[role="separator"]');
      expect(
        separator.classList.contains(
          mode === "defects" ? "defects-reference-splitter" : "launches-reference-split-resizer"
        )
      ).toBe(true);
      const min = Number(separator.getAttribute("aria-valuemin"));
      const max = Number(separator.getAttribute("aria-valuemax"));
      let width = 400;
      expect(separator.getAttribute("aria-valuenow")).toBe(String(width));
      expect(min).toBeLessThan(width);
      expect(max).toBeGreaterThan(width);
      for (const keyName of [
        "ArrowRight",
        "ArrowUp",
        ...Array(4).fill("ArrowLeft"),
        "ArrowRight"
      ]) {
        const event = new KeyboardEvent("keydown", {
          key: keyName,
          bubbles: true,
          cancelable: true
        });
        act(() => {
          separator.dispatchEvent(event);
        });
        const step = keyName === "ArrowRight" ? 24 : keyName === "ArrowLeft" ? -24 : 0;
        width = Math.min(max, Math.max(min, width + step));
        expect(event.defaultPrevented).toBe(step !== 0);
        expect(separator.getAttribute("aria-valuenow")).toBe(String(width));
        expect(element(container, selector).style.getPropertyValue(variable)).toBe(width + "px");
        expect(localStorage.getItem(key)).toBe(String(width));
      }
      await render(2);
      expect(element(container, '[role="separator"]').getAttribute("aria-valuenow")).toBe(
        String(width)
      );
      if (mode === "launch") {
        const errors = markup(
          renderToStaticMarkup(
            <LaunchesReferenceScreen
              launchItems={workspace.launchItems}
              results={[result]}
              routeLaunchId={point.launchId}
              routeLaunchTab="errors"
            />
          )
        );
        const handle = element(errors, '.launches-reference-errors [role="separator"]');
        expect(handle.getAttribute("aria-valuenow")).toBe(String(width));
        expect(localStorage.getItem("testhistory:launch-results-list-width")).toBeNull();
        expect(localStorage.getItem("testhistory:launch-errors-list-width")).toBeNull();
      }
    }
  );
});

describe("reference screen content and navigation", () => {
  it("uses plain links when the detailed links are empty and leaves empty rails heading-only", () => {
    const empty = { ...result, historyPoints: [], linkDetails: [], testKeys: [] };
    const screen = markup(
      renderSelectedCaseTab("overview", onlineApiState, { ...workspace, results: [empty] })
    );
    const rail = element(screen, ".tc-detail-reference-side-rail");
    expect(element(rail, '[aria-label="Ссылки"] a').getAttribute("href")).toBe(
      "https://example.test/legacy"
    );
    const history = element(rail, ".tc-detail-reference-history-card.is-empty");
    const keys = element(rail, '[aria-label="Ключи теста"] section.is-empty');
    for (const section of [history, keys]) {
      expect(section.children).toHaveLength(1);
      expect(section.firstElementChild?.tagName).toBe("H3");
    }
    expect(history.textContent?.trim()).toBe("Запуски АТ");
    expect(keys.textContent?.trim()).toBe("Ключи теста");
    expect(screen.body.textContent).not.toMatch(/Нет ключей теста|Test keys/i);
  });

  it("renders a localized branch and distinct duration, key and link chips on the selected result", () => {
    const list = markup(renderWorkspaceSurface("launch", onlineApiState, workspace));
    const meta = element(list, ".launches-reference-list-meta");
    const branch = Array.from(meta.querySelectorAll("small")).find(
      (item) => item.textContent === "Ветка"
    );
    expect(branch?.nextElementSibling?.textContent).toBe("feature/checkout");
    expect(meta.textContent).not.toContain("Branch:");
    const page = renderLaunch("overview");
    const report = element(page, ".launches-reference-result-report");
    const rail = element(report, ".launches-reference-result-rail");
    const labels = Array.from(rail.querySelectorAll("h4"), (heading) => heading.textContent);
    expect(labels).toEqual(expect.arrayContaining(["Ключи теста", "Данные результата"]));
    expect(rail.textContent).not.toMatch(/Test keys|Ожидаемая длительность|Длительность: 1\.25s/i);
    const chips = Array.from(
      rail.querySelectorAll(".launches-reference-value-list > span"),
      (span) => span.textContent
    );
    expect(chips).toEqual(expect.arrayContaining(["QA/101", "Слой: " + result.layer]));
    const link = element(rail, ".launches-reference-value-list > a");
    expect(link.getAttribute("href")).toBe("https://example.test/issues/QA-42");
    expect(link.textContent).toBe("QA-42");
    expect(report.querySelector(".launches-reference-result-duration")?.textContent).toBe("1,25 с");
    expect(
      page.querySelector('.launches-reference-tabs [aria-current="page"]')?.textContent
    ).toContain("Результаты");
    expect(
      report.querySelector('.launches-reference-result-tabs .active[aria-current="page"]')
        ?.textContent
    ).toBe("Обзор");
  });

  it("marks an unavailable attachment in Russian without exposing internal descriptor fields", () => {
    const page = renderLaunch("attachments", {
      ...result,
      steps: [],
      attachments: [
        {
          name: "artifact.bin",
          mediaType: "application/octet-stream",
          size: "1 KB",
          source: "internal-source-id",
          retained: false
        }
      ]
    });
    const row = element(page, ".launches-reference-attachment");
    expect(row.textContent).toContain("artifact.bin");
    expect(row.textContent).toContain("Просмотр недоступен");
    expect(row.textContent).not.toMatch(
      /Unsupported preview|Content unavailable|image metadata only|no raw payload|no signed URL|internal-source-id/i
    );
    expect(row.querySelector("button, a")).toBeNull();
  });

  it("keeps internal defect routes and external tracker links distinct on both detail tabs", () => {
    const launch = renderLaunch("defects");
    const selectedCase = markup(renderSelectedCaseTab("defects", onlineApiState, workspace));
    for (const [page, prefix] of [
      [launch, "launches-reference"],
      [selectedCase, "tc-detail-reference"]
    ] as const) {
      const rows = page.querySelectorAll(`.${prefix}-defects article > .${prefix}-defect-copy`);
      expect(rows).toHaveLength(2);
      const internal = element<HTMLAnchorElement>(rows[0]!, "a");
      expect(getRouteFromHash(internal.hash)).toMatchObject({
        mode: "defects",
        defectId: result.defect
      });
      expect(rows[0]!.textContent).toContain("Внутренний дефект");
      const external = element<HTMLAnchorElement>(rows[1]!, "a");
      expect(external.href).toBe("https://example.test/issues/QA-42");
      expect(external.target).toBe("_blank");
      expect(external.rel).toContain("noreferrer");
      expect(rows[1]!.textContent).toContain("Задача из баг-трекера");
    }
    expect(
      selectedCase.querySelector('.tc-detail-reference-tabs .active[aria-current="page"]')
        ?.textContent
    ).toContain("Дефекты");
  });

  it("orders the defect's evidence and links to the original result, launch and case", () => {
    const linked = {
      ...withoutOptional(result, "historyCompare"),
      trace: { message: "Expected a receipt", stack: [] }
    };
    const page = markup(
      renderWorkspaceSurface(
        "defects",
        onlineApiState,
        { ...workspace, results: [linked] },
        result.id,
        0,
        {
          defectRouteId: "defect:0123abcd"
        }
      )
    );
    const detail = element(page, ".defects-reference-detail-panel");
    const headings = Array.from(detail.querySelectorAll(".defects-reference-section h3"), (node) =>
      node.textContent?.trim()
    );
    expect(headings).toEqual([
      "Причина сбоя",
      "Результаты тестов (1)",
      "Запуски (1)",
      "Тест-кейсы (1)"
    ]);
    expect(detail.querySelector(".defect-message")?.textContent).toBe(linked.trace.message);
    expect(detail.textContent).not.toMatch(/Создатель:|Правила автоматизации/);
    const columns = Array.from(
      detail.querySelectorAll(".defects-reference-result-head span"),
      (node) => node.textContent
    );
    expect(columns).toEqual(["Статус", "Результат", "Владелец / теги", "Длительность"]);
    const row = element<HTMLAnchorElement>(detail, "a.defects-reference-result-row");
    expect(getRouteFromHash(row.hash)).toMatchObject({
      mode: "launch",
      launchId: point.launchId,
      resultId: point.resultUuid,
      resultTab: "overview"
    });
    expect(row.querySelector(".defects-reference-result-tags")?.textContent).toContain("checkout");
    expect(row.querySelector(".defect-duration")?.textContent).toBe("1,25 с");
    const routes = Array.from(
      detail.querySelectorAll<HTMLAnchorElement>(".defects-reference-simple-list a"),
      (link) => getRouteFromHash(link.hash)
    );
    expect(routes).toContainEqual(
      expect.objectContaining({ mode: "launch", launchId: point.launchId })
    );
    expect(routes).toContainEqual(
      expect.objectContaining({ mode: "case", testCaseId: "QA/101", testCaseTab: "overview" })
    );
  });
});

describe("launch dashboard summary", () => {
  afterEach(() => {
    localStorage.removeItem(settingsStorageKey());
  });

  it("retains the saved pass-rate metric identifier independently of the displayed title", () => {
    const widget = defaultDashboardWidgets.find(({ id }) => id === "dashboard-default-pass-rate");
    expect(widget?.metric).toBe("Успешность");
  });

  it.each([
    { query: "", expected: "12 345" },
    { query: 'status = "failed"', expected: "1 234" }
  ])(
    "formats the applicable total for query '$query' using Russian grouping",
    ({ query, expected }) => {
      const id = "personal-launch-summary";
      const aggregate: LaunchDashboardAggregateReadModel = {
        kind: "launch-dashboard-aggregate",
        launchId: point.launchId,
        projectId: "demo",
        totalResults: 12345,
        widgets: [
          {
            id,
            status: "ready",
            filteredCount: 1234,
            passedCount: 0,
            passRate: 0,
            averageDurationMs: null,
            averageDuration: "—",
            retryCount: null,
            metricKind: "count",
            value: "1234",
            groupCount: 1,
            groupsTruncated: false,
            groups: [{ key: "failed", label: "Проваленные", value: 1234, percent: 100 }],
            tableRows: []
          }
        ]
      };
      if (query)
        localStorage.setItem(settingsStorageKey(), JSON.stringify({ [id]: { thql: query } }));
      const page = markup(
        renderToStaticMarkup(
          <WidgetSettingsProvider>
            <DashboardLaunchSummary
              aggregate={aggregate}
              launch={workspace.launchItems[0]}
              onRefresh={vi.fn()}
            />
          </WidgetSettingsProvider>
        )
      );
      const total = element<HTMLAnchorElement>(page, ".dashboard-launch-summary__metric.is-total");
      expect(total.querySelector("strong")?.textContent?.replace(/\s/g, " ")).toBe(expected);
      const route = getRouteFromHash(total.hash);
      expect(route).toMatchObject({
        mode: "launch",
        launchId: point.launchId,
        launchTab: "results"
      });
      if (query) expect(route.launchQuery).toContain(query);
      else expect(route.launchQuery).toBeUndefined();
    }
  );
});
