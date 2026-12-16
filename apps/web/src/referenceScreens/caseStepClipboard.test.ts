import { expect, it } from "vitest";
import { formatSteps, parseSteps } from "./caseStepClipboard.js";

it("round-trips spreadsheet cells, including Windows clipboard line endings and multiline steps", () => {
  const steps = [
    { action: 'Сверить "заказ" и чек', expected: "Сумма\t500 ₽\nКомиссия\t0 ₽" },
    { action: '  Ввести "да"\n  Нажать Enter', expected: "" }
  ];
  expect(parseSteps(formatSteps(steps).replaceAll("\n", "\r\n"), 2)).toEqual(steps);
});

it("accepts a list of actions and ignores only empty lines", () => {
  expect(parseSteps("Действие\n\nПринять\tГотово\n", 2)).toEqual([
    { action: "Действие", expected: "" },
    { action: "Принять", expected: "Готово" }
  ]);
});

it("rejects a partial import on missing actions, surplus columns or exceeded limits", () => {
  expect(parseSteps("OK\n\tОжидание", 2)).toContain("строке 2");
  expect(parseSteps("OK\nДействие\tОжидание\tПометка", 2)).toContain("двух столбцов");
  expect(parseSteps("A\nB", 1)).toContain("ещё 1");
  expect(parseSteps("A".repeat(50000) + "\nB", 2)).toContain("50 000");
  expect(parseSteps("A\t" + "B".repeat(50001), 2)).toContain("50 000");
});
