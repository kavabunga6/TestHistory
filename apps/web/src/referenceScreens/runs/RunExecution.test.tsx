// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RunExecution } from "./RunExecution.js";
import { changeRun, type TestRun } from "./runApi.js";

vi.mock(import("./runApi.js"), async (original) => ({ ...(await original()), changeRun: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("keeps TestRail case and test IDs aligned when filtering an imported run by local verdict", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const outcomes = ["passed", "skipped", "failed", "blocked", "retest", "untested"] as const;
  const tests = Array.from({ length: 48 }, (_, index) => ({
    testId: 100 + index,
    caseId: index + 1,
    statusId: 9,
    status: "В очереди",
    ...(index % 2 ? { assignedTo: index + 3, assignedToName: "Пользователь " + (index + 3) } : {})
  }));
  const run: TestRun = {
    id: "rail-R3",
    name: "Импорт",
    status: "closed",
    createdAt: "2026-01-03T00:00:00Z",
    context: {
      testRail: { runId: 3, planId: 12, config: "Android", createdByName: "Светлана", tests }
    },
    cases: tests.map(({ caseId }, i) => ({
      id: "rail-C" + caseId,
      name: "Кейс " + caseId,
      result: outcomes[i % outcomes.length]!
    }))
  };
  try {
    await act(async () =>
      root.render(
        <RunExecution
          projectId="p"
          milestones={[]}
          run={run}
          writable={false}
          onChange={vi.fn()}
          onRepeat={vi.fn()}
        />
      )
    );
    expect(host.querySelector(".runs-summary")?.textContent).toContain(
      "TestRail R3 · P12 · Android · Автор · Светлана"
    );
    expect(host.querySelectorAll(".runs-case")).toHaveLength(40);
    for (const result of outcomes) {
      await act(async () =>
        host.querySelector<HTMLButtonElement>(".runs-outcomes ." + result)!.click()
      );
      const expected = tests.filter((_, index) => run.cases[index]?.result === result);
      expect(Array.from(host.querySelectorAll(".runs-case small"), (el) => el.textContent)).toEqual(
        expected.map(
          ({ testId, caseId, assignedTo }) =>
            "TestRail C" +
            caseId +
            " · T" +
            testId +
            " · В очереди (#9)" +
            (assignedTo
              ? " · Исполнитель · Пользователь " + assignedTo + " (#" + assignedTo + ")"
              : "")
        )
      );
    }
  } finally {
    await act(async () => root.unmount());
  }
});

it("repeats all failed and blocked cases even while inspecting a narrower verdict filter", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const repeat = vi.fn();
  const run: TestRun = {
    id: "run",
    name: "Проверка",
    status: "closed",
    createdAt: "2026-12-16T18:00:00.000Z",
    milestoneId: "release",
    cases: [
      { id: "a", name: "Вход", result: "blocked" },
      { id: "b", name: "Оплата", result: "failed" },
      { id: "c", name: "Чек", result: "skipped" },
      { id: "d", name: "Выход", result: "untested" },
      { id: "e", name: "Код", result: "retest" }
    ]
  };
  try {
    await act(async () =>
      root.render(
        <RunExecution
          projectId="p"
          milestones={[{ id: "release", name: "Релиз", status: "open" }]}
          run={run}
          writable
          onChange={vi.fn()}
          onRepeat={repeat}
        />
      )
    );
    await act(async () => host.querySelector<HTMLButtonElement>(".runs-outcomes .failed")!.click());
    expect(host.querySelectorAll(".runs-case")).toHaveLength(1);
    expect(host.querySelector(".runs-marks")).toBeNull();
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Повторить проблемные (3)"]')!.click()
    );
    expect(repeat).toHaveBeenCalledWith({
      kind: "run",
      initialName: "Повтор · Проверка",
      milestoneId: "release",
      ids: ["a", "b", "e"]
    });
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps per-case notes through filtering and failed saves, discarding only on explicit cancel or success", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const run: TestRun = {
    id: "run",
    name: "Проверка",
    status: "open",
    createdAt: "2026-12-16T18:00:00.000Z",
    cases: [
      { id: "first", name: "Вход", result: "passed", comment: "До" },
      { id: "second", name: "Выход", result: "failed" }
    ]
  };
  const edit = async (control: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value")!.set!;
    await act(async () => {
      setter.call(control, value);
      control.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const note = () => host.querySelector("textarea");
  const click = async (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  const changed = vi.fn();
  try {
    await act(async () =>
      root.render(
        <RunExecution
          projectId="p"
          milestones={[]}
          run={run}
          writable
          onChange={changed}
          onRepeat={vi.fn()}
        />
      )
    );
    const query = host.querySelector("input")!;
    await click(".runs-link");
    await edit(note()!, "Новый текст");
    await edit(query, "Выход");
    expect(note()).toBeNull();
    await click(".runs-link");
    await edit(note()!, "Лишний текст");
    await click(".runs-note button:last-child");
    await edit(query, "");
    expect(host.querySelectorAll("textarea")).toHaveLength(1);
    expect(note()?.value).toBe("Новый текст");
    vi.mocked(changeRun).mockRejectedValueOnce(new Error("network"));
    await click(".runs-note button");
    expect(note()?.value).toBe("Новый текст");
    expect(changed).not.toHaveBeenCalled();
    vi.mocked(changeRun).mockResolvedValueOnce(run);
    await click(".runs-marks .failed");
    expect(changeRun).toHaveBeenLastCalledWith("p", "run", {
      result: "failed",
      caseId: "first",
      comment: "Новый текст"
    });
    expect(changed).toHaveBeenCalledWith(run);
    await edit(query, "нет такого");
    await edit(query, "");
    expect(note()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.resetAllMocks();
  }
});

it("opens all snapshot automation histories and preserves the return route on a read-only run", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const run: TestRun = {
    id: "run/1",
    name: "Проверка",
    status: "closed",
    createdAt: "2026-12-16T18:00:00.000Z",
    cases: [
      {
        id: "manual",
        name: "Вход",
        automationId: "AT/1",
        automationIds: ["AT/1", "AT #2"],
        result: "passed"
      },
      { id: "single", name: "Выход", automationId: "AT/3", result: "failed" }
    ]
  };
  try {
    await act(async () =>
      root.render(
        <RunExecution
          projectId="p"
          milestones={[]}
          run={run}
          writable={false}
          onChange={vi.fn()}
          onRepeat={vi.fn()}
        />
      )
    );
    const links = () =>
      Array.from(host.querySelectorAll<HTMLAnchorElement>(".runs-case a"), (a) =>
        a.getAttribute("href")
      );
    const toggle = host.querySelector<HTMLButtonElement>(".runs-link")!;
    expect(toggle.textContent).toContain("Запуски АТ (2)");
    expect(links()).toContain("#case/AT%2F3/history?run=run%2F1");
    await act(async () => toggle.click());
    expect(links()).toEqual([
      "#case/manual/overview?run=run%2F1",
      "#case/AT%2F1/history?run=run%2F1",
      "#case/AT%20%232/history?run=run%2F1",
      "#case/single/overview?run=run%2F1",
      "#case/AT%2F3/history?run=run%2F1"
    ]);
    await act(async () => toggle.click());
    expect(host.querySelector(".runs-targets")).toBeNull();
    expect(host.querySelector(".runs-marks")).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});
