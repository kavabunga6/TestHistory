// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoM1Workspace } from "../testSupport/m1WorkspaceMock.js";
import { type TestResult } from "../m1Workspace.js";
import { CaseListPage } from "./CaseListPage.js";
import { useCaseManagement } from "./CaseManagement.js";

vi.mock("../thqlSavedFiltersApi.js", () => ({ loadThqlFiltersFromApi: async () => [] }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const result: TestResult = {
  ...demoM1Workspace.results[0]!,
  id: "case/1",
  name: "Вход",
  caseType: "manual",
  workflow: "Draft",
  owner: "",
  totalResults: 0,
  tags: [],
  caseProperties: { priority: "high", section: "Авторизация" }
};
const linked: TestResult = {
  ...result,
  id: "case/2",
  name: "Выход",
  automationId: "AT-22",
  owner: "Ирина",
  status: "passed",
  totalResults: 22,
  tags: ["ios", "ios", "smoke", "billing"]
};
const rows = [result, linked];
const select = vi.fn();
const onView = vi.fn();
const onPage = vi.fn();
const onSize = vi.fn();
const onFilter = vi.fn();
const onQuery = vi.fn();
const saved = vi.fn();

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
type Overrides = Partial<Omit<ComponentProps<typeof CaseListPage>, "management">>;
function Catalog(props: Overrides) {
  const management = useCaseManagement("p1", props.onCaseSaved);
  return (
    <CaseListPage
      management={management}
      projectId="p1"
      actorId="admin"
      caseView="current"
      onCaseViewChange={onView}
      query=""
      setQuery={onQuery}
      setActiveFilterId={onFilter}
      page={0}
      pageSize={25}
      total={2}
      filteredResults={rows}
      visibleResults={rows}
      searchOnCurrentPage={false}
      results={rows}
      loading={false}
      onSelect={select}
      onPageIndexChange={onPage}
      onPageSizeChange={onSize}
      {...props}
    />
  );
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});
async function render(props: Overrides = {}) {
  await act(async () => root.render(<Catalog {...props} />));
}
async function click(selector: string) {
  await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
}

it("leaves selection empty until click and highlights just the case the user returned from", async () => {
  await render();
  expect(select).not.toHaveBeenCalled();
  expect(host.querySelector("[aria-current]")).toBeNull();
  expect(host.querySelector(".tc-detail-reference-details")).toBeNull();
  expect(host.querySelector(".case-create")).toBeNull();
  await click('[data-case-id="case/2"]');
  expect(select).toHaveBeenCalledExactlyOnceWith("case/2");
  await render({ returnId: "case/2" });
  expect(host.querySelectorAll(".tc-detail-reference-row.selected")).toHaveLength(1);
  expect(host.querySelector('[aria-current="true"]')?.getAttribute("data-case-id")).toBe("case/2");
  await click('[data-case-id="case/2"]');
  expect(select).toHaveBeenCalledTimes(2);
  await render({ returnId: "elsewhere" });
  expect(host.querySelector("[aria-current]")).toBeNull();
});

it("distinguishes an unrun draft from a linked case with real result totals and properties", async () => {
  await render();
  const draft = host.querySelector('[data-case-id="case/1"]')!;
  expect(draft.textContent).toContain("Без запусков АТ");
  expect(draft.textContent).toContain("Черновик");
  expect(draft.querySelector(".case-list__status")).toBeNull();
  expect(draft.textContent).toContain("Высокий");
  expect(draft.textContent).toContain("Авторизация");
  const item = host.querySelector('[data-case-id="case/2"]')!;
  expect(item.textContent).toContain("#AT-22");
  expect(item.textContent).toContain("22 результата");
  expect(item.querySelector(".case-list__tags")?.textContent).toBe("iossmoke+1");
  expect(item.getAttribute("aria-label")).toBe(
    "Выход, последний результат: Успешный, владелец: Ирина"
  );
});

it("retains quick entry and dispatches filters and server pagination", async () => {
  await render({
    onCaseSaved: saved,
    total: 80,
    serverPage: { total: 80, limit: 25, offset: 0, returned: 2 }
  });
  await click('[aria-label="Быстро добавить по названию"]');
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Название черновика");
  await click(".case-views button:nth-child(2)");
  expect(onView).toHaveBeenCalledWith("automated");
  expect(onFilter).toHaveBeenCalledWith(undefined);
  await click('[aria-label="Следующая страница: Тест-кейсы"]');
  expect(onPage).toHaveBeenCalledWith(1);
  const size = host.querySelector<HTMLSelectElement>("nav.pagination select")!;
  await act(async () => {
    size.value = "50";
    size.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onSize).toHaveBeenCalledWith(50);
  expect(select).not.toHaveBeenCalled();
});

it("distinguishes a current-page THQL filter from an empty project and keeps pagination active", async () => {
  await render({
    serverPage: { total: 34, limit: 25, offset: 0, returned: 2 },
    total: 34,
    query: 'status = "failed"',
    searchOnCurrentPage: true,
    filteredResults: [],
    visibleResults: []
  });
  expect(host.textContent).toContain("THQL-фильтр на текущей странице · найдено 0 из 2");
  expect(host.textContent).toContain("На этой странице совпадений нет");
  await click('[aria-label="Очистить поиск"]');
  expect(onQuery).toHaveBeenCalledWith("");
  await click('[aria-label="Следующая страница: Тест-кейсы"]');
  expect(onPage).toHaveBeenCalledWith(1);
});
