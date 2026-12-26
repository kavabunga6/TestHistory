// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { CopyDefectText, DefectDescription } from "./DefectDescription.js";
import { DefectsReferenceScreen } from "./DefectsReferenceScreen.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(["at app.run(Suite.kt:<line>", "at async app.run (app.js:5:6)", "at /app.js:<line>:<col>"])(
  "keeps prose separate from the stack starting with %s",
  async (frame) => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const message = "At 10.30 the service stopped\nRetry failed";
    try {
      await act(async () =>
        root.render(<DefectDescription text={`${message}\n${frame}`} title="Failure" />)
      );
      expect(host.querySelector(".defect-message")?.textContent).toBe(message);
      expect(host.querySelector(".defect-trace code")?.textContent).toBe(frame);
    } finally {
      await act(async () => root.unmount());
    }
  }
);

it.each([true, false])("restores focus after copying over HTTP (success: %s)", async (success) => {
  vi.stubGlobal("navigator", { clipboard: undefined });
  const command = Object.getOwnPropertyDescriptor(document, "execCommand");
  let copied: string | undefined;
  const execCommand = vi.fn(() => {
    const input = document.activeElement as HTMLTextAreaElement;
    copied = input.value.slice(input.selectionStart, input.selectionEnd);
    return success;
  });
  Object.defineProperty(document, "execCommand", { configurable: true, value: execCommand });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<CopyDefectText value="Case 42" label="Copy" />));
    const button = host.querySelector("button")!;
    button.focus();
    await act(async () => button.click());
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(copied).toBe("Case 42");
    expect(document.activeElement).toBe(button);
    expect(document.querySelector("textarea")).toBeNull();
    expect(host.textContent).toBe(success ? "Скопировано" : "Не удалось скопировать");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    if (command) Object.defineProperty(document, "execCommand", command);
    else Reflect.deleteProperty(document, "execCommand");
  }
});

it("copies the complete original signature, keeps case links intact and resets the stack on selection", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const host = document.createElement("div");
  const root = createRoot(host);
  const caseId = "abc12345".repeat(8);
  const name = "Checkout took too long";
  const results = ["BUG-1", "BUG-2"].map((id) => ({
    ...demoM1Workspace.results[0]!,
    id,
    name,
    defect: id,
    defectStatus: "closed" as const,
    testKeys: [caseId],
    description: [
      name,
      "Timeout <error>",
      ...Array.from({ length: 10 }, (_, n) => `  at payments.run${n}(Cart.kt:42)`)
    ].join("\r\n")
  }));
  const render = (id: string) =>
    act(async () => root.render(<DefectsReferenceScreen results={results} routeDefectId={id} />));
  const click = (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await render("BUG-1");
    expect(host.querySelector(".defect-message")?.textContent).toBe("Timeout <error>");
    expect(host.querySelector(".defect-trace")?.textContent).not.toContain("run9");
    await click('button[aria-label="Скопировать описание дефекта"]');
    expect(writeText).toHaveBeenLastCalledWith(results[0]!.description);
    expect(host.textContent).toContain("Скопировано");
    const link = host.querySelector('a[href^="#case/"]')!;
    expect(link.getAttribute("href")).toContain(caseId);
    expect(link.textContent).toContain("abc12345…c12345");
    await click('button[aria-label="Скопировать ID тест-кейса"]');
    expect(writeText).toHaveBeenLastCalledWith(caseId);
    await click(".defect-trace button");
    expect(host.querySelector(".defect-trace")?.textContent).toContain("run9");
    await render("BUG-2");
    expect(host.querySelector(".defect-trace button")?.getAttribute("aria-expanded")).toBe("false");
    expect(host.textContent).not.toContain("Скопировано");
    writeText.mockRejectedValueOnce(new Error("denied"));
    await click('button[aria-label="Скопировать описание дефекта"]');
    expect(host.textContent).toContain("Не удалось скопировать");
  } finally {
    await act(async () => root.unmount());
  }
});
