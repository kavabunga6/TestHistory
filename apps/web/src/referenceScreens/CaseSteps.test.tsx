// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CaseSteps } from "./CaseSteps.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const original = [
  { action: "Открыть товар", expected: "Открыта карточка" },
  { action: "Нажать «Купить»", expected: "Товар в корзине" },
  { action: "Оплатить", expected: "Заказ оформлен" }
];
const blank = { action: "", expected: "" };
let form: HTMLFormElement;
let root: ReturnType<typeof createRoot>;
const outline = vi.fn();

beforeEach(() => {
  form = document.createElement("form");
  document.body.append(form);
  root = createRoot(form);
});

afterEach(async () => {
  await act(async () => root.unmount());
  form.remove();
  vi.restoreAllMocks();
  outline.mockClear();
});

async function open(manualSteps = original, template?: "steps" | "checklist") {
  await act(async () =>
    root.render(
      <CaseSteps
        template={template}
        initial={{ manualSteps, scenario: "" }}
        error={undefined}
        onChange={vi.fn()}
        onOutlineChange={outline}
        onFocusStep={vi.fn()}
      />
    )
  );
}

function button(name: string) {
  return form.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!;
}

function field(name: string) {
  return form.querySelector<HTMLTextAreaElement>(`[aria-label="${name}"]`)!;
}

async function click(name: string) {
  await act(async () => button(name).click());
}

function values() {
  const data = new FormData(form);
  const expected = data.getAll("stepExpected");
  return data.getAll("stepAction").map((action, i) => ({ action, expected: expected[i] }));
}

