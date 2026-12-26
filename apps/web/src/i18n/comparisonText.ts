import { message, text } from "./language.js";

export const comparisonText = {
  allTests: text("Все тесты", "All tests"),
  baselineLaunch: text("Базовый запуск", "Baseline launch"),
  baselineTestRun: text("Базовый прогон", "Baseline test run"),
  branch: message("ветка {0}", "branch {0}"),
  buildMatrix: text("Построить матрицу", "Build matrix"),
  buildingMatrix: text("Строим матрицу…", "Building matrix…"),
  changeLaunches: text("Изменить запуски", "Change launches"),
  changePassRateFromBaseline: text(
    "Изменение успешности относительно базового запуска",
    "Change in pass rate from the baseline launch"
  ),
  changedResults: text("Менялись", "Status changed"),
  changedStatus: text("менялись", "changed status"),
  compareCurrentLaunch: text("Сравнить текущий запуск с", "Compare the current launch with"),
  compareLaunchesOnceProjectAnother: text(
    "Сравнение станет доступно после появления ещё одного запуска в проекте.",
    "You can compare launches once the project has another launch."
  ),
  comparing: text("Сравниваем…", "Comparing…"),
  comparingLaunches: text("Сравниваем запуски…", "Comparing launches…"),
  comparisonMode: text("Режим сравнения", "Comparison mode"),
  couldntBuildMatrixCheckSelected: text(
    "Не удалось построить матрицу. Проверьте доступность выбранных запусков и повторите запрос.",
    "Couldn’t build the matrix. Check that the selected launches are available and try again."
  ),
  couldntLoadComparisonCheckSelected: text(
    "Не удалось загрузить сравнение. Проверьте доступность выбранного запуска и повторите запрос.",
    "Couldn’t load the comparison. Check that the selected launch is available and try again."
  ),
  couldntLoadFullListLaunches: text(
    "Не удалось загрузить полный список запусков.",
    "Couldn’t load the full list of launches."
  ),
  couldntLoadLaunchesRetry: text(
    "Не удалось загрузить список запусков · Повторить",
    "Couldn’t load launches · Retry"
  ),
  current: text("Текущий ·", "Current ·"),
  currentIssues: text("Проблемные сейчас", "Current issues"),
  currentLaunchLastColumn: message(
    "{0} {1} · текущий запуск в последнем столбце",
    "{0} {1} · current launch in the last column"
  ),
  currentTestRun: text("Текущий прогон", "Current test run"),
  dateUnavailable: text("Дата не указана", "Date unavailable"),
  durationDifference: text("Разница времени", "Duration difference"),
  eachTestCaseSelectedLaunch: text(
    "Для каждого кейса в выбранном запуске показывается одна строка. Повторные результаты этого кейса не увеличивают число строк, поэтому число кейсов может отличаться от числа результатов запуска.",
    "Each test case in the selected launch appears in a single row. Multiple results for the same test case share that row, so the number of test cases may differ from the launch’s result count."
  ),
  filterByChange: text("Фильтр изменений в сравнении", "Filter by change"),
  filterTestsMatrix: text("Фильтр тестов в матрице", "Filter tests in the matrix"),
  findChangesBetweenTwoLaunches: text(
    "Найдите изменения между двумя запусками.",
    "Find changes between two launches."
  ),
  findLaunchMatrix: text("Найти запуск для матрицы", "Find a launch for the matrix"),
  fixed: text("Исправлен", "Fixed"),
  fixedResults: text("Исправлено", "Fixed"),
  hideSelection: text("Скрыть выбор", "Hide selection"),
  ifLaunchYouNeedIsnt: text(
    "Если нужного запуска нет на текущей странице, он появится после загрузки списка проекта.",
    "If the launch you need isn’t on this page, it will appear when the project’s launch list loads."
  ),
  launchChanges: text("Изменения запуска", "Launch changes"),
  launchComparison: text("сравнение запусков", "launch comparison"),
  launchMatrix: text("Матрица запусков", "Launch matrix"),
  launchMatrixLowercase: text("матрица запусков", "launch matrix"),
  launches: text("Запуски (", "Launches ("),
  loadEarlierLaunches: text("Загрузить более ранние запуски", "Load earlier launches"),
  loadEarlierLaunchesHint: text("Загрузите более ранние запуски", "Load earlier launches"),
  loadingProjectLaunches: text("Загружаем запуски проекта…", "Loading project launches…"),
  matchingTests: text("Сопоставляем тесты…", "Matching tests…"),
  matrixSummary: text("Сводка матрицы", "Matrix summary"),
  ms: message("{0}{1} мс", "{0}{1} ms"),
  nameIdOrBranch: text("Название, ID или ветка", "Name, ID, or branch"),
  new: text("Новый", "New"),
  newResults: text("Новые", "New"),
  newTests: text("Новые тесты", "New tests"),
  noDateLowercase: text("дата не указана", "date unavailable"),
  noLaunchesAvailable: text("Нет доступных запусков", "No launches available"),
  noOtherLaunchCompare: text("Нет другого запуска для сравнения", "No other launch to compare"),
  noTestsMatchChange: text("Тестов с таким изменением нет.", "No tests match this change."),
  noTestsMatchFilter: text("Тестов для выбранного фильтра нет.", "No tests match this filter."),
  noTestsToCompare: text("Тестов для сравнения нет.", "No tests to compare."),
  notInTestRun: text("Нет в прогоне", "Not in test run"),
  of4Selected: text("из 4 выбрано)", "of 4 selected)"),
  passRate: text("успешность —", "pass rate —"),
  passRateWithValue: message("{0}% успеха", "{0}% pass rate"),
  regression: text("Регрессия", "Regression"),
  regressions: text("Регрессии", "Regressions"),
  removed: text("Удалён", "Removed"),
  removedResults: text("Удалённые", "Removed"),
  scrollHorizontallySeeMoreColumns: text(
    "Листайте таблицу по горизонтали: название теста остаётся слева.",
    "Scroll horizontally to see more columns. Test names stay on the left."
  ),
  scrollHorizontallySeeOtherLaunches: text(
    "Листайте таблицу по горизонтали, чтобы увидеть остальные запуски.",
    "Scroll horizontally to see the other launches."
  ),
  selectALaunch: text("Выберите запуск", "Select a launch"),
  selectBaselineLaunchClickCompare: text(
    "Выберите базовый запуск и нажмите «Сравнить».",
    "Select a baseline launch and click “Compare”."
  ),
  selectLaunchCompare: text("Выберите запуск для сравнения", "Select a launch to compare"),
  selectLaunchesSeeEachTests: text(
    "Выберите запуски, чтобы увидеть историю статусов каждого теста.",
    "Select launches to see each test’s status history."
  ),
  selectUpFourLaunchesCurrent: text(
    "Выберите до четырёх запусков. Текущий запуск всегда будет последним столбцом.",
    "Select up to four launches. The current launch always appears in the last column."
  ),
  showEarlierLaunches: text("Показать более ранние запуски", "Show earlier launches"),
  showingFirst12LaunchesRefine: text(
    "Показаны первые 12 запусков. Уточните поиск, чтобы найти более ранний.",
    "Showing the first 12 launches. Refine your search to find an earlier launch."
  ),
  slower: text("Замедлились", "Slower"),
  someEarlierLaunchesArentShown: text(
    "Есть более ранние запуски, которые пока не показаны.",
    "Some earlier launches aren’t shown yet."
  ),
  statusChanged: text("Статус изменён", "Status changed"),
  statusChangedSuffix: text("· менялся", "· status changed"),
  statusesByLaunch: text("Статусы по запускам", "Statuses by launch"),
  testDifferencesBetweenLaunches: text(
    "Отличия тестов между запусками",
    "Test differences between launches"
  ),
  testHistoryAcrossLaunches: text("История тестов между запусками", "Test history across launches"),
  testStatusMatrixByLaunch: text(
    "Матрица статусов тестов по запускам",
    "Test status matrix by launch"
  ),
  tests: message("{0} тестов", "{0} tests"),
  testsInComparison: text("Тесты в сравнении", "Tests in comparison"),
  timeUnavailable: text("время не указано", "time unavailable"),
  trackEachTestsStatusAcross: text(
    "Проследите статус каждого теста в нескольких запусках.",
    "Track each test’s status across multiple launches."
  ),
  twoLaunches: text("Два запуска", "Two launches"),
  unchanged: text("Без изменения", "Unchanged"),
  uniqueTestCases: text("уникальных кейсов", "unique test cases"),
  withCurrentIssues: text("проблемных сейчас", "with current issues")
} as const;
