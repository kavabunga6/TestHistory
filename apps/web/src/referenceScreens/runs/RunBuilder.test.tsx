// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestPlan, updateTestPlan, type TestPlanReadModel } from "../../automationApi.js";
import { RunBuilder, type BuilderInput } from "./RunBuilder.js";
import { createRun, loadMilestones, previewCases, type Preview } from "./runApi.js";

vi.mock("../../automationApi.js", () => ({ createTestPlan: vi.fn(), updateTestPlan: vi.fn() }));
vi.mock(import("./runApi.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  createRun: vi.fn(),
  loadMilestones: vi.fn(),
  previewCases: vi.fn()
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const projectId = "project-1";
const plan: TestPlanReadModel = {
  id: "plan-1",
  projectId,
  name: "Регресс",
  status: "active",
  selector: { thql: 'tag = "smoke"' },
  updatedAt: "2026-12-01T10:00:00Z"
};
const items = [
  { id: "C-1", name: "Вход", automationId: "AT-1" },
  { id: "C-2", name: "Оплата" },
  { id: "C-3", name: "Возврат" }
];
const close = vi.fn();
const saved = vi.fn();
const applyFilter = vi.fn();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(previewCases).mockResolvedValue({ items, total: items.length });
  vi.mocked(createTestPlan).mockResolvedValue(plan);
  vi.mocked(updateTestPlan).mockResolvedValue(plan);
  vi.mocked(loadMilestones).mockResolvedValue({
    canWrite: true,
    items: [
      { id: "open", name: "Релиз", status: "open" },
      { id: "closed", name: "Прошлый релиз", status: "closed" }
    ]
  });
  vi.mocked(createRun).mockResolvedValue({
    id: "run-1",
    name: plan.name,
    status: "open",
    createdAt: plan.updatedAt,
    cases: []
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  window.history.replaceState(null, "", window.location.pathname);
  vi.resetAllMocks();
  vi.useRealTimers();
});

async function open(initial: BuilderInput, plans: TestPlanReadModel[] = []) {
  await act(async () =>
    root.render(
      <RunBuilder
        projectId={projectId}
        initial={initial}
        plans={plans}
        onFilter={initial.kind === "filter" ? applyFilter : undefined}
        writable
        onClose={close}
        onPlanSaved={saved}
      />
    )
  );
}

async function preview() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
}

function submit() {
  return host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
}

async function click(target: string | HTMLElement) {
  const control =
    typeof target === "string"
      ? Array.from(host.querySelectorAll("button")).find(
          (button) => button.textContent?.trim() === target
        )
      : target;
  expect(control, String(target)).toBeDefined();
  await act(async () => control!.click());
}

async function change(label: string, value: string) {
  const control =
    host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`) ??
    Array.from(host.querySelectorAll("label"))
      .find((element) => element.textContent?.trim() === label)
      ?.querySelector("input");
  expect(control, label).toBeTruthy();
  await act(async () => {
    if (control instanceof HTMLSelectElement) {
      control.value = value;
      control.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        control,
        value
      );
      control!.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

it.each([0, 1, 50, 51, 10000, 10001])(
  "validates the full selection across preview pages for %i cases",
  async (count) => {
    const cases = Array.from({ length: count }, (_, i) => ({ id: "id-" + i, name: "Кейс " + i }));
    vi.mocked(previewCases).mockResolvedValueOnce({ items: cases, total: count });
    await open({ kind: "run", initialName: "Релиз" });
    await preview();
    const rows = () =>
      host.querySelectorAll<HTMLInputElement>('.runs-preview input[type="checkbox"]');
    const checkSelection = (selected: number) => {
      expect(submit().disabled).toBe(selected === 0 || selected > 10000);
      expect(host.querySelector(".runs-preview-tools h3")?.textContent).toBe(
        `Выбрано ${selected} из ${count}`
      );
    };
    expect(rows()).toHaveLength(Math.min(50, count));
    checkSelection(count);
    if (!count) return;
    if (count > 50) {
      await click("Показать ещё");
      expect(rows()).toHaveLength(Math.min(100, count));
      checkSelection(count);
    }
    await click(rows()[0]!);
    checkSelection(count - 1);
    await click("Выбрать все");
    checkSelection(count);
    await click("Снять выбор");
    checkSelection(0);
  }
);

it("saves a dynamic plan as the exact grouped THQL used by preview", async () => {
  await open({ kind: "plan" });
  await change("Название", "  Регресс ");
  await click("Smoke");
  await click("Добавить условие");
  expect(submit().disabled).toBe(true);
  await change("Поле 1", "status");
  await change("Значение 1", "failed");
  await click("Добавить условие");
  await change("Поле 2", "automated");
  await change("Значение 2", "false");
  await change("Связь условий", "or");
  await preview();
  const selector = { thql: '(tag = "smoke") and (status = "failed" or automated = false)' };
  expect(previewCases).toHaveBeenCalledOnce();
  expect(previewCases).toHaveBeenCalledWith(projectId, selector, expect.any(AbortSignal));
  expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  await click(submit());
  expect(createTestPlan).toHaveBeenCalledWith(projectId, { name: plan.name, selector });
  expect(saved).toHaveBeenCalledWith(plan);
  expect(close).toHaveBeenCalledOnce();
});

it("does not drop archived IDs when renaming a fixed plan", async () => {
  const fixed = { ...plan, selector: { testCaseIds: ["C-1", "C-2", "C-3", "archived"] } };
  await open({ kind: "plan", plan: fixed });
  await change("Название", "Релиз");
  await preview();
  await click(submit());
  expect(updateTestPlan).toHaveBeenCalledWith(projectId, plan.id, { name: "Релиз" });
});

it("saves only checked case IDs when converting a dynamic plan to a fixed set", async () => {
  await open({ kind: "plan", plan });
  await change("Состав плана", "fixed");
  await preview();
  await click("Снять выбор");
  expect(submit().disabled).toBe(true);
  const rows = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  await click(rows[0]!);
  await click(rows[2]!);
  await click(submit());
  expect(updateTestPlan).toHaveBeenCalledWith(projectId, plan.id, {
    name: plan.name,
    selector: { testCaseIds: ["C-1", "C-3"] }
  });
  expect(createTestPlan).not.toHaveBeenCalled();
});

it("hides stale rows while pending and ignores a late preview even if the request ignores abort", async () => {
  let resolve!: (data: Preview) => void;
  const slow = new Promise<Preview>((done) => {
    resolve = done;
  });
  const mock = vi.mocked(previewCases);
  mock
    .mockResolvedValueOnce({ total: 1, items: [items[0]!] })
    .mockReturnValueOnce(slow)
    .mockResolvedValueOnce({ total: 1, items: [items[2]!] });
  await open({ kind: "plan", initialName: plan.name });
  await preview();
  expect(host.textContent).toContain("C-1");
  await click("Smoke");
  expect(host.textContent).not.toContain("C-1");
  expect(submit().disabled).toBe(true);
  await preview();
  const signal = mock.mock.calls[1]![2];
  await click("Без запусков");
  expect(signal.aborted).toBe(true);
  await preview();
  expect(host.textContent).toContain("C-3");
  await act(async () => {
    resolve({ total: 1, items: [items[1]!] });
    await slow;
  });
  expect(host.textContent).toContain("C-3");
  expect(host.textContent).not.toContain("C-2");
  await click(submit());
  expect(createTestPlan).toHaveBeenCalledWith(projectId, {
    name: plan.name,
    selector: { thql: "totalResults = 0" }
  });
});

it("starts from an existing plan by ID and offers only open milestones", async () => {
  await open({ kind: "run", plan });
  await preview();
  expect(previewCases).toHaveBeenCalledWith(projectId, plan.selector, expect.any(AbortSignal));
  expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  expect(host.textContent).not.toContain("Добавить условие");
  const milestones = host.querySelector<HTMLSelectElement>('[aria-label="Майлстоун"]')!;
  expect(Array.from(milestones.options, (option) => option.value)).toEqual(["", "open"]);
  await change("Майлстоун", "open");
  await click(submit());
  expect(createRun).toHaveBeenCalledWith(projectId, {
    name: plan.name,
    testPlanId: plan.id,
    milestoneId: "open"
  });
  expect(window.location.hash).toBe("#runs/run-1");
  expect(close).toHaveBeenCalledOnce();
});

it("switches the source to an active plan and submits the same plan previewed", async () => {
  const fixed = { ...plan, id: "fixed", selector: { testCaseIds: ["C-1", "C-3"] } };
  await open({ kind: "run", initialQuery: "totalResults = 0" }, [
    fixed,
    { ...plan, id: "off", status: "disabled" },
    { ...plan, id: "old", status: "archived" }
  ]);
  await preview();
  const sources = host.querySelector<HTMLSelectElement>('[aria-label="Источник кейсов"]')!;
  expect(Array.from(sources.options, (option) => option.value)).toEqual(["", "fixed"]);
  await change("Источник кейсов", "fixed");
  expect(submit().disabled).toBe(true);
  vi.mocked(previewCases).mockResolvedValueOnce({ total: 2, items: [items[0]!, items[2]!] });
  await preview();
  expect(previewCases).toHaveBeenLastCalledWith(projectId, fixed.selector, expect.any(AbortSignal));
  expect(host.querySelector('input[type="checkbox"]')).toBeNull();
  expect(host.textContent).not.toContain("C-2");
  await click(submit());
  expect(createRun).toHaveBeenCalledWith(projectId, { name: fixed.name, testPlanId: fixed.id });
});

it("restores the original conditions and selected IDs after switching back from a plan", async () => {
  const thql = 'section = "Корзина"';
  await open({ kind: "run", initialName: "Проверка", initialQuery: thql }, [plan]);
  await preview();
  await click(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1]!);
  await change("Источник кейсов", plan.id);
  await preview();
  expect(previewCases).toHaveBeenLastCalledWith(projectId, plan.selector, expect.any(AbortSignal));
  await change("Источник кейсов", "");
  await preview();
  expect(previewCases).toHaveBeenLastCalledWith(projectId, { thql }, expect.any(AbortSignal));
  await click(submit());
  expect(createRun).toHaveBeenCalledWith(projectId, {
    name: "Проверка",
    selector: { testCaseIds: ["C-1", "C-3"] }
  });
});

it("creates a fresh plan from the catalog filter after previewing an existing run source", async () => {
  await open({ kind: "filter", initialQuery: 'section = "Корзина"', caseView: "manual" }, [plan]);
  await click("Прогон");
  await change("Источник кейсов", plan.id);
  await preview();
  expect(previewCases).toHaveBeenLastCalledWith(projectId, plan.selector, expect.any(AbortSignal));
  await click("Тест-план");
  await change("Название", "Ручной регресс");
  await preview();
  const selector = { thql: 'view = "manual" and (section = "Корзина")' };
  expect(previewCases).toHaveBeenLastCalledWith(projectId, selector, expect.any(AbortSignal));
  await click(submit());
  expect(createTestPlan).toHaveBeenCalledWith(projectId, { name: "Ручной регресс", selector });
  expect(updateTestPlan).not.toHaveBeenCalled();
  expect(createRun).not.toHaveBeenCalled();
  expect(applyFilter).not.toHaveBeenCalled();
});
