// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { CaseEditor, type CaseEditorProps } from "./CaseEditor.js";
import {
  applyLibraryTemplate,
  asLibraryTemplate,
  captureDraft,
  draftKey,
  storedDraft
} from "./caseDraft.js";
import { compareRevisions } from "./CaseRevisions.js";
import { getJson, requestJson } from "../apiHttp.js";

vi.mock("../apiHttp.js", () => ({ getJson: vi.fn(), requestJson: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const props: CaseEditorProps = {
  mode: "create",
  projectId: "one",
  onClose: vi.fn(),
  onSave: vi.fn(async () => {})
};
const field = (name: string) => document.querySelector<HTMLInputElement>('[name="' + name + '"]')!;
const form = () => document.querySelector<HTMLFormElement>("form.case-editor")!;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem("testhistory.actorId", "author");
  root = createRoot(document.createElement("div"));
  // jsdom does not implement native modal methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
});
async function open(key = 0, overrides: Partial<CaseEditorProps> = {}) {
  await act(async () => root.render(<CaseEditor key={key} {...props} {...overrides} />));
}
async function click(selector: string) {
  await act(async () => document.querySelector<HTMLButtonElement>(selector)!.click());
}
async function byText(text: string) {
  const btn = Array.from(document.querySelectorAll("button")).find(
    (el) => el.textContent?.trim() === text
  );
  expect(btn, text).toBeDefined();
  await act(async () => btn?.click());
}
async function input(name: string, value: string) {
  await act(async () => {
    field(name).value = value;
    field(name).dispatchEvent(new Event("input", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);
  });
}

it("retains partial rows, raw references and step files, isolates users, and drops the draft after success", async () => {
  const file = { name: "sample.txt", mediaType: "text/plain", base64: "YWJj", stepIndex: 0 };
  await open(0, { draftFiles: [file] });
  await click(".case-fields__add");
  await input("customValue", "ещё без ключа");
  await input("reference", "ABC-42");
  await input("stepExpected", "Пока нет действия");
  const key = draftKey(props)!;
  expect(await storedDraft(key)).toMatchObject({
    files: [file],
    reference: "ABC-42",
    rows: [["", "ещё без ключа"]]
  });
  expect(draftKey({ ...props, projectId: "two" })).not.toBe(key);
  localStorage.setItem("testhistory.actorId", "viewer");
  await open(1);
  expect(document.querySelector(".case-draft-prompt[open]")).toBeNull();
  localStorage.setItem("testhistory.actorId", "author");
  await open(2);
  await byText("Восстановить");
  expect(field("customValue").value).toBe("ещё без ключа");
  expect(field("reference").value).toBe("ABC-42");
  expect(field("stepExpected").value).toBe("Пока нет действия");
  await input("name", "Login");
  await input("stepAction", "Open");
  await input("customKey", "env");
  await click("footer button[type=submit]");
  expect(props.onSave).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Login", caseFiles: [file] })
  );
  expect(await storedDraft(key)).toBeUndefined();
});

it("warns about a newer server version and keeps the local copy until explicit discard", async () => {
  const initial = {
    name: "Login",
    workflowStatus: "draft" as const,
    description: "",
    scenario: "",
    expectedResult: "",
    members: [],
    tags: []
  };
  const edit = { initial, testCaseId: "abc", mode: "edit" as const };
  await open(0, { ...edit, baseUpdatedAt: "old" });
  await input("name", "Draft");
  await click("header button[aria-label=Закрыть]");
  await byText("Оставить черновик");
  await open(1, { ...edit, baseUpdatedAt: "new" });
  expect(document.querySelector(".case-draft-prompt [role=alert]")?.textContent).toContain(
    "кейс изменился"
  );
  await byText("Удалить черновик");
  expect(field("name").value).toBe("Login");
  expect(await storedDraft(draftKey({ ...props, ...edit })!)).toBeUndefined();
});

it("switches library sections without offering write actions to a reader", async () => {
  await open();
  vi.mocked(getJson).mockResolvedValue({ items: [], canWrite: false });
  await click(".case-library-open");
  const tabs = ".case-library .screen-tabs";
  expect(document.querySelectorAll(tabs + " > button")).toHaveLength(3);
  for (const id of ["step", "archive", "template"]) {
    await click(`${tabs} [data-tab-id="${id}"]`);
    const active = document.querySelectorAll(tabs + ' [aria-pressed="true"]');
    expect(active).toHaveLength(1);
    expect(active[0]?.getAttribute("data-tab-id")).toBe(id);
    expect(document.querySelector(".case-library__primary")).toBeNull();
  }
  expect(requestJson).not.toHaveBeenCalled();
});

it("creates and inserts copies from the project library, keeping the open case private", async () => {
  await open();
  await input("name", "Shared");
  await input("stepAction", "Login");
  vi.mocked(getJson).mockResolvedValue({ items: [], canWrite: true });
  vi.mocked(requestJson).mockImplementation(async (_url, init) => ({
    ...JSON.parse(String(init?.body)),
    id: "item"
  }));
  await click(".case-library-open");
  await byText("Сохранить как шаблон");
  await byText("Сохранить в библиотеке");
  const [url, init] = vi.mocked(requestJson).mock.calls[0]!;
  expect(url).toBe("/api/v1/projects/one/case-library");
  expect(JSON.parse(String(init?.body))).toMatchObject({
    kind: "template",
    name: "Shared",
    content: { manualSteps: [{ action: "Login" }] }
  });
  await byText("Применить");
  expect(form().querySelectorAll('[name="stepAction"]')).toHaveLength(2);
  expect(props.onSave).not.toHaveBeenCalled();
});

it("respects the selected folder, strips links and fills empty text without moving attachments", async () => {
  await open();
  field("name").value = "A";
  field("description").value = "Original";
  field("stepAction").value = "Pay";
  const draft = captureDraft(form(), [{ id: "image", stepIndex: 0 }]);
  const template = asLibraryTemplate({
    ...draft.data,
    automationIds: ["id"],
    members: ["owner"],
    caseProperties: { section: "Other", references: ["x"], assignee: "User", priority: "high" }
  });
  expect(template).not.toHaveProperty("automationIds");
  expect(template.caseProperties).toEqual({ priority: "high" });
  expect(
    applyLibraryTemplate(draft, { ...template, description: "Replace", precondition: "Ready" })
  ).toMatchObject({
    files: draft.files,
    data: {
      name: "A",
      description: "Original",
      precondition: "Ready",
      caseProperties: { section: "Общее", priority: "high" },
      manualSteps: [{ action: "Pay" }, { action: "Pay" }]
    }
  });
});
it("compares changed expectations and properties separately from steps and log text", () => {
  const before = {
    manualSteps: [{ action: "Click", expected: "Old" }],
    scenario: "Click",
    customFields: { Server: "West" },
    caseProperties: { priority: "high" }
  };
  const after = {
    ...before,
    manualSteps: [{ action: "Click", expected: "New" }],
    customFields: {},
    caseProperties: { priority: "low" }
  };
  expect(compareRevisions(before, after).filter((row) => row.changed)).toMatchObject([
    { name: "Шаг 1 · Ожидание", from: "Old", to: "New" },
    { name: "Поле · Server", from: "West", to: "" },
    { name: "Приоритет", from: "Высокий", to: "Низкий" }
  ]);
});