async function key(target: HTMLElement, key: string, options?: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, ...options });
  await act(async () => {
    target.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

it("duplicates the latest multiline pair without sharing edits, and inserts directly underneath", async () => {
  await open();
  const pair = { action: "Текст\n  с отступом", expected: "Ожидание\nВторая строка" };
  field("Действие, шаг 2").value = pair.action;
  field("Ожидаемый результат, шаг 2").value = pair.expected;
  await click("Дублировать шаг 2");
  expect(values()).toEqual([original[0], pair, pair, original[2]]);
  expect(document.activeElement).toBe(field("Действие, шаг 3"));
  expect(outline).toHaveBeenLastCalledWith(["Открыть товар", "Текст", "Текст", "Оплатить"]);
  field("Действие, шаг 3").value = "Копия";
  await click("Вставить шаг после шага 2");
  expect(values()).toEqual([original[0], pair, blank, { ...pair, action: "Копия" }, original[2]]);
  expect(document.activeElement).toBe(field("Действие, шаг 3"));
});

it("keeps Enter for newlines and inserts on Ctrl or Command+Enter in either column", async () => {
  await open();
  const action = field("Действие, шаг 1");
  expect(await key(action, "Enter")).toBe(false);
  expect(await key(action, "Enter", { ctrlKey: true, isComposing: true })).toBe(false);
  expect(await key(action, "Enter", { ctrlKey: true })).toBe(true);
  expect(document.activeElement).toBe(field("Действие, шаг 2"));
  expect(await key(field("Ожидаемый результат, шаг 3"), "Enter", { metaKey: true })).toBe(true);
  expect(document.activeElement).toBe(field("Действие, шаг 4"));
  expect(values()).toEqual([original[0], blank, original[1], blank, original[2]]);
});

it("undoes repeated deletions in reverse order, including the last step and unsaved content", async () => {
  await open();
  field("Ожидаемый результат, шаг 1").value = "Новое ожидание";
  const before = values();
  await click("Удалить шаг 2");
  await click("Удалить шаг 1");
  await click("Удалить шаг 1");
  expect(values()).toEqual([]);
  expect(document.activeElement).toBe(button("Добавить шаг"));
  await click("Вернуть шаг 1");
  await click("Вернуть шаг 1");
  await click("Вернуть шаг 2");
  expect(values()).toEqual(before);
  expect(document.activeElement).toBe(field("Действие, шаг 2"));
  expect(form.querySelector(".case-steps__undo")).toBeNull();
});

it("moves a focused grip by arrow keys and stops at both ends", async () => {
  await open();
  const grip = button("Перетащить шаг 1");
  await key(grip, "ArrowUp");
  await key(grip, "ArrowDown");
  expect(document.activeElement).toBe(grip);
  expect(grip).toBe(button("Перетащить шаг 2"));
  await key(grip, "ArrowDown");
  await key(grip, "ArrowDown");
  expect(values()).toEqual([original[1], original[2], original[0]]);
  await key(grip, "ArrowUp");
  expect(values()).toEqual([original[1], original[0], original[2]]);
});

function setupPointer(pointerType: string) {
  form.querySelectorAll(".case-editor__step").forEach((row, i) => {
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(new DOMRect(0, i * 100, 300, 90));
  });
  return async (type: string, clientY: number, step: number | Element = 1) => {
    const target =
      type === "pointerdown"
        ? typeof step === "number"
          ? button(`Перетащить шаг ${step}`)
          : step
        : window;
    const event = new PointerEvent(type, {
      pointerId: 7,
      pointerType,
      isPrimary: true,
      button: 0,
      clientY,
      bubbles: true,
      cancelable: true
    });
    await act(async () => {
      target.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
}

it.each([
  ["mouse", ".case-editor__step"],
  ["mouse", "label > span"],
  ["touch", "label > span"]
] as const)("drags from %s on %s only after vertical movement", async (pointerType, selector) => {
  await open();
  const pointer = setupPointer(pointerType);
  const target = form.querySelector(selector)!;
  expect(await pointer("pointerdown", 10, target)).toBe(false);
  await pointer("pointermove", 13);
  expect(form.querySelector("[data-dragging]")).toBeNull();
  await pointer("pointermove", 110);
  expect(form.querySelector("[data-drop]")?.getAttribute("aria-label")).toBe("Шаг 2");
  await pointer("pointerup", 110);
  expect(values()).toEqual([original[1], original[0], original[2]]);
});

it("keeps text selection, buttons and native touch scrolling independent of drag", async () => {
  await open();
  const cases = [
    ["mouse", field("Действие, шаг 1")],
    ["mouse", button("Удалить шаг 1").querySelector("svg")!],
    ["touch", field("Ожидаемый результат, шаг 1")],
    ["touch", form.querySelector(".case-editor__step")!]
  ] as const;
  for (const [pointerType, target] of cases) {
    const pointer = setupPointer(pointerType);
    expect(await pointer("pointerdown", 10, target)).toBe(false);
    await pointer("pointermove", 165);
    expect(form.querySelector("[data-dragging]")).toBeNull();
    await pointer("pointerup", 165);
    expect(values()).toEqual(original);
  }
});

it("labels checklist actions as checks while retaining the same step values and controls", async () => {
  await open(original, "checklist");
  expect(form.querySelector("h3")?.textContent).toBe("Чек-лист");
  expect(field("Проверка, шаг 1").value).toBe(original[0]?.action);
  await click("Переместить шаг 1 вниз");
  expect(values()).toEqual([original[1], original[0], original[2]]);
});

it.each(["touch", "mouse"])(
  "moves a whole pair on %s release and clears the drop marker",
  async (pointerType) => {
    await open();
    const pointer = setupPointer(pointerType);
    field("Действие, шаг 1").value = "Несохранённое действие";
    const before = values();
    await pointer("pointerdown", 10);
    await pointer("pointermove", 270);
    expect(form.querySelector("[data-drop=after]")?.getAttribute("aria-label")).toBe("Шаг 3");
    expect(values()).toEqual(before);
    await pointer("pointerup", 270);
    expect(values()).toEqual([before[1], before[2], before[0]]);
    expect(form.querySelector("[data-drop]")).toBeNull();
    expect(document.activeElement).toBe(button("Перетащить шаг 3"));
  }
);

it("accepts a drop on the next handle even when it is high in a tall row", async () => {
  await open();
  const pointer = setupPointer("mouse");
  await pointer("pointerdown", 10);
  await pointer("pointermove", 110);
  await pointer("pointerup", 110);
  expect(values()).toEqual([original[1], original[0], original[2]]);
});

it("cancels the drag on Escape or pointer cancellation without dismissing the dialog", async () => {
  await open();
  const pointer = setupPointer("touch");
  const dismiss = vi.fn();
  document.addEventListener("keydown", dismiss);
  await pointer("pointerdown", 210, 3);
  await pointer("pointermove", 10);
  expect(form.querySelector("[data-drop=before]")?.getAttribute("aria-label")).toBe("Шаг 1");
  expect(await key(form, "Escape")).toBe(true);
  document.removeEventListener("keydown", dismiss);
  expect(dismiss).not.toHaveBeenCalled();
  await pointer("pointerup", 10);
  await pointer("pointerdown", 10);
  await pointer("pointermove", 270);
  await pointer("pointercancel", 270);
  expect(values()).toEqual(original);
  expect(form.querySelector("[data-drop], [data-dragging]")).toBeNull();
});

it("inserts clipboard rows into a blank tail, preserving a partially completed tail", async () => {
  await open([...original, blank]);
  const paste = form.querySelector<HTMLDialogElement>(".case-paste")!;
  paste.showModal = () => {
    paste.open = true;
  };
  paste.close = () => {
    paste.open = false;
  };
  const insert = async (text: string) => {
    await click("Вставить список шагов");
    const input = paste.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        input,
        text
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => paste.querySelector<HTMLButtonElement>("button:last-child")!.click());
  };
  await insert("Проверить чек\tОплачено\nЗавершить");
  expect(values()).toEqual([
    ...original,
    { action: "Проверить чек", expected: "Оплачено" },
    { action: "Завершить", expected: "" }
  ]);
  expect(document.activeElement).toBe(field("Действие, шаг 4"));
  field("Действие, шаг 5").value = "";
  field("Ожидаемый результат, шаг 5").value = "Ожидание без действия";
  await insert("Закрыть");
  expect(values().slice(-2)).toEqual([
    { action: "", expected: "Ожидание без действия" },
    { action: "Закрыть", expected: "" }
  ]);
  expect(document.activeElement).toBe(field("Действие, шаг 6"));
});
