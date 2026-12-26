// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { WorkspaceNavigation } from "./WorkspaceNavigation.js";
import type { WorkspaceMode } from "./workspaceRouting.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkspaceNavigation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.clear();
  });

  it("remembers a collapsed sidebar and keeps active section names accessible", () => {
    act(() => root.render(<NavigationHarness initialMode="case" />));
    const toggle = () => container.querySelector<HTMLButtonElement>(".sidebar-resize")!;
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    act(() => root.render(null));
    act(() => root.render(<NavigationHarness initialMode="case" />));
    expect(container.querySelector(".sidebar--compact")).toBeTruthy();
    expect(container.querySelector(".nav-link.active")?.getAttribute("title")).toBe("Тест-кейсы");
    act(() => toggle().click());
    expect(container.querySelector(".sidebar--compact")).toBeNull();
  });

  it("marks the selected section as the only current sidebar link", () => {
    act(() => root.render(<NavigationHarness />));
    const launches = container.querySelector<HTMLButtonElement>('.nav-link[title="Запуски"]')!;
    act(() => launches.click());
    const current = container.querySelectorAll('.nav-link[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(launches);
  });

  it("opens projects from the current project and returns home from the brand", () => {
    act(() => root.render(<NavigationHarness initialMode="launch" />));
    const projectButton = container.querySelector<HTMLButtonElement>(".sidebar-current-project")!;
    expect(projectButton.title).toContain("Открыть проекты");
    act(() => projectButton.click());
    expect(container.querySelector('.nav-link[aria-current="page"]')?.textContent).toBe("Проекты");

    act(() => container.querySelector<HTMLButtonElement>(".brand-home")!.click());
    expect(container.querySelector('.nav-link[aria-current="page"]')?.textContent).toBe("Дашборды");
  });
});

function NavigationHarness({ initialMode = "dashboard" }: { initialMode?: WorkspaceMode }) {
  const [mode, setMode] = React.useState<WorkspaceMode>(initialMode);
  return (
    <WorkspaceNavigation
      activeMode={mode}
      onModeChange={setMode}
      selectedProjectName="Web Sandbox"
    />
  );
}
