import { message, text } from "./language.js";

export const resultText = {
  allResultTabs: text("Все вкладки результата", "All result tabs"),
  attachmentsAcrossResultSteps: message(
    "Всего {0} вложений в результате и его шагах",
    "{0} attachments across the result and its steps"
  ),
  attemptsCurrentLaunch: text("Попытки текущего запуска", "Attempts in the current launch"),
  broken: text("Сломанные", "Broken"),
  copy: message("Скопировать {0} {1}", "Copy {0} {1}"),
  copyWithValue: message("Скопировать {0}", "Copy {0}"),
  detailsAndLinks: text("Данные и связи", "Details and links"),
  diagnostics: text("Диагностика", "Diagnostics"),
  eachLaunchShowsLastAttempt: text(
    "В каждом запуске показана последняя попытка для каждого набора параметров.",
    "Each launch shows the last attempt for each parameter set."
  ),
  expandStep: text("Развернуть шаг", "Expand step"),
  failed: text("Проваленные", "Failed"),
  goStepError: text("К шагу с ошибкой", "Go to step with error"),
  hideStackTrace: text("Скрыть стек", "Hide stack trace"),
  history: text("История", "History"),
  internalDefects: text("Внутренние дефекты", "Internal defects"),
  issuesFromBugTracker: text("Задачи из баг-трекера", "Issues from the bug tracker"),
  keyResultDetails: text("Ключевые данные результата", "Key result details"),
  layer: text("Слой:", "Layer:"),
  layerWithValue: message("Слой: {0}", "Layer: {0}"),
  line: text("строка", "line"),
  linesFew: text("строки", "lines"),
  linkHistory: text("История связей", "Link history"),
  more: text("тега", "more"),
  ms: text("мс", "ms"),
  namedResultOutsideQuarantine: message(
    "{0}: результат не в карантине",
    "{0}: result is not in quarantine"
  ),
  nextPageOfResults: text("Следующая страница результатов", "Next page of results"),
  nextTabs: text("Следующие вкладки", "Next tabs"),
  noAdditionalFieldsOrLinks: text(
    "Дополнительные поля и связи не заданы.",
    "No additional fields or links are set."
  ),
  noDefectsAreLinkedResult: text(
    "Дефекты не связаны с этим результатом.",
    "No defects are linked to this result."
  ),
  noErrorDetailsWereSaved: text(
    "Проверьте шаги и вложения ниже: подробности ошибки не сохранены.",
    "No error details were saved. Check the steps and attachments below."
  ),
  noHistoryYet: text("История пока пустая.", "No history yet."),
  noStepsProvided: text("Шаги не переданы.", "No steps provided."),
  openTestCase: message("Открыть тест-кейс {0}", "Open test case {0}"),
  previousPageOfResults: text("Предыдущая страница результатов", "Previous page of results"),
  previousTabs: text("Предыдущие вкладки", "Previous tabs"),
  quarantineOnlyResultWillBe: text(
    "Поместить только этот результат в карантин. Он перестанет учитываться в аналитике.",
    "Quarantine only this result. It will be excluded from analytics."
  ),
  reasonForSkipping: text("Причина пропуска", "Reason for skipping"),
  recentTestLaunches: text("Последние запуски теста", "Recent test launches"),
  removeOnlyResultFromQuarantine: text(
    "Вернуть только этот результат из карантина. Он снова будет учитываться в аналитике.",
    "Remove only this result from quarantine. It will be included in analytics again."
  ),
  reportForResult: message("Отчет результата {0}", "Report for result {0}"),
  resultDetails: text("Данные результата", "Result details"),
  resultId: text("ID результата", "Result ID"),
  resultNotQuarantine: text("Результат не в карантине", "Result is not in quarantine"),
  resultsPerPage: text("Результатов на странице", "Results per page"),
  s: text("с", "s"),
  severity: text("Серьезность", "Severity"),
  severityLabel: text("Серьезность:", "Severity:"),
  severityWithValue: message("Серьезность: {0}", "Severity: {0}"),
  showAllResultTabs: text("Открыть список всех вкладок результата", "Show all result tabs"),
  showStackTrace: text("Показать стек", "Show stack trace"),
  skipped: text("Пропущенные", "Skipped"),
  step: message("{0} шаг {1}: {2}", "{0} step {1}: {2}"),
  tag: message("Тег: {0}", "Tag: {0}"),
  testCase: text("Тест-кейс:", "Test case:"),
  testLaunchHistory: text("История запусков теста", "Test launch history"),
  testResultPages: text("Страницы результатов тестов", "Test result pages"),
  testResultTabs: text("Вкладки результата теста", "Test result tabs"),
  testScenario: text("Выполняемый сценарий", "Test scenario"),
  thereWereNoRetriesCurrent: text(
    "В текущем запуске перезапусков не было.",
    "There were no retries in the current launch."
  ),
  theseAttemptsAreFromCurrent: text(
    "Попытки относятся только к текущему запуску. Итоговой считается последняя попытка.",
    "These attempts are from the current launch only. The last attempt determines the final result."
  ),
  unknown: text("Неизвестные", "Unknown"),
  unlinkHistory: text("История отвязок", "Unlink history"),
  unlinkInternalDefectFromResult: text(
    "Отвязать внутренний дефект от этого результата",
    "Unlink this internal defect from the result"
  ),
  unlinked: text("· отвязан", "· unlinked"),
  youCannotOpenResultFrom: text(
    "Навигация к результату недоступна в этом контексте",
    "You cannot open the result from here"
  )
} as const;
