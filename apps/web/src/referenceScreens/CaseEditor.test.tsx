// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getJson } from "../apiHttp.js";
import { defaultCaseProperties } from "./CaseProperties.js";
import { CaseEditor, type CaseFormData } from "./CaseEditor.js";

vi.mock("../apiHttp.js", () => ({ getJson: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const source: CaseFormData = {
  name: "Покупка",
  workflowStatus: "active",
  description: "Клиент авторизован",
  precondition: "Открыта витрина",
  manualSteps: [
    { action: "Выбрать товар", expected: "Открыта карточка" },
    { action: "Оплатить", expected: "Оплата принята" }
  ],
  scenario: "Выбрать товар\nОплатить",
  expectedResult: "Заказ оформлен",
  members: ["Игорь", "Юлия"],
  tags: ["shop", "card"],
  automationId: "shop/checkout"
};
const targets = {
  items: [
    { id: "shop/login", name: "Вход" },
    { id: "shop/checkout", name: "Оплата заказа" }
  ]
};
const save = vi.fn<(data: CaseFormData) => Promise<void>>();
const close = vi.fn();
let root: ReturnType<typeof createRoot>;
let dialog: HTMLFormElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(getJson).mockResolvedValue(targets);
  save.mockResolvedValue(undefined);
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.resetAllMocks();
});

async function open(mode: "create" | "edit" | "copy", initial?: CaseFormData) {
  await act(async () =>
    root.render(
      <CaseEditor mode={mode} initial={initial} projectId="p&1" onSave={save} onClose={close} />
    )
  );
  dialog = document.querySelector<HTMLFormElement>("form[role=dialog]")!;
}

function field(name: string) {
  return dialog.elements.namedItem(name) as HTMLInputElement;
}

function press(element: HTMLElement, key: string) {
  element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
}

async function search(query: string) {
  await act(async () => {
    const input = field("automationQuery");
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
  });
}

async function submit() {
  await act(async () => dialog.requestSubmit());
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((success, failure) => {
    resolve = success;
    reject = failure;
  });
  return { promise, resolve, reject };
}

it("keeps the form open for an empty name and submits a trimmed draft with ordered steps", async () => {
  await open("create");
  expect(document.activeElement).toBe(field("name"));
  field("name").value = "   ";
  await submit();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Укажите название");
  expect(save).not.toHaveBeenCalled();
  field("name").value = "  Покупка ";
  field("stepAction").value = source.scenario;
  field("tags").value = " shop, card, , shop ";
  field("members").value = "Игорь, Юлия, Юлия";
  await submit();
  expect(save).toHaveBeenCalledWith({
    ...source,
    caseProperties: defaultCaseProperties,
    workflowStatus: "draft",
    precondition: "",
    manualSteps: [{ action: source.scenario, expected: "" }],
    automationId: "",
    expectedResult: "",
    description: ""
  });
  expect(close).toHaveBeenCalledOnce();
});

it("rejects a value without a name and a duplicate before saving with Ctrl+S", async () => {
  await open("create");
  field("name").value = "Оплата";
  const add = async () =>
    act(async () => dialog.querySelector<HTMLButtonElement>(".case-fields__add")!.click());
  await add();
  expect(document.activeElement).toBe(field("customKey"));
  field("customValue").value = "Тестовый стенд\nAndroid";
  await submit();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Укажите название поля");
  field("customKey").value = "Окружение";
  await add();
  const second = dialog.querySelectorAll<HTMLInputElement>('[name="customKey"]')[1]!;
  second.value = " окружение ";
  await submit();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("уже есть");
  expect(document.activeElement).toBe(second);
  expect(save).not.toHaveBeenCalled();
  second.value = " Версия ";
  dialog.querySelectorAll<HTMLTextAreaElement>('[name="customValue"]')[1]!.value = "15";
  await act(async () => {
    second.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ы",
        code: "KeyS",
        ctrlKey: true
      })
    );
  });
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      customFields: { Окружение: "Тестовый стенд\nAndroid", Версия: "15" }
    })
  );
});

it("restores unsaved field contents and sends an empty map when the last field is removed", async () => {
  await open("edit", { ...source, customFields: { Приоритет: "P0" } });
  const remove = async () =>
    act(async () =>
      dialog.querySelector<HTMLButtonElement>('[aria-label="Удалить поле 1"]')!.click()
    );
  field("customValue").value = "P1";
  await remove();
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>(".case-fields__tools button")!.click()
  );
  expect(field("customValue").value).toBe("P1");
  await remove();
  await submit();
  expect(save).toHaveBeenCalledWith({ ...source, customFields: {} });
});

