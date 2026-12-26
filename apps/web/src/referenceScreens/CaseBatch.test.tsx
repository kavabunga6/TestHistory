// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { getJson } from "../apiHttp.js";
import { writeCase } from "../workspaceMutations.js";
import { UserFacingRequestError } from "../userFacingErrors.js";
import { CaseFolders } from "./CaseFolders.js";
import { useCaseSelection } from "./CaseBatch.js";
import { applyCaseBatch, collectCases, makeCasePatch, type CaseRef } from "./caseBatchApi.js";
import { asThql } from "./runs/runFilters.js";

vi.mock("../apiHttp.js", () => ({ getJson: vi.fn() }));
vi.mock("../workspaceMutations.js", () => ({ writeCase: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const projectId = "p1";
const items = [
  { path: "", count: 2 },
  { path: "Оплата", count: 4 },
  { path: "Оплата/Карты", count: 3 }
];
const cases = Array.from({ length: 6 }, (_, i) => ({
  ...demoM1Workspace.results[0]!,
  name: "Кейс " + i,
  id: "case/" + i,
  canEdit: i !== 4
}));
const select = vi.fn();
const refresh = vi.fn();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.resetAllMocks();
});

function Catalog({ offset, path }: { offset: number; path?: string | undefined }) {
  const visible = cases.slice(offset, offset + 3);
  const batch = useCaseSelection({
    projectId,
    query: "",
    folder: path,
    caseView: "current",
    visible,
    total: 6,
    folders: items,
    writable: true,
    loading: false,
    onRefresh: refresh
  });
  return (
    <>
      <CaseFolders
        control={{ path, items, pending: false, select }}
        writable
        onDropCase={batch.drop}
      />
      {batch.bar}
      {visible.map((item) => (
        <input
          key={item.id}
          className="row"
          type="checkbox"
          checked={batch.selected.has(item.id)}
          disabled={!item.canEdit}
          onChange={(event) => batch.toggle(item, event)}
        />
      ))}
    </>
  );
}

async function render(offset = 0, path?: string) {
  await act(async () => root.render(<Catalog offset={offset} path={path} />));
}
function button(text: string) {
  return Array.from(host.querySelectorAll("button")).find((el) =>
    el.textContent?.startsWith(text)
  )!;
}
async function click(el: HTMLElement, shiftKey = false) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey }));
  });
}
const rows = () => Array.from(host.querySelectorAll<HTMLInputElement>(".row"));
const checkPage = () => host.querySelector<HTMLInputElement>(".case-batch input")!;
const summary = (item: CaseRef) => ({
  ...item,
  testCase: {
    id: item.id,
    projectId,
    tags: ["ios"],
    caseProperties: { section: "Оплата", priority: "high" },
    updatedAt: "2026-10-04T20:01:00Z"
  }
});

it("navigates the tree, keeps empty paths visible, and combines folder, view and query in previews", async () => {
  await render(0, "Пустая/Папка");
  expect(host.querySelector('[aria-label="Пустая/Папка"]')?.getAttribute("aria-pressed")).toBe(
    "true"
  );
  await click(button("Карты"));
  expect(select).toHaveBeenLastCalledWith("Оплата/Карты");
  await click(button("Без папки"));
  expect(select).toHaveBeenLastCalledWith("");
  await click(button("Все папки"));
  expect(select).toHaveBeenLastCalledWith(undefined);
  expect(asThql("вход", "manual", "Оплата/Карты")).toBe(
    'view = "manual" and folder = "Оплата/Карты" and (search ~= "вход")'
  );
  expect(asThql('tag = "smoke" or priority = "low"', "current", "")).toBe(
    'folder = "" and (tag = "smoke" or priority = "low")'
  );
});

it("selects ranges, preserves across pages, skips read-only items and clears selection when the scope changes", async () => {
  await render();
  await click(rows()[0]!);
  expect(checkPage().indeterminate).toBe(true);
  await click(rows()[2]!, true);
  expect(checkPage().checked).toBe(true);
  await render(3);
  await click(checkPage());
  expect(host.textContent).toContain("Выбрано (5)");
  expect(rows()[1]!.checked).toBe(false);
  await click(checkPage());
  expect(host.textContent).toContain("Выбрано (3)");
  await render(0, "Оплата");
  expect(host.textContent).not.toContain("Выбрано (");
  await click(checkPage());
  await click(host.querySelector(".case-batch__clear")!);
  expect(checkPage().checked).toBe(false);
});

