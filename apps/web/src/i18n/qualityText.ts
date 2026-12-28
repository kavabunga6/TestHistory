import { message, text } from "./language.js";

export const qualityText = {
  accessToAnalyticsDenied: text("Нет доступа к аналитике", "Access to analytics denied"),
  allBranches: text("Все ветки", "All branches"),
  allProjectResults: text("Все результаты проекта", "All project results"),
  allResults: text("Среди всех результатов", "All results"),
  availableFields: text("Доступные поля ·", "Available fields ·"),
  breakdownUnavailable: text("Разбивка недоступна", "Breakdown unavailable"),
  broken: text("Сломано", "Broken"),
  brokenOnly: text("Только сломанные", "Broken only"),
  brokenSuffix: text("· сломано", "· broken"),
  chartMetric: text("Метрика графика", "Chart metric"),
  checkFieldsThqlSyntaxEnter: text(
    "Проверьте поля и синтаксис THQL. Введите условие без from и where.",
    "Check the fields and THQL syntax. Enter a condition without “from” or “where”."
  ),
  closeSettings: text("Закрыть настройки", "Close settings"),
  combineConditionsOrOr: text(
    ". Объединяйте условия через and или or.",
    ". Combine conditions with “and” or “or”."
  ),
  comparisonAvailableAfterNextLaunch: text(
    "· сравнение появится после следующего запуска",
    "· comparison available after the next launch"
  ),
  configureWidget: text("Настроить виджет «", "Configure widget «"),
  configureWidgetAndQuery: text("Настроить виджет и запрос", "Configure widget and query"),
  couldntCalculateFailureMetrics: text(
    "Не удалось рассчитать показатели сбоев.",
    "Couldn’t calculate failure metrics."
  ),
  couldntLoadDashboardSettings: text(
    "Не удалось загрузить настройки дашборда.",
    "Couldn’t load dashboard settings."
  ),
  couldntLoadData: text("Не удалось загрузить данные", "Couldn’t load data"),
  couldntLoadProjectMetrics: text(
    "Не удалось загрузить показатели проекта",
    "Couldn’t load project metrics"
  ),
  couldntLoadProjectTrends: text(
    "Динамика проекта не загрузилась.",
    "Couldn’t load project trends."
  ),
  couldntMigrateOldSettingsCopy: text(
    "Не удалось перенести старые настройки. Копия осталась в браузере. Можно настроить виджеты заново.",
    "Couldn’t migrate your old settings. A copy is still in your browser. You can set up your widgets again."
  ),
  couldntValidateQueryTryAgain: text(
    "Не удалось проверить запрос. Повторите попытку.",
    "Couldn’t validate the query. Try again."
  ),
  coverageChartDate: text("Дата на графике покрытия", "Coverage chart date"),
  coveragePeriod: text("Период покрытия", "Coverage period"),
  defaultMetric: text("Метрика по умолчанию", "Default metric"),
  editSettings: text("Изменить настройки ·", "Edit settings ·"),
  entireProjectLaunchPassRate: text(
    "Весь проект · успешность запусков",
    "Entire project · launch pass rate"
  ),
  exampleConditions: text("Примеры условий", "Example conditions"),
  excludeSkippedUnknownResults: text(
    "Без пропущенных и неизвестных",
    "Exclude skipped and unknown results"
  ),
  failedAndBroken: text("Проваленные и сломанные", "Failed and broken"),
  failedOnly: text("Только проваленные", "Failed only"),
  failureCount: message("Сбои ({0})", "Failures ({0})"),
  failures: text("Сбои", "Failures"),
  format: text("Формат", "Format"),
  highestInPeriod: text("Максимум за период", "Highest in period"),
  inTheLatestLaunch: text("В последнем запуске", "In the latest launch"),
  incompleteHistory: text("Неполная история", "Incomplete history"),
  insertCondition: text("Подставить условие", "Insert condition"),
  last10: text("Последние 10", "Last 10"),
  last20: text("Последние 20", "Last 20"),
  last5: text("Последние 5", "Last 5"),
  last: text("Последние", "Last"),
  latestLaunch: text("Последний запуск", "Latest launch"),
  latestLaunchLabel: text("Последний запуск:", "Latest launch:"),
  launchTrends: text("Динамика запусков", "Launch trends"),
  launchesOnSelectedBranches: text("Запуски в выбранных ветках", "Launches on selected branches"),
  launchesOverTime: text("Запуски в динамике", "Launches over time"),
  launchesWithFailures: text("Запуски со сбоями", "Launches with failures"),
  launchesWithResults: text("Запуски с результатами", "Launches with results"),
  launchesWithResultsCount: message("Запуски с результатами ({0})", "Launches with results ({0})"),
  loading: text("Загрузка…", "Loading…"),
  loadingDashboardSettings: text("Загружаем настройки дашборда…", "Loading dashboard settings…"),
  loadingLaunchTrends: text("Загружаем динамику запусков…", "Loading launch trends…"),
  loadingProjectMetrics: text("Загружаем показатели проекта…", "Loading project metrics…"),
  matchingTheQuery: text("по запросу ·", "matching the query ·"),
  median: text("Медиана", "Median"),
  nameSignIn: text('name ~= "Вход"', 'name ~= "Sign in"'),
  noConditionAllRecords: text("Без условия · все записи", "No condition · all records"),
  noConditionAllResultsOutside: text(
    "Без условия · все результаты вне карантина",
    "No condition · all results outside quarantine"
  ),
  noCoverageDataPeriod: text(
    "За этот период нет данных о покрытии.",
    "No coverage data for this period."
  ),
  noDataMetricYet: text("Для этой метрики пока нет данных.", "No data for this metric yet."),
  noFailedOrBrokenTests: text(
    "В выбранных запусках нет проваленных или сломанных тестов.",
    "No failed or broken tests in the selected launches."
  ),
  noLaunchesResultsYet: text("Запусков с результатами пока нет", "No launches with results yet"),
  noLaunchesWithResults: text("Нет запусков с результатами", "No launches with results"),
  noManualTestCases: text("Нет ручных кейсов", "No manual test cases"),
  noPassRateData: text("нет данных об успешности", "no pass rate data"),
  noResultsLaunchYet: text(
    "В этом запуске пока нет результатов.",
    "No results in this launch yet."
  ),
  noResultsMatchQuery: text("Нет результатов по запросу.", "No results match the query."),
  noResultsPeriod: text("Нет результатов за период", "No results for this period"),
  noStatusBreakdown: text("Нет разбивки по статусам", "No status breakdown"),
  noTags: text("Без тегов", "No tags"),
  numberOfRecentLaunches: text("Количество последних запусков", "Number of recent launches"),
  oneLaunchSelectedExpandDate: text(
    "Выбран один запуск. Чтобы увидеть динамику, расширьте период.",
    "One launch selected. Expand the date range to see trends."
  ),
  oneLaunchWithResults: text("Один запуск с результатами", "One launch with results"),
  onlyOneLaunchMatchesFilter: text(
    "По фильтру найден один запуск. Для сравнения измените период или запрос.",
    "Only one launch matches the filter. Change the date range or query to compare launches."
  ),
  onlyOneLaunchResultsComparison: text(
    "Один запуск с результатами. Сравнение появится после следующего запуска.",
    "Only one launch has results. Comparison will be available after the next launch."
  ),
  openMyWidgets: text("Открыть мои виджеты", "Open my widgets"),
  p95Duration: text("Время p95", "p95 duration"),
  passRate: message("успешность {0}%", "pass rate {0}%"),
  passRateCalculation: text("Расчёт доли успешных", "Pass rate calculation"),
  ppSince: text("п.п. с", "pp since"),
  ppVsPrevious: text("п.п. к предыдущему", "pp vs. previous"),
  projectLaunchTrends: text("Динамика запусков проекта", "Project launch trends"),
  projectMetrics: text("Показатели проекта", "Project metrics"),
  projectResults: text("Результаты проекта", "Project results"),
  projectTrends: text("Динамика проекта", "Project trends"),
  recentLaunches: text("Последние запуски", "Recent launches"),
  refreshData: text("Обновить данные", "Refresh data"),
  reset: text("Сбросить", "Reset"),
  restoreOriginalSettings: text("Вернуть исходные настройки", "Restore original settings"),
  resultCanHaveMultipleTags: text(
    "У одного результата может быть несколько тегов.",
    "A result can have multiple tags."
  ),
  resultsToInclude: text("Учитывать результаты", "Results to include"),
  rowsBeforeExpanding: text("Строк до раскрытия", "Rows before expanding"),
  selectLeastOneItem: text("Выберите хотя бы один элемент.", "Select at least one item."),
  share: text("Доля, %", "Share, %"),
  showAll: text("Показать все (", "Show all ("),
  showInWidget: text("Показывать в виджете", "Show in widget"),
  showMore: text("Показать ещё (", "Show more ("),
  showingTheLargestGroups: text("Показаны крупнейшие группы ·", "Showing the largest groups ·"),
  testCases: text("Кейсов", "Test cases"),
  testsExecuted: text("выполненных", "tests executed"),
  thereAreNoFailedOr: text(
    "Нет проваленных или сломанных тестов вне карантина.",
    "There are no failed or broken tests outside quarantine."
  ),
  thqlFilter: text("Фильтр THQL", "THQL filter"),
  trendsWillAppearOnceResults: text(
    "Тренд появится после загрузки результатов в запуски проекта.",
    "Trends will appear once results are uploaded to this project’s launches."
  ),
  useDashboardSetting: text("Как на дашборде", "Use dashboard setting"),
  value95TimedTestsFinishedWithin: text(
    "95% проверок с замером уложились в это время",
    "95% of timed tests finished within this time"
  ),
  value95thPercentile: text("· 95-й перцентиль", "· 95th percentile"),
  viewAllFailures: text("Открыть все сбои", "View all failures"),
  viewFailures: text("Открыть сбои ·", "View failures ·"),
  viewLaunches: text("К списку запусков", "View launches"),
  withFailuresOnly: text("Только со сбоями", "With failures only"),
  withResults: message("{0} с результатами", "{0} with results"),
  withoutFailures: text("Без сбоев", "Without failures"),
  youNeedAnalyticsPermissionsView: text(
    "Для просмотра динамики проекта нужны права на аналитику.",
    "You need analytics permissions to view project trends."
  )
} as const;
