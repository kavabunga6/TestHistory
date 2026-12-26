import { message, text } from "./language.js";

export const launchOverviewText = {
  averageTestDuration: text("Среднее время теста", "Average test duration"),
  branchPassRate: text("Успешность в ветке", "Branch pass rate"),
  broken: text("Сломаны", "Broken"),
  couldntLoadFullList: text("Не удалось загрузить весь список.", "Couldn’t load the full list."),
  couldntLoadLinkedDefects: text(
    "Не удалось загрузить связанные дефекты.",
    "Couldn’t load linked defects."
  ),
  couldntLoadTheChart: text("Не удалось загрузить график.", "Couldn’t load the chart."),
  dataEntireLaunch: text("Данные по всему запуску", "Data for the entire launch"),
  durationDistribution: text("Распределение по продолжительности", "Duration distribution"),
  entireLaunchDurationRecordedResults: message(
    "Весь запуск: длительность указана для {0} из {1} результатов",
    "Entire launch: duration recorded for {0} of {1} results"
  ),
  entireLaunchResults: message("Весь запуск: {0} результатов", "Entire launch: {0} results"),
  environmentVariables: text("Переменные окружения", "Environment variables"),
  errorGroups: text("Группы ошибок", "Error groups"),
  failed: text("Провалены", "Failed"),
  groupsWithRepeatedErrors: text("Групп с повторами ·", "Groups with repeated errors ·"),
  itemsPerPage: text("Элементов на странице", "Items per page"),
  keyDurationMetrics: text("Ключевые показатели длительности", "Key duration metrics"),
  launchAverage: text("Средняя по запуску", "Launch average"),
  launchDiagnostics: text("Диагностика запуска", "Launch diagnostics"),
  linkedDefects: text("Связанные дефекты", "Linked defects"),
  listPages: text("Страницы списка", "List pages"),
  loaded: message("из них {0} загружено", "{0} loaded"),
  loadingData: text("Загрузка данных…", "Loading data…"),
  loadingDataEntireLaunch: text(
    "Загружаем данные всего запуска…",
    "Loading data for the entire launch…"
  ),
  loadingLinkedDefects: text("Загружаем связанные дефекты…", "Loading linked defects…"),
  loadingResultsWithIssues: text(
    "Загружаем проблемные результаты…",
    "Loading results with issues…"
  ),
  measured: text("измеренных", "measured"),
  mostCommonRange: text("Основной интервал", "Most common range"),
  noDefectsAreLinkedLaunch: text(
    "В запуске нет связанных дефектов.",
    "No defects are linked to this launch."
  ),
  noFailedOrBrokenTests: text("Нет падений и сбоев", "No failed or broken tests"),
  noMeasurements: text("Нет замеров", "No measurements"),
  noResultDurationsAvailable: text(
    "Нет данных о продолжительности результатов",
    "No result durations available"
  ),
  noResults: text("Нет результатов", "No results"),
  noResultsYet: text("Результатов пока нет", "No results yet"),
  noVariables: text("Нет переменных", "No variables"),
  noneLoadedResultsAreFailed: text(
    "Среди загруженных результатов нет проваленных или сломанных.",
    "None of the loaded results are failed or broken."
  ),
  of: message("{0}: {1} из {2}", "{0}: {1} of {2}"),
  ofTests: message("{0} из {1} тестов", "{0} of {1} tests"),
  openCharts: text("Открыть графики", "Open charts"),
  openDetailedReport: text("Открыть подробный отчёт", "Open detailed report"),
  openFilteredResults: text(". Открыть отфильтрованные результаты", ". Open filtered results"),
  pP: text("п. п.", "p.p."),
  passed: text("% успешно", "% passed"),
  passedShowPassedResults: message(
    "Успешные: {0} из {1} ({2}%). Открыть успешные результаты",
    "Passed: {0} of {1} ({2}%). Show passed results"
  ),
  resultsByStatus: text("Распределение результатов по статусам", "Results by status"),
  resultsWithIssues: text("Проблемные результаты", "Results with issues"),
  resultsWithIssuesLabel: text("Проблемных результатов ·", "Results with issues ·"),
  scrollChartRightSeeRemaining: text(
    "Прокрутите график вправо для остальных интервалов →",
    "Scroll the chart to the right to see the remaining intervals →"
  ),
  selectAnotherLaunch: text("Выбрать другой запуск", "Select another launch"),
  serverReturnedIncompleteListResults: text(
    "Сервер вернул неполный список проблемных результатов",
    "The server returned an incomplete list of results with issues"
  ),
  showResults: message("Показать результаты: {0} {1}", "Show results: {0} {1}"),
  showResultsStatus: message(
    "{0}: {1} ({2}%). Открыть результаты с этим статусом",
    "{0}: {1} ({2}%). Show results with this status"
  ),
  showResultsStatusWithValue: message(
    "{0}: {1}. Открыть результаты с этим статусом",
    "{0}: {1}. Show results with this status"
  ),
  skipped: text("Пропущены", "Skipped"),
  statusFilters: text("Фильтры по статусу", "Status filters"),
  tenSecondsCount: text("От 10 с ·", "10 s or longer ·"),
  testParameters: text("Параметры теста", "Test parameters"),
  thereAreNoFailedOr: text(
    "В запуске нет проваленных или сломанных результатов.",
    "There are no failed or broken results in this launch."
  ),
  under1S: text("Быстрее 1 с", "Under 1 s"),
  unknown: text("Неизвестны", "Unknown"),
  value100Ms1S: text("100 мс–1 с", "100 ms–1 s"),
  value100Ms: text("<100 мс", "<100 ms"),
  value10S1Min: text("10 с–1 мин", "10 s–1 min"),
  value10SOrLonger: text("От 10 с", "10 s or longer"),
  value110S: text("1–10 с", "1–10 s"),
  value15Min: text("1–5 мин", "1–5 min"),
  value1H: text(">1 ч", ">1 h"),
  value30Min1H: text("30 мин–1 ч", "30 min–1 h"),
  value530Min: text("5–30 мин", "5–30 min"),
  vsBuild: text("к сборке", "vs. build"),
  vsLaunch: text("к запуску", "vs. launch")
} as const;