it("confirms a move, reads current metadata, retains failed selection and refreshes once", async () => {
  vi.mocked(getJson)
    .mockResolvedValueOnce(summary(cases[0]!))
    .mockResolvedValueOnce(summary(cases[1]!));
  vi.mocked(writeCase)
    .mockResolvedValueOnce({ id: cases[0]!.id })
    .mockRejectedValueOnce(new UserFacingRequestError("http", 409));
  await render();
  await click(rows()[0]!);
  await click(rows()[1]!);
  await click(button("Перенести"));
  expect(writeCase).not.toHaveBeenCalled();
  await click(host.querySelector("dialog input[type=checkbox]")!);
  await click(host.querySelector("dialog button[type=submit]")!);
  expect(getJson).toHaveBeenCalledWith(
    "/api/v1/test-cases/case%2F0?projectId=p1",
    expect.anything()
  );
  expect(writeCase).toHaveBeenCalledWith(
    projectId,
    { caseProperties: { priority: "high" }, expectedUpdatedAt: "2026-10-04T20:01:00Z" },
    "case/0"
  );
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(rows().map((item) => item.checked)).toEqual([false, true, false]);
  expect(host.textContent).toContain("Изменено (1)");
  expect(host.textContent).toContain("Ошибки (1)");
  expect(host.textContent).toContain("Кейс 1");
  expect(host.textContent).toContain("Данные изменились");
});

it("reads all matching pages with the original scope and excludes read-only cases", async () => {
  vi.mocked(getJson)
    .mockResolvedValueOnce({ page: { total: 6 }, items: cases.slice(0, 3) })
    .mockResolvedValueOnce({ page: { total: 6 }, items: cases.slice(3) });
  const selected = await collectCases(
    { projectId, folder: "Оплата", caseView: "manual", query: 'tag = "ios"' },
    6,
    new AbortController().signal
  );
  expect(selected.size).toBe(5);
  const params = new URL(vi.mocked(getJson).mock.calls[1]![0], "http://localhost").searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    projectId,
    view: "manual",
    folder: "Оплата",
    thql: 'tag = "ios"',
    cursor: "3"
  });
});

it("stops a batch between writes and reports untouched cases separately", async () => {
  const controller = new AbortController();
  vi.mocked(getJson).mockResolvedValue(summary(cases[0]!));
  const result = await applyCaseBatch(
    projectId,
    cases,
    { workflow: "archive" },
    () => controller.abort(),
    controller.signal
  );
  expect(result).toMatchObject({ changed: 1, skipped: 0, failures: [], remaining: cases.slice(1) });
  expect(writeCase).toHaveBeenCalledExactlyOnceWith(
    projectId,
    { workflowStatus: "archived", expectedUpdatedAt: "2026-10-04T20:01:00Z" },
    cases[0]!.id
  );
});

it("merges tags and properties, avoids empty writes and restores each earlier workflow", () => {
  const record = {
    id: "c",
    projectId,
    name: "Example",
    workflowStatus: "draft",
    tags: ["a", "b"],
    caseProperties: { assignee: "Eva", section: "Keep", type: "Test" }
  };
  expect(makeCasePatch(record, { folder: "Keep", addTags: ["a"] })).toBeUndefined();
  expect(
    makeCasePatch(record, {
      assignee: "",
      priority: "critical",
      addTags: ["b", "c"],
      removeTags: ["a"]
    })
  ).toEqual({
    tags: ["b", "c"],
    caseProperties: { section: "Keep", type: "Test", priority: "critical" }
  });
  expect(
    makeCasePatch(
      { ...record, workflowStatus: "archived", previousWorkflowStatus: "draft" },
      { workflow: "restore" }
    )
  ).toEqual({ workflowStatus: "draft" });
});
