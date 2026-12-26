import { message, text } from "./language.js";

export const analyticsText = {
  analyticsQueryFailedMetricsBelow: text(
    "Запрос аналитики не выполнился. Показатели ниже охватывают только загруженные результаты.",
    "The analytics query failed. The metrics below cover only the results loaded so far."
  ),
  analyticsSignals: text("Аналитические сигналы", "Analytics signals"),
  analyticsSummary: text("Сводка аналитики", "Analytics summary"),
  analyzing: text("В анализе", "Analyzing"),
  changeQueryOrClearSearch: text(
    "Измените запрос или очистите поиск, чтобы вернуться к сводке проекта.",
    "Change your query or clear the search to return to the project summary."
  ),
  couldntLoadNextPageTry: text(
    "Следующую страницу загрузить не удалось. Повторите попытку.",
    "Couldn’t load the next page. Try again."
  ),
  couldntLoadProjectAnalyticsTry: text(
    "Не удалось загрузить аналитику проекта. Повторите запрос.",
    "Couldn’t load project analytics. Try again."
  ),
  couldntParseTheQuery: text("Не удалось разобрать запрос", "Couldn’t parse the query"),
  entireProjectAllTime: text("Весь проект · за всё время", "Entire project · All time"),
  expectedAComparisonOperator: text(
    "Ожидался оператор сравнения",
    "Expected a comparison operator"
  ),
  expectedAFieldName: text("Ожидалось имя поля", "Expected a field name"),
  expectedAValue: text("Ожидалось значение", "Expected a value"),
  expectedStringNumberOrBoolean: text(
    "Ожидалось строковое, числовое или boolean значение",
    "Expected a string, number, or boolean"
  ),
  expectedTheCharacter: message("Ожидался символ {0}", "Expected the character {0}"),
  failedAndBrokenResults: text("Неуспешные результаты", "Failed and broken results"),
  failedBroken: message("{0} провалено, {1} сломано", "{0} failed, {1} broken"),
  fieldKeyMustBeString: text("Ключ поля должен быть строкой", "Field key must be a string"),
  fullProjectDataIsntShown: text(
    "Полные данные проекта ещё не показаны",
    "Full project data isn’t shown yet"
  ),
  goToLaunchDashboard: text("К дашборду запуска", "Go to launch dashboard"),
  inThisGroup: text("в этой группе", "in this group"),
  invalidNumberInQuery: text("Некорректное число в запросе", "Invalid number in query"),
  last: message("Последние {0} {1}", "Last {0} {1}"),
  loadedResults: text("загруженных результатов", "loaded results"),
  loadingProjectResults: text("Загружаем результаты проекта", "Loading project results"),
  loadingResultsEntireProject: text(
    "Загружаем результаты всего проекта",
    "Loading results for the entire project"
  ),
  noCriticalFailuresMatchCurrent: text(
    "Критичных падений в текущем фильтре нет",
    "No critical failures match the current filter"
  ),
  noProjectSelected: text("Нет выбранного проекта", "No project selected"),
  noResultsAvailable: text("Нет доступных результатов", "No results available"),
  noResultsFound: text("Поиск не дал результатов", "No results found"),
  noResultsProjectYet: text("В проекте пока нет результатов", "No results in this project yet"),
  noSignalsMatchCurrentFilter: text(
    "Нет сигналов в текущем фильтре",
    "No signals match the current filter"
  ),
  noSlowTestsMatchCurrent: text(
    "Нет медленных тестов в текущем фильтре",
    "No slow tests match the current filter"
  ),
  noStatusChangesDetected: text("Смены статуса не обнаружены", "No status changes detected"),
  of: message("из {0}", "of {0}"),
  partialData: text("Частичные данные", "Partial data"),
  passed: message("{0} пройдено", "{0} passed"),
  potentiallyFlakyTests: text("Нестабильные кандидаты", "Potentially flaky tests"),
  preparingProjectSummaryNowMetrics: text(
    "Собираем сводку по проекту. Показатели ниже временно охватывают только загруженные результаты.",
    "Preparing the project summary. For now, the metrics below cover only the results loaded so far."
  ),
  prioritySignals: text("Приоритетные сигналы", "Priority signals"),
  projectAnalyticsUnavailable: text(
    "Аналитика проекта недоступна ·",
    "Project analytics unavailable ·"
  ),
  projectResults: text("результатов проекта", "project results"),
  riskSignals: text("Риск-сигналы", "Risk signals"),
  searchAnalyticsSignals: text("Поиск аналитических сигналов", "Search analytics signals"),
  searchTests: text("Поиск тестов", "Search tests"),
  searchingProjectResults: text("Ищем результаты проекта", "Searching project results"),
  selectProjectFullAnalyticsOnly: text(
    "Выберите проект, чтобы получить полную аналитику. Пока доступны только загруженные результаты.",
    "Select a project for full analytics. Only the results loaded so far are available."
  ),
  selectProjectSeeAnalytics: text(
    "Выберите проект, чтобы увидеть его аналитику.",
    "Select a project to see its analytics."
  ),
  showingOnlyDataLoadedSo: text(
    "Показан только загруженный фрагмент",
    "Showing only the data loaded so far"
  ),
  signals: text("Сигналы", "Signals"),
  slowSignalCount: message("{0} медленных сигналов", "{0} slow tests"),
  slowTests: text("Медленные тесты", "Slow tests"),
  slowestTestsAreAlreadyListed: text(
    "Самые медленные тесты уже показаны среди приоритетных",
    "The slowest tests are already listed under priority signals"
  ),
  someHistoryIsUnavailable: text("Часть истории недоступна", "Some history is unavailable"),
  statusChangesFoundTestHistory: text(
    "История меняла статус",
    "Status changes found in test history"
  ),
  summaryWillAppearWhenData: text(
    "Сводка появится, когда данные будут доступны.",
    "The summary will appear when data is available."
  ),
  unexpectedTextAfterEndExpression: text(
    "Лишний текст после конца выражения",
    "Unexpected text after the end of the expression"
  ),
  unrecognizedCharacter: message('Неизвестный символ "{0}"', 'Unrecognized character "{0}"'),
  unterminatedStringInQuery: text("Строка в запросе не закрыта", "Unterminated string in query"),
  uploadTestResultsSeeProject: text(
    "Загрузите результаты тестов, чтобы увидеть сводку и сигналы проекта.",
    "Upload test results to see the project summary and signals."
  )
} as const;
