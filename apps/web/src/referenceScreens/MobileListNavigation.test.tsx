// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { DefectsReferenceScreen } from "./DefectsReferenceScreen.js";
import { TestCaseDetailReferenceScreen } from "./TestCaseDetailReferenceScreen.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const desktopWidth = window.innerWidth;

afterEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: desktopWidth });
});

it.each([390, 1440])(
  "opens a standalone case at %i px and restores the list on return",
  (width) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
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
  }
);

it("returns from a mobile defect detail to the defect list route", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  const result = {
    ...demoM1Workspace.results[0]!,
    defect: "BUG-MOBILE",
    status: "failed" as const
  };
  const onOpenDefect = vi.fn();
  const onOpenList = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() =>
      root.render(
        <DefectsReferenceScreen
          results={[result]}
          onOpenDefect={onOpenDefect}
          onOpenList={onOpenList}
        />
      )
    );
    expect(container.querySelector(".defects-reference-screen")?.className).toContain(
      "is-mobile-list-route"
    );
    expect(
      container
        .querySelector<HTMLButtonElement>(".defects-reference-row")
        ?.getAttribute("aria-pressed")
    ).toBe("false");
    act(() => container.querySelector<HTMLButtonElement>(".defects-reference-row")?.click());
    expect(onOpenDefect).toHaveBeenCalledWith("BUG-MOBILE");

    act(() =>
      root.render(
        <DefectsReferenceScreen
          results={[result]}
          routeDefectId="BUG-MOBILE"
          onOpenDefect={onOpenDefect}
          onOpenList={onOpenList}
        />
      )
    );
    expect(container.querySelector(".defects-reference-screen")?.className).toContain(
      "is-mobile-detail-route"
    );
    act(() =>
      container.querySelector<HTMLButtonElement>(".defects-reference-mobile-back")?.click()
    );
    expect(onOpenList).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
