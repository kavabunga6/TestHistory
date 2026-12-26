import { message, text } from "./language.js";

export const launchText = {
  activeIndefinitely: text("Активен без срока", "Active indefinitely"),
  activeUntil: message("Активен до {0}", "Active until {0}"),
  allResultsAreAvailableOn: text(
    ". Все результаты доступны во вкладке «Результаты тестов».",
    ". All results are available on the “Test results” tab."
  ),
  anUnknownTotal: text("неизвестного количества", "an unknown total"),
  backToErrors: text("← К списку ошибок", "← Back to errors"),
  backToResults: text("← К списку результатов", "← Back to results"),
  broken: message("Сломанных: {0}", "Broken: {0}"),
  changeQueryOrShowAll: text(
    "Измените запрос или покажите все результаты запуска.",
    "Change your query or show all results for this launch."
  ),
  charts: text("Графики", "Charts"),
  checkFiltersOnLeftOpen: text(
    "Проверьте фильтры слева, чтобы открыть отчет теста.",
    "Check the filters on the left to open a test report."
  ),
  checkLinkOrSelectAnother: text(
    "Проверьте ссылку или выберите другой запуск в списке.",
    "Check the link or select another launch from the list."
  ),
  clearSearchOrWaitNew: text(
    "Очистите поиск или дождитесь новых результатов.",
    "Clear your search or wait for new results."
  ),
  comparison: text("Сравнение", "Comparison"),
  couldntLoadAllErrorGroups: text(
    "Не удалось получить все группы ошибок.",
    "Couldn’t load all error groups."
  ),
  created: text("Создан:", "Created:"),
  createdBy: message("Создатель: {0}", "Created by: {0}"),
  critical: text("критичная", "critical"),
  dataSelectedLaunchStillLoading: text(
    "Данные выбранного запуска еще подтягиваются. Уже загруженные разделы не считаются полным отчетом.",
    "Data for the selected launch is still loading. The sections shown so far cover only part of the report."
  ),
  defect: message("Дефект: {0}", "Defect: {0}"),
  deleteLaunchAllResultsAttachments: text(
    "Удалить запуск вместе со всеми результатами и вложениями",
    "Delete the launch and all its results and attachments"
  ),
  entireLaunchResultsErrors: message(
    "Весь запуск · {0} результатов с ошибкой",
    "Entire launch · {0} results with errors"
  ),
  errorGroupsWillUpdateMore: text(
    "Группы ошибок будут уточняться по мере загрузки результатов.",
    "Error groups will update as more results load."
  ),
  failed: message("Проваленных: {0}", "Failed: {0}"),
  filterByStatus: text("Фильтр по статусу", "Filter by status"),
  fullLaunchSummaryUnavailableShowing: text(
    "Сводка всего запуска недоступна; показаны загруженные результаты",
    "Full launch summary unavailable · Showing loaded results"
  ),
  groupsFullListResultsAvailable: text(
    "групп. Полный список результатов доступен во вкладке «Результаты тестов».",
    "groups. The full list of results is available on the “Test results” tab."
  ),
  issue: message("Задача: {0}", "Issue: {0}"),
  launchBreadcrumbs: text("Путь к запуску", "Launch breadcrumbs"),
  launchNotFound: text("Запуск не найден", "Launch not found"),
  launchOverview: message("Обзор запуска: {0}", "Launch overview: {0}"),
  launchSections: text("Разделы запуска", "Launch sections"),
  launchesLoaded: text("Загружено запусков", "Launches loaded"),
  listMayBeIncompleteWhile: text(
    "Список может быть неполным, пока маршрут результата или запуска догружается.",
    "The list may be incomplete while the result or launch is still loading."
  ),
  listPartiallyLoaded: text("Список загружен частично", "List partially loaded"),
  loadedOf: message("Загружено {0} из {1}.", "Loaded {0} of {1}."),
  loadingErrorReport: text("Загружаем отчет ошибки", "Loading error report"),
  loadingErrors: text("Загружаем ошибки", "Loading errors"),
  loadingFullLaunchSummary: text(
    "Загружаем сводку всего запуска…",
    "Loading the full launch summary…"
  ),
  loadingLaunch: text("Загружаем запуск", "Loading launch"),
  loadingLaunchDetails: text("Загружаем детали запуска", "Loading launch details"),
  loadingResultReport: text("Загружаем отчет результата", "Loading result report"),
  loadingResults: text("Загружаем результаты", "Loading results"),
  may30At05: message("30 мая в 05:{0}", "May 30 at 05:{0}"),
  may30At10: message("30 мая в 10:{0}", "May 30 at 10:{0}"),
  minor: text("низкая", "minor"),
  noErrorsLaunch: text("Ошибок в запуске нет", "No errors in this launch"),
  noErrorsLoadedResults: text(
    "Загруженные результаты не содержат ошибок",
    "No errors in the loaded results"
  ),
  noResultSelected: text("Результат не выбран", "No result selected"),
  noResultsHaveStatusFailed: text(
    "Нет результатов со статусом «Провален» или «Сломан».",
    "No results have the status “Failed” or “Broken”."
  ),
  noResultsLaunchYet: text("В запуске пока нет результатов", "No results in this launch yet"),
  noResultsMatchSelectedFilter: text(
    "Нет результатов по выбранному фильтру",
    "No results match the selected filter"
  ),
  noResultsToDisplay: text("Нет результатов для просмотра", "No results to display"),
  noTags: text("без тегов", "no tags"),
  normal: text("обычная", "normal"),
  openLaunchId: message("Открыть запуск {0}, ID {1}", "Open launch {0}, ID {1}"),
  openResultIsntAmongExamples: text(
    "Открытый результат не входит в краткий список примеров. Остальные результаты доступны во вкладке «Результаты тестов».",
    "The open result isn’t among the examples shown here. You can find the other results on the “Test results” tab."
  ),
  panelsShowDataAvailableSo: text(
    "Панели показывают уже доступные данные и не считаются полным отчетом.",
    "The panels show the data available so far. The report is still incomplete."
  ),
  refreshLaunchDataAfterExternal: text(
    "Обновить данные запуска после внешней загрузки или закрытия",
    "Refresh launch data after an external upload or after the launch is closed"
  ),
  refreshLaunchListAfterExternal: text(
    "Обновить список запусков после внешней загрузки",
    "Refresh the launch list after an external upload"
  ),
  reportWillAppearOnceLaunches: text(
    "Отчет появится после загрузки запусков.",
    "The report will appear once the launches load."
  ),
  resetFilter: text("Сбросить фильтр", "Reset filter"),
  resizeTheErrorList: text("Изменить ширину списка ошибок", "Resize the error list"),
  resizeTheTestList: text("Изменить ширину списка тестов", "Resize the test list"),
  resultInQuarantine: text("Результат в карантине", "Result in quarantine"),
  resultMayHaveBeenDeleted: text(
    "Он мог быть удалён или не принадлежит выбранному запуску. Выберите доступный результат слева.",
    "This result may have been deleted or may belong to another launch. Select an available result on the left."
  ),
  resultsWillAppearHereOnce: text(
    "Они появятся здесь после загрузки тестового отчета.",
    "Results will appear here once the test report is uploaded."
  ),
  rightPanelWillOpenWhen: text(
    "Правая панель откроется, когда появится результат с ошибкой.",
    "The right panel will open when a result with an error becomes available."
  ),
  rightPanelWillOpenWhenLabel: text(
    "Правая панель откроется, когда выбранный результат будет доступен.",
    "The right panel will open when the selected result is available."
  ),
  selectResultErrorOnLeft: text(
    "Выберите ошибочный результат слева",
    "Select a result with an error on the left"
  ),
  selectTestOnLeftOpen: text(
    "Выберите тест слева, чтобы открыть его отчет.",
    "Select a test on the left to open its report."
  ),
  serverReturnedIncompleteChartData: text(
    "Сервер вернул неполные данные графика запуска.",
    "The server returned incomplete chart data for the launch."
  ),
  serverReturnedIncompleteErrorSummary: text(
    "Сервер вернул неполную сводку ошибок запуска.",
    "The server returned an incomplete error summary for this launch."
  ),
  showing: text("Показаны", "Showing"),
  showingAvailableRowsWithoutEstimating: text(
    "Показываем уже доступные строки, без предположения о полном количестве запусков.",
    "Showing the available rows without estimating the total number of launches."
  ),
  showingLaunchesLoadedSoFar: text(
    "Показана загруженная часть списка запусков. Полный объем еще не подтвержден.",
    "Showing the launches loaded so far. The total is still unknown."
  ),
  status: message("Статус: {0}", "Status: {0}"),
  testResultNotFound: text("Результат теста не найден", "Test result not found"),
  thqlFilterAppliesCurrentPage: text(
    "THQL-фильтр применяется к текущей странице запусков.",
    "The THQL filter applies to the current page of launches."
  ),
  totalLaunches: text("Всего запусков", "Total launches"),
  uncategorized: text("Без категории", "Uncategorized"),
  waitingErrorSummary: text("Ожидаем сводку ошибок…", "Waiting for the error summary…")
} as const;
