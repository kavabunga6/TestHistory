import { message, text } from "./language.js";

export const dashboardText = {
  otherGroups: text("Остальные", "Other groups"),
  unspecifiedGroup: text("Не задано", "Unspecified"),
  addMetricsBasedOnSelected: text(
    "Добавьте показатели по результатам выбранного запуска.",
    "Add metrics based on the selected launch’s results."
  ),
  addWidget: text("Добавить виджет", "Add widget"),
  addYourFirstWidget: text("Добавить первый виджет", "Add your first widget"),
  allFailuresOutsideQuarantine: text("Все сбои без карантина", "All failures outside quarantine"),
  automatedTestCoverage: text("Покрытие АТ", "Automated test coverage"),
  average: text("Среднее", "Average"),
  averageResultDuration: text("средняя продолжительность результатов", "average result duration"),
  backToWidgetTypes: text("Назад к типам", "Back to widget types"),
  barChart: text("Столбцы", "Bar chart"),
  calculatingLaunchMetrics: text("Расчёт показателей запуска", "Calculating launch metrics"),
  checkServerAvailableTryAgain: text(
    "Проверьте доступность сервера и повторите запрос.",
    "Check that the server is available and try again."
  ),
  checkTheThqlSyntax: text("Проверьте синтаксис THQL.", "Check the THQL syntax."),
  closeWidgetDeletionDialog: text(
    "Закрыть диалог удаления виджета",
    "Close widget deletion dialog"
  ),
  closeWidgetDialog: text("Закрыть диалог виджета", "Close widget dialog"),
  compareResultCountsByStatus: text(
    "Сравнение числа результатов по статусам, тегам или ответственным.",
    "Compare result counts by status, tag, or owner."
  ),
  confirmation: text("Подтверждение", "Confirmation"),
  couldntCalculateLaunchMetrics: text(
    "Не удалось рассчитать показатели запуска",
    "Couldn’t calculate launch metrics"
  ),
  couldntCalculateSummaryEditWidget: text(
    "Не удалось рассчитать сводку. Измените запрос виджета.",
    "Couldn’t calculate the summary. Edit the widget query."
  ),
  couldntLoadLaunches: text("Не удалось загрузить запуски", "Couldn’t load launches"),
  couldntLoadRemainingLaunches: text(
    "Остальные запуски не загрузились",
    "Couldn’t load the remaining launches"
  ),
  couldntLoadSettings: text("Не удалось загрузить настройки.", "Couldn’t load settings."),
  couldntSaveSettingsTryAgain: text(
    "Не удалось сохранить настройки. Повторите попытку.",
    "Couldn’t save settings. Try again."
  ),
  couldntValidateTheQuery: text("Не удалось проверить запрос.", "Couldn’t validate the query."),
  countsOnly: text("Только счётчики", "Counts only"),
  dashboardWidgets: text("Виджеты дашборда", "Dashboard widgets"),
  dataScope: text("Область данных", "Data scope"),
  deleteNamedWidget: message("Удалить виджет {0}", "Delete widget {0}"),
  deleteWidget: text("Удалить виджет", "Delete widget"),
  display: text("Отображение", "Display"),
  donutChart: text("Кольцо", "Donut chart"),
  eGFailuresByComponent: text("Например: Падения по компонентам", "e.g., Failures by component"),
  editNamedWidget: message("Редактировать виджет {0}", "Edit widget {0}"),
  editQuery: text("Изменить запрос", "Edit query"),
  editWidget: text("Редактировать виджет", "Edit widget"),
  editing: text("Редактирование", "Editing"),
  emptyDashboard: text("Пустой дашборд", "Empty dashboard"),
  enterConditionAfterWhere: text("Укажите условие после where.", "Enter a condition after where."),
  enterFieldAfterGroupBy: text("Укажите поле после group by.", "Enter a field after group by."),
  enterFieldAfterOrderBy: text("Укажите поле после order by.", "Enter a field after order by."),
  enterNumberAfterLimit: text(
    "Укажите числовой предел после limit.",
    "Enter a number after limit."
  ),
  enterSupportedMetricAfterMeasure: text(
    "Укажите поддерживаемую метрику после measure.",
    "Enter a supported metric after measure."
  ),
  enterTitleThqlQuery: text("Заполните название и THQL", "Enter a title and a THQL query"),
  entireSelectedLaunch: text("Весь выбранный запуск", "Entire selected launch"),
  entity: text("Сущность", "Entity"),
  failedOrBrokenTests: text("Проверки со сбоем", "Failed or broken tests"),
  failureAnalysis: text("Разбор сбоев", "Failure analysis"),
  fastestFirst: text("Сначала быстрые", "Fastest first"),
  gatheringDataFromAllResults: text(
    "Собираем данные для виджетов по всем результатам…",
    "Gathering data from all results for your widgets…"
  ),
  group: text("Группа", "Group"),
  groupBy: text("Группировка", "Group by"),
  groupedTable: text("Таблица по группам", "Grouped table"),
  groupsToShow: text("Показывать групп", "Groups to show"),
  inGroups: text("в группах", "in groups"),
  launchChangedWhileWidgetsWere: text(
    "Запуск изменился во время расчёта виджетов. Обновите дашборд.",
    "The launch changed while the widgets were being calculated. Refresh the dashboard."
  ),
  launchFailures: text("Сбои запуска", "Launch failures"),
  launchPassRate: text("Успешность запуска", "Launch pass rate"),
  launchsResultListDoesntProvide: text(
    "Число повторных попыток нельзя надежно получить из списка результатов запуска.",
    "The launch’s result list doesn’t provide a reliable retry count."
  ),
  lineChart: text("Линия", "Line chart"),
  listUnavailable: text("Список недоступен", "List unavailable"),
  loadingEarlierLaunches: text("Загружаем более ранние запуски…", "Loading earlier launches…"),
  loadingLaunches: text("Загружаем список запусков…", "Loading launches…"),
  loadingWidgets: text("Загрузка виджетов", "Loading widgets"),
  matchingResults: text("Результатов по запросу ·", "Matching results ·"),
  metric: text("Метрика", "Metric"),
  myWidgets: text("Мои виджеты", "My widgets"),
  noLaunchesYet: text("Пока нет запусков", "No launches yet"),
  noResultsLaunchYet: text("В этом запуске пока нет результатов", "No results in this launch yet"),
  noResultsMatchThqlQuery: text("Нет результатов по THQL", "No results match the THQL query"),
  noWidgetsToCalculate: text("Нет виджетов для расчёта.", "No widgets to calculate."),
  noWidgetsYet: text("Виджетов пока нет", "No widgets yet"),
  number: text("Число", "Number"),
  ofLaunches: message("{0} из {1} запусков", "{0} of {1} launches"),
  onceYouCreateLaunchYou: text(
    "После создания запуска здесь можно будет выбрать его и посмотреть показатели.",
    "Once you create a launch, you can select it here to see its metrics."
  ),
  owners: text("Ответственные", "Owners"),
  passRate: text("Доля успешных", "Pass rate"),
  passedResults: message("Успешных результатов: {0}", "Passed results: {0}"),
  projectQuality: text("Качество проекта", "Project quality"),
  queryContainsUnsupportedExpression: text(
    "Запрос содержит неподдерживаемое выражение.",
    "The query contains an unsupported expression."
  ),
  queryExceeds2000Characters: text(
    "Запрос длиннее 2 000 символов",
    "Query exceeds 2,000 characters"
  ),
  resultCountPassRateOr: text(
    "Количество результатов, доля успешных или средняя длительность.",
    "Result count, pass rate, or average duration."
  ),
  resultsMatchingTheQuery: text("Результаты по запросу", "Results matching the query"),
  resultsMatchingThqlQuery: text("результатов по условиям THQL", "results matching the THQL query"),
  resultsToShow: text("Показывать результатов", "Results to show"),
  retries: text("Ретраи", "Retries"),
  retryCount: text("Количество ретраев", "Retry count"),
  saveWidget: text("Сохранить виджет", "Save widget"),
  scope: text("Область", "Scope"),
  selectAWidgetType: text("Выберите тип виджета", "Select a widget type"),
  selectProjectOpenDashboards: text(
    "Выберите проект, чтобы открыть дашборды.",
    "Select a project to open its dashboards."
  ),
  selectedLaunchOverview: text("Обзор выбранного запуска", "Selected launch overview"),
  selectedLaunchSummary: text("Сводка выбранного запуска", "Selected launch summary"),
  serverRejectedWidgetSettingsCheck: text(
    "Сервер отклонил настройки виджета. Проверьте параметры и количество виджетов.",
    "The server rejected the widget settings. Check the settings and the number of widgets."
  ),
  serverReturnedIncompleteDashboardSummary: text(
    "Сервер вернул неполную сводку дашборда.",
    "The server returned an incomplete dashboard summary."
  ),
  serverReturnedNoDataWidget: text(
    "Сервер не вернул данные для этого виджета.",
    "The server returned no data for this widget."
  ),
  sessionChangedRefreshPageSign: text(
    "Сеанс изменился. Обновите страницу для входа в аккаунт.",
    "Your session has changed. Refresh the page to sign in."
  ),
  sessionChangedRefreshPageSignLabel: text(
    "Сеанс изменился. Обновите страницу и войдите в свой аккаунт.",
    "Your session has changed. Refresh the page and sign in to your account."
  ),
  setupRequired: message("{0} · требуется настройка", "{0} · Setup required"),
  severity: text("Серьёзность", "Severity"),
  shorthandQueriesDontSupportOr: text(
    "Условия с OR в сокращённой записи не поддерживаются. Используйте THQL.",
    "Shorthand queries don’t support OR conditions. Use THQL."
  ),
  showResults: message("Показать результаты: {0}", "Show results: {0}"),
  showResultsLinksIndividualTests: text(
    "Результаты с переходом к проверке или сводка по группам.",
    "Show results with links to individual tests or a summary by group."
  ),
  showShareResultsByStatus: text(
    "Доли результатов по статусам, серьёзности или ответственным.",
    "Show the share of results by status, severity, or owner."
  ),
  showingLargestGroupsRestCombined: message(
    "Показаны крупнейшие группы, остальные объединены · всего {0}",
    "Showing the largest groups, with the rest combined · {0} total"
  ),
  showingOfGroups: message("Показаны {0} из {1} групп", "Showing {0} of {1} groups"),
  singleLaunch: text("Один запуск", "Single launch"),
  slowestChecks: text("Самые долгие проверки", "Slowest tests"),
  slowestFailedOrBrokenTests: text(
    "Самые долгие проверки со сбоем",
    "Slowest failed or broken tests"
  ),
  slowestFirst: text("Сначала долгие", "Slowest first"),
  slowestTests: text("Самые долгие тесты", "Slowest tests"),
  status: text("Статусу", "Status"),
  statusBreakdown: text("Распределение статусов", "Status breakdown"),
  statusBreakdownFor: message("Распределение статусов: {0}", "Status breakdown: {0}"),
  statusesAndProgressBar: text("Статусы и шкала", "Statuses and progress bar"),
  step1Of2: text("Шаг 1 из 2", "Step 1 of 2"),
  step2Of2: text("Шаг 2 из 2", "Step 2 of 2"),
  table: text("Таблица", "Table"),
  testSuites: text("Наборы тестов", "Test suites"),
  testsMatchingTheQuery: text("Проверки по запросу", "Tests matching the query"),
  thqlAndSettings: text("THQL и параметры", "THQL and settings"),
  thqlWaitingForData: text("THQL · ожидание данных", "THQL · Waiting for data"),
  timeSeriesChartRequiresResult: text(
    "Для временного графика нужна история результатов. Список выбранного запуска не содержит этих дат.",
    "A time series chart requires result history. The selected launch’s result list doesn’t include those dates."
  ),
  totalAndStatuses: text("Итог и статусы", "Total and statuses"),
  totalOnly: text("Только итог", "Total only"),
  trackStabilityFailuresDurationFlakiness: text(
    "Динамика во времени: стабильность, падения, длительность, flaky.",
    "Track stability, failures, duration, and flakiness over time."
  ),
  tryAgainSelectLaunchWidgets: text(
    "Повторите загрузку, чтобы выбрать запуск для виджетов.",
    "Try again to select a launch for your widgets."
  ),
  useThqlQueryResultsSuch: text(
    'Используйте THQL по результатам, например status in ["failed", "broken"].',
    'Use a THQL query for results, such as status in ["failed", "broken"].'
  ),
  widgetCantDisplayData: text("Виджет не может показать данные", "This widget can’t display data"),
  widgetDoesntSupportConditionYet: message(
    "Условие «{0}» пока не поддерживается в виджете.",
    "This widget doesn’t support the condition “{0}” yet."
  ),
  widgetDoesntSupportGroupingBy: message(
    "Группировка «{0}» пока не поддерживается в виджете.",
    "This widget doesn’t support grouping by “{0}” yet."
  ),
  widgetDoesntSupportMetricYet: message(
    "Метрика «{0}» пока не поддерживается в виджете.",
    "This widget doesn’t support the metric “{0}” yet."
  ),
  widgetDoesntSupportSortingBy: message(
    "Сортировка «{0}» пока не поддерживается в виджете.",
    "This widget doesn’t support sorting by “{0}” yet."
  ),
  widgetTypes: text("Типы виджетов", "Widget types"),
  widgetWasChangedOnAnother: text(
    "Этот виджет изменён на другом устройстве. Повторите действие, чтобы применить свою версию, или нажмите «Отмена», чтобы оставить серверную.",
    "This widget was changed on another device. Try again to apply your version or click “Cancel” to keep the server version."
  ),
  widgetWillBeRemovedFrom: text(
    "Виджет будет убран с дашборда. Данные результатов и настройки проекта не изменятся.",
    "This widget will be removed from the dashboard. Result data and project settings will stay the same."
  ),
  widgets: text("Виджеты", "Widgets"),
  widgetsDontSupportEntityYet: text(
    "Данные этой сущности пока не подключены к виджетам.",
    "Widgets don’t support this entity yet."
  ),
  widgetsWillAppearOnceYou: text(
    "Виджеты появятся после выбора доступного запуска.",
    "Widgets will appear once you select an available launch."
  ),
  widgetsWillShowMetricsOnce: text(
    "После загрузки результатов виджеты покажут показатели. Их можно настроить уже сейчас.",
    "Widgets will show metrics once results are uploaded. You can configure them now."
  )
} as const;
