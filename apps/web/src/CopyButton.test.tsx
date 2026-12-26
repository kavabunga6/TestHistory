// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CopyButton } from "./CopyButton.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const button = () => host.querySelector("button")!;
const click = () => act(async () => button().click());
const render = (value: string) =>
  act(async () => root.render(<CopyButton value={value} label="Copy" />));

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([true, false])(
  "restores modal focus after copying over HTTP (success: %s)",
  async (success) => {
    vi.stubGlobal("navigator", { clipboard: undefined });
    const command = Object.getOwnPropertyDescriptor(document, "execCommand");
    host.setAttribute("role", "dialog");
    let copied: string | undefined;
    const execCommand = vi.fn(() => {
      const input = document.activeElement as HTMLTextAreaElement;
      if (host.contains(input))
        copied = input.value.slice(input.selectionStart, input.selectionEnd);
      return success;
    });
    Object.defineProperty(document, "execCommand", { configurable: true, value: execCommand });
    try {
      await render("Case 42");
      button().focus();
      await click();
      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(copied).toBe("Case 42");
      expect(document.activeElement).toBe(button());
      expect(document.querySelector("textarea")).toBeNull();
      expect(host.textContent).toBe(success ? "Скопировано" : "Не удалось скопировать");
    } finally {
      if (command) Object.defineProperty(document, "execCommand", command);
      else Reflect.deleteProperty(document, "execCommand");
    }
  }
);

it("never includes the copied value in markup or error feedback and ignores stale completions", async () => {
  const secret = "sample-value-for-copy";
  let finish!: () => void;
  const first = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const writeText = vi.fn().mockReturnValueOnce(first).mockRejectedValueOnce(new Error(secret));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await render("previous");
  await click();
  await render(secret);
  await click();
  await act(async () => finish());
  expect(writeText).toHaveBeenLastCalledWith(secret);
  expect(host.innerHTML).not.toContain(secret);
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Не удалось скопировать");
  await render("next");
  expect(host.querySelector('[role="status"]')).toBeNull();
});

it("offers the exact selection for manual copying when enabled and clears the transient message", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("navigator", {
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }
  });
  const steps = "Open\tReady\nConfirm\tSaved";
  await act(async () =>
    root.render(
      <CopyButton label="Copy" caption="Copy steps" value={steps} manualHint="Use Ctrl+C" />
    )
  );
  await click();
  const field = host.querySelector("textarea")!;
  expect(document.activeElement).toBe(field);
  expect(field.readOnly).toBe(true);
  expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(steps);
  await act(async () => {
    field.dispatchEvent(new Event("copy", { bubbles: true }));
    vi.advanceTimersByTime(0);
  });
  expect(host.querySelector("textarea")).toBeNull();
  expect(document.activeElement).toBe(button());
  expect(button().dataset.state).toBe("copied");
  expect(button().textContent).toBe("Copy steps");
  await act(async () => {
    vi.advanceTimersByTime(2500);
  });
  expect(host.querySelector('[role="status"]')).toBeNull();
});
