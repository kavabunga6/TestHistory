// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { resultText } from "../i18n/resultText.js";
import { withResultQuarantine } from "../resultQuarantine.js";
import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { ResultReport } from "./LaunchesResultReport.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("result report navigation", () => {
  it("shows the result UUID separately from the Allure ID and links an external issue", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const result = {
      ...demoM1Workspace.results[0]!,
      id: "result-uuid-123",
      testCaseId: "   ",
      allureId: "A-1042",
      defect: "PAY-337",
      issues: ["PAY-337"],
      linkDetails: [{ label: "PAY-337", url: "https://tracker.example.test/PAY-337" }]
    };

    try {
      act(() =>
        root.render(
          <ResultReport
            result={result}
            onSelectResult={undefined}
            onOpenTestCase={vi.fn()}
            onUnlinkResultDefect={() => undefined}
            routeTab="defects"
          />
        )
      );
      expect(container.textContent).toContain("ID результата: result-uuid-123");
      expect(container.textContent).toContain("Allure ID: A-1042");
      expect(container.querySelector(".launches-reference-result-case-link")).toBeNull();
      expect(
        container.querySelector<HTMLButtonElement>(
          '[aria-label="Скопировать ID результата result-uuid-123"]'
        )
      ).not.toBeNull();
      expect(
        container.querySelector<HTMLAnchorElement>('a[href="https://tracker.example.test/PAY-337"]')
          ?.textContent
      ).toBe("PAY-337");
      expect(container.querySelector('a[href="#defects/PAY-337"]')).toBeNull();
      expect(container.querySelector(".launches-reference-defect-unlink")).toBeNull();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("shows a separate test-case ID and opens the case using the API testCaseId", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onOpenTestCase = vi.fn();
    const result = {
      ...demoM1Workspace.results[0]!,
      id: "result-uuid-123",
      testCaseId: "case-checkout-1042",
      allureId: "case-checkout-1042"
    };

    try {
      act(() =>
        root.render(
          <ResultReport
            result={result}
            onSelectResult={undefined}
            onOpenTestCase={onOpenTestCase}
          />
        )
      );

      expect(container.textContent).toContain("ID результата: result-uuid-123");
      const caseLink = container.querySelector<HTMLButtonElement>(
        ".launches-reference-result-case-link"
      );
      expect(caseLink?.textContent).toContain("Тест-кейс: case-checkout-1042");
      expect(container.textContent).not.toContain("Allure ID: case-checkout-1042");
      act(() => caseLink?.click());
      expect(onOpenTestCase).toHaveBeenCalledExactlyOnceWith("case-checkout-1042");
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("labels a fallback history identifier without calling it an Allure ID", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const result = {
      ...demoM1Workspace.results[0]!,
      id: "result-uuid-123",
      testCaseId: "suite.checkout",
      allureId: "history-checkout-1",
      allureIdSource: "historyId" as const
    };

    try {
      act(() => root.render(<ResultReport result={result} onSelectResult={undefined} />));
      expect(container.textContent).toContain("Тест-кейс: suite.checkout");
      expect(container.textContent).toContain("History ID: history-checkout-1");
      expect(container.textContent).not.toContain("Allure ID: history-checkout-1");
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("offers every result tab through the visible sections picker", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onOpenTab = vi.fn();
    const attachment = {
      name: "log",
      source: "log.txt",
      mediaType: "text/plain",
      size: "1 KB",
      retained: true
    };
    const result = {
      ...withResultQuarantine(demoM1Workspace.results[0]!),
      historyPoints: [],
      attachments: [attachment],
      steps: [
        {
          name: "Checkout",
          status: "passed" as const,
          duration: "10ms",
          attachments: [{ ...attachment, source: "step.txt" }]
        }
      ]
    };

    try {
      act(() =>
        root.render(
          <ResultReport result={result} onSelectResult={undefined} onOpenTab={onOpenTab} />
        )
      );
      const picker = container.querySelector<HTMLDetailsElement>(
        ".launches-reference-result-tabs-wrap .screen-tabs__picker"
      );
      const nav = container.querySelector(".launches-reference-result-tabs")!;
      expect(nav.querySelector('[data-tab-id="history"]')?.textContent).toBe("История");
      expect(nav.querySelector('[data-tab-id="attachments"] > span')?.textContent).toBe("2");
      expect(nav.querySelector('[data-tab-id="attachments"]')?.getAttribute("title")).toBe(
        resultText.attachmentsAcrossResultSteps(2)
      );
      expect(nav.querySelector('[data-tab-id="quarantine"]:disabled')).not.toBeNull();
      expect(picker?.querySelector("summary")?.textContent).toContain("Разделы");
      act(() => {
        picker!.open = true;
      });
      const sections = Array.from(picker!.querySelectorAll<HTMLButtonElement>("button"));
      expect(sections).toHaveLength(nav.querySelectorAll("[data-tab-id]").length);
      expect(sections.some((button) => button.textContent === "История результатов")).toBe(true);
      expect(
        sections.find((button) => button.textContent?.includes("Вложения"))?.textContent
      ).toContain("2");
      expect(sections.find((button) => button.textContent === "Карантин")?.disabled).toBe(true);
      const fields = sections.find((button) => button.textContent?.includes("Поля и связи"));
      expect(fields).toBeDefined();
      act(() => fields?.click());
      expect(onOpenTab).toHaveBeenCalledWith("fields");
      expect(picker?.open).toBe(false);
      expect(document.activeElement).toBe(picker?.querySelector("summary"));
      expect(container.querySelector(".launches-reference-result-tab-panel")).not.toBeNull();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("closes the sections picker on Escape or an outside pointer without losing focus", () => {
    const container = document.createElement("div");
    const outside = document.createElement("button");
    document.body.append(container, outside);
    const root = createRoot(container);
    const result = demoM1Workspace.results[0]!;

    try {
      act(() => root.render(<ResultReport result={result} onSelectResult={undefined} />));
      const picker = container.querySelector<HTMLDetailsElement>(
        ".launches-reference-result-tabs-wrap .screen-tabs__picker"
      )!;
      const summary = picker.querySelector<HTMLElement>("summary")!;
      const menuButton = picker.querySelector<HTMLButtonElement>("div button")!;

      act(() => {
        picker.open = true;
        menuButton.focus();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(picker.open).toBe(false);
      expect(document.activeElement).toBe(summary);

      act(() => {
        picker.open = true;
        menuButton.focus();
        document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      expect(picker.open).toBe(false);
      expect(document.activeElement).toBe(summary);

      act(() => {
        picker.open = true;
        outside.focus();
        outside.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      expect(picker.open).toBe(false);
      expect(document.activeElement).toBe(outside);
    } finally {
      act(() => root.unmount());
      container.remove();
      outside.remove();
    }
  });

  it("keeps navigation and unlink for a real internal defect ID", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onUnlinkResultDefect = vi.fn();
    const result = {
      ...demoM1Workspace.results[0]!,
      id: "result-uuid-123",
      defect: "defect:1a2b3c4d",
      issues: []
    };

    try {
      act(() =>
        root.render(
          <ResultReport
            result={result}
            onSelectResult={undefined}
            onUnlinkResultDefect={onUnlinkResultDefect}
            routeTab="defects"
          />
        )
      );
      expect(container.querySelector('a[href="#defects/defect%3A1a2b3c4d"]')).not.toBeNull();
      const unlink = container.querySelector<HTMLButtonElement>(
        ".launches-reference-defect-unlink"
      );
      act(() => unlink?.click());
      expect(onUnlinkResultDefect).toHaveBeenCalledWith("result-uuid-123", "defect:1a2b3c4d");
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("jumps to the diagnostic attached to a deeply nested failed step", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    const trace = {
      message: "Deep assertion failed",
      stack: ["AssertionError: Deep assertion failed", "at verify payment"]
    };
    const result = {
      ...demoM1Workspace.results[0]!,
      id: "deep-failure",
      status: "failed" as const,
      trace,
      steps: [
        {
          name: "First level",
          status: "failed" as const,
          duration: "30ms",
          steps: [
            {
              name: "Second level",
              status: "failed" as const,
              duration: "20ms",
              steps: [{ name: "Assertion", status: "failed" as const, duration: "10ms", trace }]
            }
          ]
        }
      ]
    };

    try {
      act(() => root.render(<ResultReport result={result} onSelectResult={undefined} />));
      const target = container.querySelector<HTMLElement>(".launches-reference-step-failure");
      const jump = Array.from(container.querySelectorAll("button")).find((button) =>
        button.textContent?.includes("К шагу с ошибкой")
      );

      expect(target?.textContent).toContain("Deep assertion failed");
      expect(jump).toBeDefined();
      act(() => jump?.click());
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
      expect(document.activeElement).toBe(target);
    } finally {
      act(() => root.unmount());
      container.remove();
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
