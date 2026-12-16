// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CaseEditor, type CaseFormData } from "./CaseEditor.js";
import type { CaseFileInput } from "./CaseFiles.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const source: CaseFormData = {
  name: "Покупка",
  workflowStatus: "active",
  description: "",
  scenario: "Первый\nВторой",
  manualSteps: [
    { action: "Первый", expected: "" },
    { action: "Второй", expected: "" }
  ],
  expectedResult: "",
  members: [],
  tags: []
};
const saved = {
  id: "stored",
  name: "Вложение.txt",
  mediaType: "text/plain",
  size: 3,
  stepIndex: 1
};
const save = vi.fn<(data: CaseFormData) => Promise<void>>();
let root: ReturnType<typeof createRoot>;
let dialog: HTMLFormElement;

beforeEach(() => {
  save.mockResolvedValue(undefined);
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.resetAllMocks();
});

async function open(draftFiles?: CaseFileInput[]) {
  await act(async () =>
    root.render(
      <CaseEditor
        mode="edit"
        projectId="p"
        testCaseId="c"
        initial={source}
        initialFiles={[saved]}
        draftFiles={draftFiles}
        onSave={save}
        onClose={() => {}}
      />
    )
  );
  dialog = document.querySelector<HTMLFormElement>("form[role=dialog]")!;
}

async function click(label: string) {
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!.click()
  );
}
function step(n: number) {
  return dialog.querySelectorAll<HTMLElement>(".case-editor__step")[n - 1]!;
}

async function submit() {
  for (let i = 0; i < 50 && dialog.getAttribute("aria-busy") === "true"; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  await act(async () => dialog.requestSubmit());
}

async function chooseTemplate(value: string) {
  const field = dialog.querySelector<HTMLSelectElement>("[name=template]")!;
  await act(async () => {
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function mergeAsText() {
  const prompt = dialog.querySelector<HTMLDialogElement>(".case-template-dialog")!;
  prompt.showModal = () => {
    prompt.open = true;
  };
  prompt.close = () => {
    prompt.open = false;
  };
  await chooseTemplate("text");
  expect(prompt.open).toBe(true);
  await act(async () => prompt.querySelector<HTMLButtonElement>("button:last-child")!.click());
}

it("keeps attached rows through a reversible text preview, including moves and blank rows", async () => {
  await open();
  await click("Переместить шаг 2 вверх");
  await click("Вставить шаг после шага 1");
  await mergeAsText();
  expect(dialog.textContent).toContain(saved.name);
  await chooseTemplate("steps");
  expect(step(1).textContent).toContain(saved.name);
  expect(step(2).querySelector("textarea")!.value).toBe("");
  expect(step(3).querySelector("textarea")!.value).toBe("Первый");
  await submit();
  expect(save.mock.calls[0]?.[0].caseFiles).toEqual([{ id: saved.id, stepIndex: 0 }]);
});

it("keeps the file at case level after rewriting the combined text", async () => {
  await open();
  await mergeAsText();
  dialog.querySelector<HTMLTextAreaElement>("[name=stepAction]")!.value = "Другой сценарий";
  await chooseTemplate("checklist");
  expect(step(1).textContent).not.toContain(saved.name);
  await submit();
  expect(save.mock.calls[0]?.[0].caseFiles).toEqual([{ id: saved.id }]);
});

it("does not rewrite retained step files on unchanged steps", async () => {
  await open();
  await mergeAsText();
  await chooseTemplate("steps");
  await submit();
  expect(save.mock.calls[0]?.[0]).toMatchObject({ manualSteps: source.manualSteps });
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty("caseFiles");
});

it("supplies the file position when just the attached action changes", async () => {
  await open();
  step(2).querySelector("textarea")!.value = "Изменённый шаг";
  await submit();
  expect(save.mock.calls[0]?.[0].caseFiles).toEqual([{ id: saved.id, stepIndex: 1 }]);
});

it("keeps retained files with the row through insert, move, duplicate, delete and undo", async () => {
  await open();
  expect(step(2).textContent).toContain(saved.name);
  await click("Переместить шаг 2 вверх");
  await click("Дублировать шаг 1");
  expect(step(1).textContent).toContain(saved.name);
  expect(step(2).textContent).not.toContain(saved.name);
  await click("Удалить шаг 1");
  expect(dialog.textContent).not.toContain(saved.name);
  await click("Вернуть шаг 1");
  expect(step(1).textContent).toContain(saved.name);
  await click("Переместить шаг 1 вниз");
  await click("Переместить шаг 2 вниз");
  await click("Вставить шаг после шага 1");
  expect(step(4).textContent).toContain(saved.name);
  await submit();
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ caseFiles: [{ id: saved.id, stepIndex: 2 }] })
  );
});

it("removes all files of a deleted step without reassigning them", async () => {
  await open();
  await click("Удалить шаг 2");
  await submit();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ caseFiles: [] }));
});

it("associates picker, drop and paste files with the exact row even while FileReader is busy", async () => {
  await open();
  await click("Прикрепить файлы к шагу 1");
  const input = dialog.querySelector<HTMLInputElement>("input[type=file]")!;
  const file = (name: string) => new File(["T"], name, { type: "text/plain" });
  Object.defineProperty(input, "files", { value: [file("one.txt")] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  for (const [type, index] of [
    ["paste", 2],
    ["drop", 1]
  ] as const) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, type === "paste" ? "clipboardData" : "dataTransfer", {
      value: { files: [file(type + ".txt")], types: ["Files"] }
    });
    await act(async () => {
      step(index).querySelector("textarea")!.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  }
  await click("Переместить шаг 2 вверх");
  await submit();
  expect(save.mock.calls[0]?.[0].caseFiles).toEqual([
    { id: saved.id, stepIndex: 0 },
    { name: "one.txt", mediaType: "text/plain", base64: "VA==", stepIndex: 1 },
    { name: "paste.txt", mediaType: "text/plain", base64: "VA==", stepIndex: 0 },
    { name: "drop.txt", mediaType: "text/plain", base64: "VA==", stepIndex: 1 }
  ]);
});

it("restores local bytes from the draft and prevents an empty action from stealing the next attachment", async () => {
  const local = { name: "local.txt", mediaType: "text/plain", base64: "VA==", stepIndex: 0 };
  await open([local, { id: saved.id, stepIndex: 1 }]);
  expect(step(1).textContent).toContain(local.name);
  step(1).querySelector("textarea")!.value = "   ";
  await submit();
  expect(save).not.toHaveBeenCalled();
  expect(step(1).textContent).toContain("Добавьте действие для этого вложения.");
  await click("Убрать файл local.txt");
  await submit();
  expect(save.mock.calls[0]?.[0].caseFiles).toEqual([{ id: saved.id, stepIndex: 0 }]);
});