it("leaves unchanged imported labels intact when editing an unrelated field", async () => {
  const customFields = { " OS ": "A\r\nB", os: "legacy" };
  await open("edit", { ...source, customFields });
  field("name").value = "Новый заголовок";
  await submit();
  expect(save).toHaveBeenCalledWith({ ...source, customFields, name: "Новый заголовок" });
});

it("warns before reloading only while the editor has changes", async () => {
  await open("create");
  const canLeave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(canLeave()).toBe(true);
  field("description").value = "Черновик";
  expect(canLeave()).toBe(false);
  field("description").value = "";
  expect(canLeave()).toBe(true);
});

it("saves all nine case properties separately from ownership and the actual automation link", async () => {
  await open("create");
  field("name").value = "Авторизация";
  field("section").value = "";
  await submit();
  expect(save).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field("section"));
  field("section").value = "Login";
  field("type").value = "Smoke";
  field("priority").value = "high";
  field("estimate").value = "30s";
  field("assignee").value = "Анна";
  field("members").value = "Алексей";
  field("automationType").value = "UI";
  field("automationStatus").value = "planned";
  field("reference").value = "QA-10";
  await act(async () => press(field("reference"), "Enter"));
  field("reference").value = "QA-10, https://example.com/req/5";
  await submit();
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      members: ["Алексей"],
      automationId: "",
      caseProperties: {
        section: "Login",
        template: "steps",
        type: "Smoke",
        priority: "high",
        estimate: "30s",
        assignee: "Анна",
        references: ["QA-10", "https://example.com/req/5"],
        automationType: "UI",
        automationStatus: "planned"
      }
    })
  );
});

it("preserves partial properties and removes a reference without changing other metadata", async () => {
  const caseProperties = {
    section: "Mobile",
    type: "Accessibility",
    references: ["ABC-12", "ABC-24"]
  };
  await open("edit", { ...source, caseProperties });
  await submit();
  expect(save).toHaveBeenCalledWith({ ...source, caseProperties });
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('[aria-label="Убрать ABC-12"]')!.click()
  );
  await submit();
  expect(save).toHaveBeenLastCalledWith({
    ...source,
    caseProperties: { ...defaultCaseProperties, ...caseProperties, references: ["ABC-24"] }
  });
});

it("asks before merging steps as text and restores their expectations when switching back", async () => {
  await open("edit", source);
  const prompt = dialog.querySelector<HTMLDialogElement>(".case-template-dialog")!;
  prompt.showModal = () => {
    prompt.open = true;
  };
  prompt.close = () => {
    prompt.open = false;
  };
  const choose = async (value: string) =>
    act(async () => {
      field("template").value = value;
      field("template").dispatchEvent(new Event("change", { bubbles: true }));
    });
  await choose("checklist");
  expect(dialog.querySelector("h3[aria-label='Чек-лист']")).not.toBeNull();
  await choose("text");
  expect(prompt.open).toBe(true);
  await act(async () => prompt.querySelector<HTMLButtonElement>("button:last-child")!.click());
  expect(field("stepAction").value).toContain("Оплата принята");
  await choose("steps");
  await submit();
  expect(save).toHaveBeenCalledWith(source);
});

it("preserves a legacy multiline scenario as a single action when editing", async () => {
  const { manualSteps, ...legacy } = source;
  const scenario = "Подготовить стенд\n  Проверить соединение\n\nВыполнить тест\n";
  await open("edit", { ...legacy, scenario });
  expect(field("stepAction").value).toBe(scenario);
  await submit();
  expect(save).toHaveBeenCalledWith({
    ...legacy,
    scenario,
    manualSteps: [{ action: scenario, expected: "" }]
  });
});

