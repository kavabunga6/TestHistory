// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ModalCloseButton, ModalDialog } from "./ModalDialog.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let opener: HTMLButtonElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  opener = document.createElement("button");
  document.body.append(opener, host);
  document.body.style.overflow = "auto";
  opener.focus();
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  opener.remove();
  host.remove();
  document.body.style.overflow = "";
});

function press(key: string, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  document.dispatchEvent(event);
  return event;
}

it("traps focus on enabled controls, respects nested overlays and restores the opener", () => {
  const close = vi.fn();
  act(() =>
    root.render(
      <ModalDialog labelledBy="outer" onClose={close}>
        <header>
          <h2 id="outer">Project</h2>
          <ModalCloseButton initialFocus label="Close" onClose={close} />
        </header>
        <div className="modal-dialog__body">
          <button type="button" disabled />
          <input />
          <button type="button" tabIndex={-1} />
          <button type="button" hidden />
          <dialog>
            <button type="button" />
          </dialog>
        </div>
      </ModalDialog>
    )
  );
  const first = host.querySelector(".modal-dialog__close");
  const last = host.querySelector("input");
  expect(document.activeElement).toBe(first);
  expect(document.body.style.overflow).toBe("hidden");
  expect(press("Tab", true).defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(last);
  expect(press("Tab").defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(first);

  const native = host.querySelector("dialog")!;
  native.open = true;
  expect(press("Tab").defaultPrevented).toBe(false);
  expect(press("Escape").defaultPrevented).toBe(false);
  native.open = false;
  const handled = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
  handled.preventDefault();
  document.dispatchEvent(handled);
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", repeat: true, cancelable: true })
  );
  expect(close).not.toHaveBeenCalled();
  expect(press("Escape").defaultPrevented).toBe(true);
  expect(close).toHaveBeenCalledOnce();
  act(() => root.render(null));
  expect(document.activeElement).toBe(opener);
  expect(document.body.style.overflow).toBe("auto");
});

it("keeps the topmost dialog open during saving and does not unlock the background early", () => {
  const outerClose = vi.fn();
  const innerClose = vi.fn();
  const render = (busy: boolean, show = true) =>
    act(() =>
      root.render(
        <>
          <ModalDialog labelledBy="outer" onClose={outerClose}>
            <h2 id="outer">Outer</h2>
          </ModalDialog>
          {show && (
            <ModalDialog labelledBy="inner" busy={busy} onClose={innerClose} closeOnBackdrop>
              <h2 id="inner">Inner</h2>
            </ModalDialog>
          )}
        </>
      )
    );
  render(true);
  const [outer, inner] = Array.from(host.querySelectorAll<HTMLElement>('[role="dialog"]'));
  expect(document.activeElement).toBe(inner);
  expect(press("Tab").defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(inner);
  const backdrop = inner!.parentElement!;
  const clickBackdrop = () =>
    backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  clickBackdrop();
  press("Escape");
  expect(innerClose).not.toHaveBeenCalled();
  expect(outerClose).not.toHaveBeenCalled();

  render(false);
  clickBackdrop();
  expect(innerClose).toHaveBeenCalledOnce();
  render(false, false);
  expect(document.activeElement).toBe(outer);
  expect(document.body.style.overflow).toBe("hidden");
  press("Escape");
  expect(outerClose).toHaveBeenCalledOnce();
  act(() => root.render(null));
  expect(document.activeElement).toBe(opener);
  expect(document.body.style.overflow).toBe("auto");
});
