// @vitest-environment jsdom
import type { AutomationCoverageReadModel } from "@testhistory/contracts";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DashboardReferenceScreen } from "./DashboardReferenceScreen.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

function fixture(days = 30): AutomationCoverageReadModel {
  return {
    kind: "automation-coverage",
    projectId: "project-1",
    days,
    linked: 1,
    total: 2,
    unlinked: 1,
    historyPartial: false,
    series: Array.from({ length: days }, (_, index) => ({
      date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
      total: 2,
      linked: index ? 1 : 0
    })),
    page: {
      limit: 25,
      offset: 0,
      returned: 2,
      total: 2,
      hasMore: false,
      cursor: null,
      nextCursor: null
    },
    items: [
      { id: "case/1", name: "Вход", automationIds: ["login-chrome", "login-safari"] },
      { id: "case/2", name: "Оплата", automationIds: [] }
    ]
  };
}

async function mount() {
  await act(async () =>
    root.render(
      <DashboardReferenceScreen
        tab="automation"
        projectId="project-1"
        storageScope="user:project-1"
      />
    )
  );
}
async function click(selector: string) {
  const button = container.querySelector<HTMLButtonElement>(selector);
  expect(button).not.toBeNull();
  await act(async () => button!.click());
}

it("counts a case with multiple links once, keeps project totals and restores the filtered list", async () => {
  const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const params = new URL(String(url), "http://localhost").searchParams;
    const data = fixture(Number(params.get("days")));
    if (params.get("filter") === "unlinked") {
      data.items = data.items.slice(1);
      data.page.returned = data.page.total = 1;
    }
    return Response.json(data);
  });
  await mount();
  expect(container.querySelector(".coverage-current .quality-number")?.textContent).toBe("50%");
  expect(container.querySelector(".coverage-row")?.getAttribute("href")).toBe(
    "#case/case%2F1/overview?from=coverage"
  );
  expect(container.querySelector(".coverage-row .coverage-state")?.textContent).toBe("2 АТ");
  expect(container.querySelector(".coverage-current .quality-change")?.textContent).toContain(
    "+50 п.п."
  );
  await click(".coverage-trend .boards-switch button:first-child");
  await click('.coverage-counts [data-filter="unlinked"]');
  await act(async () => root.render(null));
  await mount();
  expect(String(mock.mock.lastCall?.[0])).toContain(
    "/projects/project-1/automation-coverage?days=7&filter=unlinked"
  );
  expect(container.querySelector(".coverage-trend input")?.getAttribute("max")).toBe("6");
  expect(container.querySelectorAll(".coverage-row")).toHaveLength(1);
  expect(container.querySelector(".coverage-row")?.textContent).toContain("Оплата");
  expect(container.querySelector(".coverage-current .quality-number")?.textContent).toBe("50%");
});

it("leaves gaps in incomplete history and avoids a delta against an unknown baseline", async () => {
  const data = fixture();
  data.historyPartial = true;
  data.series[0]!.partial = true;
  data.series[10]!.partial = true;
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(data));
  await mount();
  expect(container.querySelector(".coverage-info")?.textContent).toContain("неполная");
  expect(container.querySelector(".coverage-current .quality-change")).toBeNull();
  expect(container.querySelectorAll(".coverage-plot path[stroke]")).toHaveLength(2);
});

it("does not display zero percent for a project with no current manual cases", async () => {
  const data = fixture();
  data.total = data.linked = data.unlinked = data.page.total = data.page.returned = 0;
  data.items = [];
  data.series = data.series.map(({ date }) => ({ date, total: 0, linked: 0 }));
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(data));
  await mount();
  expect(container.querySelector(".coverage-current .quality-number")?.textContent).toBe("—");
  expect(container.querySelector(".coverage-plot")).toBeNull();
  expect(container.querySelector(".coverage-rows")?.textContent).toContain("нет активных");
});

it("rejects data from a different project and retries without showing its cases", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ...fixture(), projectId: "other" }))
    .mockResolvedValueOnce(Response.json(fixture()));
  await mount();
  expect(container.querySelector(".coverage-row")).toBeNull();
  await click('[role="alert"] .dashboard-reference-secondary-button');
  expect(container.querySelectorAll(".coverage-row")).toHaveLength(2);
});

function editInput(selector: string, text: string) {
  const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(
      element,
      text
    );
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("validates the manual list query before saving and keeps the neighbouring widgets independent", async () => {
  const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const params = new URL(String(url), "http://localhost").searchParams;
    if (params.get("thql") === "bad")
      return Response.json({ message: "Invalid expression" }, { status: 400 });
    const data = fixture(Number(params.get("days")));
    if (params.get("thql") === "linked = false") {
      data.items = data.items.slice(1);
      data.series = data.series.map((entry) => ({ ...entry, total: 1, linked: 0 }));
      data.total = data.page.total = data.page.returned = 1;
      data.linked = 0;
    }
    return Response.json(data);
  });
  await mount();
  expect(mock).toHaveBeenCalledTimes(1);
  const settings = ".coverage-cases .board-widget-settings";
  const save = ".board-edit .dashboard-reference-primary-button";
  await click(settings);
  editInput(".board-edit textarea", "bad");
  await click(save);
  expect(container.querySelector(".board-edit [role=alert]")).not.toBeNull();
  expect(localStorage.length).toBe(0);
  editInput(".board-edit textarea", "linked = false");
  editInput(".board-edit-body > label input", "Запланировать АТ");
  await click('.board-edit-body fieldset input[type="checkbox"]');
  await click(".board-edit-actions button");
  expect(container.querySelector(".board-edit-actions [role=status]")?.textContent).toContain(
    "· 1"
  );
  await click(save);
  expect(container.querySelector(".coverage-current .quality-number")?.textContent).toBe("50%");
  expect(container.querySelector(".coverage-rows")?.textContent).toContain("Оплата");
  expect(container.querySelectorAll(".coverage-row")).toHaveLength(1);
  expect(container.querySelector(".coverage-id")).toBeNull();
  await act(async () =>
    root.render(
      <DashboardReferenceScreen
        tab="automation"
        projectId="project-1"
        storageScope="other:project-1"
      />
    )
  );
  expect(container.querySelectorAll(".coverage-row")).toHaveLength(2);
  await mount();
  expect(container.querySelector(".coverage-cases h2")?.textContent).toBe("Запланировать АТ");
  await click(settings);
  await click(".board-edit-reset");
  await click(save);
  expect(container.querySelectorAll(".coverage-row")).toHaveLength(2);
  expect(container.querySelector(".coverage-cases h2")?.textContent).toBe("Ручные кейсы");
});

it("uses the same THQL response for two matching views, and cancel leaves their storage intact", async () => {
  const key =
    "testhistory.dashboard.settings.v1:" + JSON.stringify(["project-1", "user:project-1"]);
  const saved = JSON.stringify({
    "coverage-current": { thql: 'tag = "smoke"' },
    "coverage-trend": { thql: 'tag = "smoke"' }
  });
  localStorage.setItem(key, saved);
  const mock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json(fixture()));
  await mount();
  expect(mock).toHaveBeenCalledTimes(2);
  await click(".coverage-trend .board-widget-settings");
  editInput(".board-edit textarea", "linked = false");
  await click(
    ".board-edit .dashboard-reference-modal-footer .dashboard-reference-secondary-button"
  );
  expect(localStorage.getItem(key)).toBe(saved);
  expect(mock).toHaveBeenCalledTimes(2);
});
