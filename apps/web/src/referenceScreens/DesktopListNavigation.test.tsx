// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { DefectsReferenceScreen } from "./DefectsReferenceScreen.js";
import { TestCaseDetailReferenceScreen } from "./TestCaseDetailReferenceScreen.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
});

it("redirects an unavailable quarantine link to the overview for a case without runs", () => {
  const result = { ...demoM1Workspace.results[0]!, totalResults: 0 };
  const onOpenTab = vi.fn();
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() =>
      root.render(
        <TestCaseDetailReferenceScreen
          results={[result]}
          selectedId={result.id}
          routeTab="quarantine"
          onOpenTab={onOpenTab}
          onSelect={vi.fn()}
        />
      )
    );
    const tabs = container.querySelector(".tc-detail-reference-tabs")!;
    expect(tabs.querySelector('[aria-current="page"]')?.textContent).toBe("Обзор");
    expect(tabs.textContent).not.toContain("Карантин");
    expect(onOpenTab).toHaveBeenCalledExactlyOnceWith("overview");
  } finally {
    act(() => root.unmount());
  }
});

it("opens a standalone case and restores the list on return", () => {
  vi.stubGlobal("innerWidth", 1440);
  const result = demoM1Workspace.results[0]!;
  const second = { ...result, id: "another-case", name: "Second case" };
  const onSelect = vi.fn();
  const onOpenList = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const render = (id?: string) =>
    act(() =>
      root.render(
        <TestCaseDetailReferenceScreen
          results={[result, second]}
          selectedId={id}
          onSelect={onSelect}
          onOpenList={onOpenList}
        />
      )
    );

  try {
    render();
    expect(container.querySelector(".case-list-page")).toBeTruthy();
    expect(container.querySelector(".tc-detail-reference-details")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
    container.querySelector(".tc-detail-reference-list")!.scrollTop = 73;
    act(() => container.querySelector<HTMLButtonElement>("[data-case-id]")!.click());
    expect(onSelect).toHaveBeenCalledWith(result.id);
    render(result.id);
    expect(container.querySelector(".case-detail-page")).toBeTruthy();
    expect(container.querySelector(".tc-detail-reference-list-panel")).toBeNull();
    expect(document.activeElement).toBe(container.querySelector("h2"));
    expect(
      container.querySelector<HTMLButtonElement>('[aria-label="Предыдущий тест-кейс"]')?.disabled
    ).toBe(true);
    act(() =>
      container.querySelector<HTMLButtonElement>('[aria-label="Следующий тест-кейс"]')!.click()
    );
    expect(onSelect).toHaveBeenLastCalledWith(second.id);
    render(second.id);
    expect(container.querySelector("h2")?.textContent).toBe(second.name);
    act(() => container.querySelector<HTMLButtonElement>(".case-page-back")!.click());
    expect(onOpenList).toHaveBeenCalledOnce();
    render();
    expect(document.activeElement?.getAttribute("data-case-id")).toBe(second.id);
    expect(container.querySelector(".tc-detail-reference-list")?.scrollTop).toBe(73);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("opens a defect from the list and keeps selection in sync with its route", () => {
  vi.stubGlobal("innerWidth", 1440);
  const result = {
    ...demoM1Workspace.results[0]!,
    defect: "BUG-MOBILE",
    status: "failed" as const
  };
  const second = { ...result, id: "another-result", defect: "BUG-2" };
  const onOpenDefect = vi.fn();
  const container = document.createElement("div");
  const root = createRoot(container);
  const render = (routeDefectId: string) =>
    act(() =>
      root.render(
        <DefectsReferenceScreen
          results={[result, second]}
          routeDefectId={routeDefectId}
          onOpenDefect={onOpenDefect}
        />
      )
    );
  const target = () =>
    container.querySelector<HTMLButtonElement>('.defects-reference-row[aria-label$="BUG-MOBILE"]')!;
  try {
    render(second.defect);
    expect(target().getAttribute("aria-pressed")).toBe("false");
    act(() => target().click());
    expect(onOpenDefect).toHaveBeenCalledExactlyOnceWith(result.defect);
    render(result.defect);
    expect(target().getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".defect-id code")?.textContent).toBe("#" + result.defect);
  } finally {
    act(() => root.unmount());
  }
});
