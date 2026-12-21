// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { getJson, getBinary } from "../../apiHttp.js";
import { ManualHistory } from "./ManualHistory.js";
import { verdicts } from "./runApi.js";

vi.mock(import("../../apiHttp.js"), async (original) => ({
  ...(await original()),
  getJson: vi.fn(),
  getBinary: vi.fn()
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("keeps authors and identically named downloads attached to their own results", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const items = Array.from({ length: 10 }, (_, index) => ({
    id: "event-" + index,
    result: "failed",
    actorId: "TestRail #" + (index + 1),
    kind: "result",
    testRail: {
      testId: 13,
      resultId: 30 + index,
      assignedTo: 100 + index,
      ...(index % 2
        ? { createdByName: "Автор " + index, assignedToName: "Тестировщик " + index }
        : {})
    },
    files: [{ id: "rail/file-" + index, name: "evidence.txt" }]
  }));
  vi.mocked(getJson).mockResolvedValueOnce({ items });
  vi.mocked(getBinary).mockRejectedValue(new Error("Unavailable"));
  try {
    await act(async () =>
      root.render(
        <ManualHistory
          projectId="p/2"
          runId="r/5"
          item={{ id: "c", name: "Тест", result: "failed" }}
        />
      )
    );
    const entries = Array.from(host.querySelectorAll("article"));
    expect(entries).toHaveLength(items.length);
    for (const [index, entry] of entries.entries()) {
      expect(entry.textContent).toContain(
        (index % 2 ? "Автор " + index + " · " : "") + "TestRail #" + (index + 1)
      );
      expect(entry.textContent).toContain(
        index % 2
          ? "Исполнитель · Тестировщик " + index + " (#" + (100 + index) + ")"
          : "Назначено #" + (100 + index)
      );
      const link = entry.querySelector<HTMLButtonElement>('[aria-label="Скачать evidence.txt"]')!;
      await act(async () => link.click());
      expect(getBinary).toHaveBeenLastCalledWith(
        "/api/v1/projects/p%2F2/test-runs/r%2F5/result-files/rail%2Ffile-" + index
      );
      expect(host.querySelector('[role="alert"]')?.textContent).toContain(
        "Не удалось загрузить данные проверки"
      );
    }
  } finally {
    await act(async () => root.unmount());
  }
});

it("preserves source verdicts, ungraded entries and plain-text steps alongside native comments", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const statuses = [1, 2, 3, 4, 5, 6, 17, Number.MAX_SAFE_INTEGER];
  const labels = [
    verdicts.passed,
    verdicts.blocked,
    verdicts.untested,
    verdicts.retest,
    verdicts.failed
  ];
  const steps = statuses.map((statusId) => ({
    statusId,
    content: "Шаг " + statusId,
    expected: "Ожидание " + statusId,
    actual: "<img src=x>" + statusId
  }));
  const items = statuses.map((statusId, index) => ({
    id: String(statusId),
    kind: "result",
    result: ["passed", "blocked", "untested", "retest", "failed"][index] ?? "skipped",
    testRail: {
      resultId: statusId,
      testId: 7,
      statusId,
      ...(statusId === 6 && { status: "Отложено" }),
      steps
    }
  }));
  vi.mocked(getJson).mockResolvedValueOnce({
    items: [
      ...items,
      {
        id: "metadata",
        kind: "comment",
        testRail: { resultId: 19, testId: 7, version: "2.0", elapsed: "26s", defects: "ISSUE-3" }
      },
      { id: "local", kind: "comment" }
    ]
  });
  try {
    await act(async () =>
      root.render(
        <ManualHistory
          projectId="p"
          runId="r"
          item={{ id: "c", name: "Тест", result: "skipped" }}
        />
      )
    );
    const entries = Array.from(host.querySelectorAll("article"));
    expect(entries).toHaveLength(items.length + 2);
    for (const [index, statusId] of statuses.entries()) {
      const entry = entries[index]!;
      const label =
        labels[index] ?? (statusId === 6 ? "Отложено" : "Статус TestRail") + " (#" + statusId + ")";
      expect(entry.querySelector("b")?.textContent).toBe(label);
      expect(entry.textContent).toContain("TestRail T7 · Результат #" + statusId);
      expect(entry.querySelector("ol")).toBeNull();
      const toggle = entry.querySelector("button")!;
      await act(async () => toggle.click());
      expect(host.querySelectorAll("ol")).toHaveLength(1);
      expect(entry.querySelector("img")).toBeNull();
      const rows = entry.querySelectorAll("li");
      for (const [stepIndex, step] of steps.entries()) {
        const row = rows[stepIndex]!;
        expect(row.querySelector("b")?.textContent).toBe(
          labels[stepIndex] ?? "Статус TestRail (#" + step.statusId + ")"
        );
        for (const value of [step.content, step.expected, step.actual])
          expect(row.textContent).toContain(value);
      }
      await act(async () => toggle.click());
      expect(host.querySelector("ol")).toBeNull();
    }
    const meta = entries.at(-2)?.textContent;
    expect(meta).toContain("Запись без оценки");
    expect(meta).toContain("Версия 2.0 · Время 26s · Дефекты ISSUE-3");
    expect(meta).not.toContain("Комментарий удалён");
    expect(entries.at(-1)?.textContent).toContain("Комментарий удалён");
  } finally {
    await act(async () => root.unmount());
  }
});