it("adds and reorders step pairs together, removes one and skips empty rows", async () => {
  await open("edit", source);
  const click = async (label: string) =>
    act(async () => dialog.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
  const add = async () =>
    act(async () => dialog.querySelector<HTMLButtonElement>(".case-editor__add")!.click());
  await add();
  const third = dialog.querySelector<HTMLTextAreaElement>('[aria-label="Действие, шаг 3"]')!;
  expect(document.activeElement).toBe(third);
  third.value = "Проверить чек\nСверить итог";
  dialog.querySelector<HTMLTextAreaElement>('[aria-label="Ожидаемый результат, шаг 3"]')!.value =
    "Суммы равны";
  await click("Переместить шаг 3 вверх");
  await click("Переместить шаг 1 вниз");
  await click("Удалить шаг 2");
  await add();
  await submit();
  expect(save).toHaveBeenCalledWith({
    ...source,
    scenario: "Проверить чек\nСверить итог\nОплатить",
    manualSteps: [
      { action: "Проверить чек\nСверить итог", expected: "Суммы равны" },
      { action: "Оплатить", expected: "Оплата принята" }
    ]
  });
});

it("focuses an incomplete step and allows clearing the entire scenario", async () => {
  await open("create");
  field("name").value = "Открыть товар";
  field("stepAction").value = "  ";
  field("stepExpected").value = "Товар открыт";
  await submit();
  expect(save).not.toHaveBeenCalled();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Добавьте действие");
  expect(document.activeElement).toBe(field("stepAction"));
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('[aria-label="Удалить шаг 1"]')!.click()
  );
  expect(dialog.querySelector('[role="alert"]')).toBeNull();
  await submit();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ manualSteps: [], scenario: "" }));
});

it("navigates long scenarios by the first line of the current ordered steps", async () => {
  const manualSteps = Array.from({ length: 12 }, (_, i) => ({
    action: `Проверка ${i + 1}\nПодробности`,
    expected: "Открыта карточка"
  }));
  await open("edit", { ...source, manualSteps });
  const jump = () => dialog.querySelector<HTMLButtonElement>('[aria-label^="Перейти к шагу 12 "]')!;
  expect(jump().getAttribute("aria-label")).toBe("Перейти к шагу 12 — Проверка 12");
  await act(async () => jump().click());
  const action = dialog.querySelector<HTMLTextAreaElement>('[aria-label="Действие, шаг 12"]')!;
  expect(document.activeElement).toBe(action);
  expect(jump().getAttribute("aria-current")).toBe("step");
  await act(async () => {
    dialog.querySelector<HTMLButtonElement>('[aria-label="Переместить шаг 12 вверх"]')!.click();
  });
  expect(jump().getAttribute("aria-label")).toBe("Перейти к шагу 12 — Проверка 11");
  expect(document.activeElement).toBe(action);
  expect(action.getAttribute("aria-label")).toBe("Действие, шаг 11");
});

it("links a project automation target by its id and prevents saving unselected search text", async () => {
  await open("create");
  field("name").value = "Покупка";
  await search("Оплата & карта");
  const [url] = vi.mocked(getJson).mock.calls.at(-1)!;
  const params = new URL(url, "http://localhost").searchParams;
  expect(params.get("projectId")).toBe("p&1");
  expect(params.get("q")).toBe("Оплата & карта");
  expect(params.get("view")).toBe("automation-targets");
  await submit();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Выберите автотест");
  expect(save).not.toHaveBeenCalled();
  const input = field("automationQuery");
  await act(async () => press(input, "ArrowUp"));
  expect(input.getAttribute("aria-activedescendant")).toBe("case-target-1");
  await act(async () => press(input, "Enter"));
  expect(save).not.toHaveBeenCalled();
  expect(dialog.querySelector('[role="alert"]')).toBeNull();
  await submit();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ automationId: "shop/checkout" }));
});

it("adds multiple unique targets and lets a secondary target become primary", async () => {
  await open("create");
  field("name").value = "Покупка";
  await search("Вход");
  await act(async () => press(field("automationQuery"), "Enter"));
  await search("Оплата");
  expect(dialog.querySelectorAll('[role="option"]')).toHaveLength(1);
  await act(async () => press(field("automationQuery"), "Enter"));
  const ids = () => new FormData(dialog).getAll("automationIds");
  expect(ids()).toEqual(["shop/login", "shop/checkout"]);
  await act(async () =>
    dialog
      .querySelector<HTMLButtonElement>('[aria-label="Сделать основным shop/checkout"]')!
      .click()
  );
  expect(ids()).toEqual(["shop/checkout", "shop/login"]);
  await submit();
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ automationIds: ids(), automationId: "shop/checkout" })
  );
});

