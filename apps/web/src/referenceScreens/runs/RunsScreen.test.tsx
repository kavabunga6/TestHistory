// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { changeRun, loadMilestones, loadPlans, loadRuns, type TestRun } from "./runApi.js";
import { RunsScreen } from "./RunsScreen.js";

vi.mock(import("./runApi.js"), async (original) => ({
  ...(await original()),
  loadRuns: vi.fn(),
  loadPlans: vi.fn(),
  loadMilestones: vi.fn(),
  changeRun: vi.fn()
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const open: TestRun = {
  id: "run-1",
  name: "Проверка оплаты",
  status: "open",
  createdAt: "2026-12-10T12:00:00Z",
  cases: [
    { id: "card", name: "Карта", result: "failed" },
    { id: "qr", name: "QR", result: "blocked", comment: "Нужен стенд" },
    { id: "cash", name: "Наличные", result: "untested" },
    { id: "cod", name: "При доставке", result: "skipped" }
  ]
};
const closed: TestRun = {
  ...open,
  id: "run-2",
  name: "Вчерашняя проверка",
  status: "closed",
  cases: [{ id: "card", name: "Карта", result: "passed" }]
};

async function setup(route = "") {
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.mocked(loadRuns).mockResolvedValue({ items: [open, closed], canWrite: true });
  vi.mocked(loadMilestones).mockResolvedValue({ items: [], canWrite: true });
  vi.mocked(loadPlans).mockResolvedValue([]);
  const render = (next: string) =>
    act(async () => root.render(<RunsScreen projectId="p" route={next} />));
  await render(route);
  return {
    host,
    render,
    unmount: () => act(async () => root.unmount()),
    click: (selector: string) =>
      act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()),
    search: (value: string) =>
      act(async () => {
        const input = host.querySelector("input")!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    count: (key: string) => host.querySelector(".runs-outcomes ." + key + " strong")?.textContent,
    progress: () => host.querySelector(".runs-overview .runs-progress strong")?.textContent,
    rows: () => host.querySelectorAll(".runs-list > li").length
  };
}

it("summarises only matching runs and restores filters after returning from a run", async () => {
  const ui = await setup();
  try {
    expect(ui.rows()).toBe(2);
    expect(ui.progress()).toBe("80%");
    expect(ui.count("passed")).toBe("1");
    await ui.click(".runs-toolbar [aria-pressed]");
    expect(ui.rows()).toBe(1);
    expect(ui.progress()).toBe("75%");
    expect(ui.count("passed")).toBe("0");
    expect(ui.count("blocked")).toBe("1");
    expect(ui.host.querySelector(".runs-rest .has-issues strong")?.textContent).toBe("2");
    await ui.search("оплат");
    await ui.render(open.id);
    await ui.render("");
    expect(ui.host.querySelector("input")?.value).toBe("оплат");
    expect(ui.host.querySelector(".runs-toolbar [aria-pressed=true]")).not.toBeNull();
    await ui.search("нет такого прогона");
    expect(ui.progress()).toBe("0%");
    expect(ui.rows()).toBe(0);
    await ui.click(".runs-empty button");
    expect(ui.rows()).toBe(2);
  } finally {
    await ui.unmount();
  }
});

it("combines verdict and text filters without changing run totals, then recounts on save", async () => {
  const ui = await setup(open.id);
  try {
    await ui.click(".runs-outcomes .blocked");
    expect(ui.rows()).toBe(1);
    expect(ui.host.querySelector(".runs-case a")?.textContent).toContain("QR");
    await ui.search("стенд");
    expect(ui.rows()).toBe(1);
    await ui.click(".runs-outcomes .untested");
    expect(ui.rows()).toBe(0);
    expect(ui.progress()).toBe("75%");
    await ui.click(".runs-case-tools button");
    expect(ui.rows()).toBe(4);
    await ui.click(".runs-outcomes .untested");
    vi.mocked(changeRun).mockResolvedValueOnce({
      ...open,
      cases: open.cases.map((item) => (item.id === "cash" ? { ...item, result: "passed" } : item))
    });
    await ui.click(".runs-marks .passed");
    expect(changeRun).toHaveBeenLastCalledWith("p", open.id, { caseId: "cash", result: "passed" });
    expect(ui.rows()).toBe(0);
    expect(ui.count("untested")).toBe("0");
    expect(ui.count("passed")).toBe("1");
    expect(ui.progress()).toBe("100%");
    await ui.click(".runs-outcomes .untested");
    expect(ui.rows()).toBe(4);
  } finally {
    await ui.unmount();
  }
});
