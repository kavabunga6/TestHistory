import { message, text } from "./language.js";

export const caseCommonText = {
  action: text("Действие", "Action"),
  archive: text("В архив", "Archive"),
  checklist: text("Чек-лист", "Checklist"),
  createCopy: text("Создать копию", "Create copy"),
  expectedResult: text("Ожидаемый результат", "Expected result"),
  noAutomatedTestLaunches: text("Без запусков АТ", "No automated test launches"),
  overallExpectedResult: text("Общий ожидаемый результат", "Overall expected result"),
  owners: text("Владельцы", "Owners"),
  projectLibrary: text("Библиотека проекта", "Project library"),
  restore: text("Восстановить", "Restore"),
  scenario: text("Сценарий", "Scenario"),
  separateWithCommas: text("Через запятую", "Separate with commas"),
  step: message("Шаг {0}", "Step {0}"),
  testCaseProperties: text("Свойства тест-кейса", "Test case properties"),
  textScenario: text("Текстовый сценарий", "Text scenario")
} as const;