it("explicitly clears the automation list when the final link is removed", async () => {
  await open("edit", { ...source, automationIds: ["shop/checkout", "shop/login"] });
  for (const id of ["shop/checkout", "shop/login"]) {
    await act(async () =>
      dialog.querySelector<HTMLButtonElement>(`[aria-label="Отвязать ${id}"]`)!.click()
    );
  }
  await submit();
  expect(save).toHaveBeenCalledWith({ ...source, automationId: "", automationIds: [] });
});

it("cancels stale searches and dismisses suggestions before closing the editor", async () => {
  await open("create");
  const older = deferred<typeof targets>();
  vi.mocked(getJson).mockReturnValueOnce(older.promise);
  await search("устаревший");
  const signal = vi.mocked(getJson).mock.calls[0]?.[1]?.signal;
  await search("актуальный");
  expect(signal?.aborted).toBe(true);
  await act(async () => older.resolve({ items: [] }));
  expect(dialog.querySelectorAll('[role="option"]')).toHaveLength(2);
  const input = field("automationQuery");
  await act(async () => press(input, "Escape"));
  expect(input.value).toBe("");
  expect(input.getAttribute("aria-expanded")).toBe("false");
  expect(close).not.toHaveBeenCalled();
  await act(async () => press(input, "Escape"));
  expect(close).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});

it("does not warn for an unselected search, a blank step or reverted fields in a copy", async () => {
  await open("copy", source);
  await search("Оплата");
  await act(async () => dialog.querySelector<HTMLButtonElement>(".case-editor__add")!.click());
  field("name").value = "Новое название";
  field("name").value = "Покупка (копия)";
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('footer > button[type="button"]')!.click()
  );
  expect(close).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});

it("protects incomplete edits on Escape, cancel and close, and lets the user keep or discard them", async () => {
  await open("create");
  const prompt = dialog.querySelector<HTMLDialogElement>('[role="alertdialog"]')!;
  // jsdom does not implement native modal dialogs.
  prompt.showModal = () => {
    prompt.open = true;
  };
  prompt.close = () => {
    prompt.open = false;
  };
  field("stepExpected").value = "Незавершённый шаг";
  await act(async () => press(dialog, "Escape"));
  expect(prompt.open).toBe(true);
  await act(async () => press(prompt, "Escape"));
  expect(prompt.open).toBe(false);
  expect(field("stepExpected").value).toBe("Незавершённый шаг");
  field("stepAction").value = "Открыть товар";
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('footer > button[type="button"]')!.click()
  );
  expect(prompt.open).toBe(true);
  await act(async () => prompt.querySelector("button")!.click());
  expect(prompt.open).toBe(false);
  expect(close).not.toHaveBeenCalled();
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('header button[aria-label="Закрыть"]')!.click()
  );
  expect(prompt.open).toBe(true);
  await act(async () => prompt.querySelector<HTMLButtonElement>("button:last-child")!.click());
  expect(close).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});

it("looks up the exact linked target and lets the user remove the link", async () => {
  await open("edit", source);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(dialog.textContent).toContain("Оплата заказа");
  expect(dialog.textContent).not.toContain("Вход");
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>(".case-editor__linked button")!.click()
  );
  expect(document.activeElement).toBe(field("automationQuery"));
  await submit();
  expect(save).toHaveBeenCalledWith({ ...source, automationId: "" });
});

it("edits automated case fields without letting an automation point to another automation", async () => {
  const { automationId, ...automated } = source;
  await open("edit", automated);
  expect(field("automationQuery")).toBeNull();
  expect(field("automationId")).toBeNull();
  await submit();
  expect(save).toHaveBeenCalledWith(automated);
  expect(getJson).not.toHaveBeenCalled();
});

it("copies case content into a new draft without the source link", async () => {
  await open("copy", source);
  await submit();
  expect(save).toHaveBeenCalledWith({
    ...source,
    caseProperties: defaultCaseProperties,
    name: "Покупка (копия)",
    automationId: "",
    workflowStatus: "draft"
  });
});

it("keeps the draft on save failure and blocks duplicate submissions and closing while saving", async () => {
  const pending = deferred<void>();
  save.mockReturnValueOnce(pending.promise);
  await open("create");
  field("name").value = "Повтор";
  await submit();
  await submit();
  await act(async () => press(dialog, "Escape"));
  expect(close).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledOnce();
  await act(async () => pending.reject(new Error("internal details")));
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Не удалось сохранить");
  expect(field("name").value).toBe("Повтор");
  await submit();
  expect(save).toHaveBeenCalledTimes(2);
  expect(close).toHaveBeenCalledOnce();
});
