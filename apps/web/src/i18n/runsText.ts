import { text } from "./language.js";

export const runsText = {
  actualResult: text("Фактически", "Actual result"),
  actualResultEnvironmentDefectId: text(
    "Фактический результат, окружение, номер дефекта",
    "Actual result, environment, defect ID"
  ),
  addCondition: text("Добавить условие", "Add condition"),
  allConditionsAnd: text("Все условия · И", "All conditions · AND"),
  allMilestones: text("Все майлстоуны", "All milestones"),
  allNonArchivedTestCases: text("Все кейсы вне архива", "All non-archived test cases"),
  allPlans: text("Все планы", "All plans"),
  anyConditionOr: text("Любое условие · ИЛИ", "Any condition · OR"),
  assignedTo: text("Назначено #", "Assigned to #"),
  assignee: text("Исполнитель ·", "Assignee ·"),
  atLeast: text("не меньше", "at least"),
  atMost: text("не больше", "at most"),
  author: text("Автор ·", "Author ·"),
  automatedLaunches: text("Запуски АТ (", "Automated launches ("),
  automatedTestFailures: text("Падения АТ", "Automated test failures"),
  automatedTestOutcome: text("Итог АТ", "Automated test outcome"),
  backToTestRuns: text("К списку прогонов", "Back to test runs"),
  baseThqlFilter: text("Базовый фильтр THQL", "Base THQL filter"),
  baseline: text("Базовая версия", "Baseline"),
  baselineScenario: text("Сценарий базовой версии", "Baseline scenario"),
  blocked: text("Блокировано", "Blocked"),
  blockedStatus: text("Блокирован", "Blocked"),
  byId: text("По ID ·", "By ID ·"),
  cannotChangePlanStatus: text(
    "Не удалось изменить статус плана.",
    "Could not change the plan status."
  ),
  cannotEvaluateConditionsCheckThql: text(
    "Не удалось проверить условия. Проверьте THQL.",
    "Could not evaluate the conditions. Check the THQL query."
  ),
  cannotLoadMilestones: text("Не удалось загрузить майлстоуны.", "Could not load milestones."),
  cannotLoadScenarioBaseline: text(
    "Не удалось загрузить базовую версию сценариев.",
    "Could not load the scenario baseline."
  ),
  cannotLoadTestDetails: text(
    "Не удалось загрузить данные проверки.",
    "Could not load test details."
  ),
  cannotLoadTestRuns: text("Не удалось загрузить тест-раны.", "Could not load test runs."),
  cannotSaveCheckSelectionProject: text(
    "Не удалось сохранить. Проверьте состав и права проекта.",
    "Could not save. Check the selection and your project permissions."
  ),
  cannotSaveMilestone: text("Не удалось сохранить майлстоун.", "Could not save the milestone."),
  cannotUpdateTestRun: text("Не удалось обновить прогон.", "Could not update the test run."),
  checkHistory: text("История проверок", "Check history"),
  clearVerdict: text("Снять отметку", "Clear verdict"),
  comment: text("Комментарий", "Comment"),
  commentDeleted: text("Комментарий удалён", "Comment deleted"),
  commentSuffix: text("+ Комментарий", "+ Comment"),
  completeTestRun: text("Завершить прогон", "Complete test run"),
  confirmCompleteRun: text("Завершить прогон?", "Complete test run?"),
  contains: text("содержит", "contains"),
  createTestRunFromCatalog: text(
    "Создайте прогон из каталога или выберите готовый тест-план.",
    "Create a test run from the catalog or select an existing test plan."
  ),
  disabled: text("Выключенные", "Disabled"),
  doesNotEqual: text("не равно", "does not equal"),
  dueDate: text("Срок", "Due date"),
  dynamic: text("Динамический", "Dynamic"),
  eachNewTestRunApplies: text(
    "При создании каждого прогона условия применятся к актуальному каталогу.",
    "Each new test run applies the conditions to the current catalog."
  ),
  editMilestone: text("Изменить майлстоун", "Edit milestone"),
  editPlan: text("Изменить план", "Edit plan"),
  editTestPlan: text("Изменить тест-план", "Edit test plan"),
  enterAMilestoneName: text("Введите название майлстоуна.", "Enter a milestone name."),
  enterAName: text("Введите название.", "Enter a name."),
  enterFilterConditions: text("Заполните условия", "Enter filter conditions"),
  entryWithoutAVerdict: text("Запись без оценки", "Entry without a verdict"),
  equals: text("равно", "equals"),
  filterByMilestone: text("Фильтр по майлстоуну", "Filter by milestone"),
  filterByPlan: text("Фильтр по плану", "Filter by plan"),
  filterByVerdict: text("Фильтр по результату", "Filter by verdict"),
  filterError: text("Ошибка фильтра", "Filter error"),
  findByName: text("Найти по названию", "Find by name"),
  findingTestCases: text("Подбираем кейсы…", "Finding test cases…"),
  fixed: text("Фиксированный", "Fixed"),
  flakiness: text("Нестабильность", "Flakiness"),
  folderAndSubfolders: text("Папка и подпапки", "Folder and subfolders"),
  folderAndSubfoldersPrefix: text("Папка и подпапки ·", "Folder and subfolders ·"),
  greaterThan: text("больше", "greater than"),
  groupTestRunsByRelease: text(
    "Объедините прогоны по релизу и задайте срок.",
    "Group test runs by release and set a due date."
  ),
  hasAutomatedLaunches: text("Есть запуски АТ", "Has automated launches"),
  highPriority: text("Высокий приоритет", "High priority"),
  lessThan: text("меньше", "less than"),
  loadingHistory: text("Загружаем историю…", "Loading history…"),
  loadingTestRun: text("Загружаем прогон…", "Loading test run…"),
  manual: text("Ручной", "Manual"),
  marked: text("Отмечено", "Marked"),
  matchConditions: text("Связь условий", "Match conditions"),
  matchingTestCases: text("Найдено кейсов (", "Matching test cases ("),
  newMilestone: text("Новый майлстоун", "New milestone"),
  newTestRun: text("Новый прогон", "New test run"),
  newer: text("Новее", "Newer"),
  noLaunches: text("Без запусков", "No launches"),
  noMatchesCheckConditionsTest: text(
    "Нет совпадений. Проверьте условия и состав проекта.",
    "No matches. Check the conditions and the test cases in this project."
  ),
  noMatchingMilestones: text("Нет подходящих майлстоунов", "No matching milestones"),
  noMatchingPlans: text("Нет подходящих планов", "No matching plans"),
  noMatchingTestRuns: text("Нет подходящих прогонов", "No matching test runs"),
  noMilestone: text("Без майлстоуна", "No milestone"),
  noStepsDefined: text("Шаги не заданы", "No steps defined"),
  noSuchTestCaseSelection: text(
    "В выборке нет такого кейса.",
    "No such test case in this selection."
  ),
  noTestCasesMatchCriteria: text(
    "Нет кейсов с такими условиями.",
    "No test cases match the criteria."
  ),
  noVerdict: text("Без оценки", "No verdict"),
  noVerdictsOrCommentsYet: text("Оценок и комментариев пока нет.", "No verdicts or comments yet."),
  older: text("Старше", "Older"),
  onlyActiveTestCasesAre: text(
    "Для прогона доступны только действующие кейсы.",
    "Only active test cases are available for this test run."
  ),
  onlyTestCasesOutsideFolders: text("Только кейсы без папки", "Only test cases outside folders"),
  operator: text("Оператор", "Operator"),
  originalTestCasesOnly: text("Только исходные кейсы (", "Original test cases only ("),
  parentMilestone: text("Родительский майлстоун ·", "Parent milestone ·"),
  passRate: text("Успешность, %", "Pass rate, %"),
  passed: text("Пройдено", "Passed"),
  planMembership: text("Состав плана", "Plan membership"),
  planTags: text("Теги плана ·", "Plan tags ·"),
  preReleaseRegression: text("Регресс перед релизом", "Pre-release regression"),
  problems: text("Проблемных", "Problems"),
  problemsLowercase: text("проблемные", "problems"),
  refineFilterMatchNoMore: text(
    "Уточните фильтр до 10 000 кейсов.",
    "Refine the filter to match no more than 10,000 test cases."
  ),
  refreshTestRuns: text("Обновить прогоны", "Refresh test runs"),
  release24: text("Релиз 2.4", "Release 2.4"),
  removeCondition: text("Удалить условие", "Remove condition"),
  renamingPlanWillPreserveTest: text(
    "При переименовании состав плана сохранится.",
    "Renaming the plan will preserve its test cases."
  ),
  resultCount: text("Число результатов", "Result count"),
  resume: text("Возобновить", "Resume"),
  resumeTestRun: text("Возобновить прогон", "Resume test run"),
  resumeTestRunChangeResults: text(
    ". Для изменения результатов можно будет возобновить прогон.",
    ". You can resume the test run to change the results."
  ),
  retest: text("На ретест", "Retest"),
  retestAction: text("Перепроверить", "Retest"),
  retry: text("Повтор ·", "Retry ·"),
  retryFailedBlockedTestCases: text(
    "Повторить проваленные и заблокированные кейсы, а также назначенные на перепроверку",
    "Retry failed and blocked test cases and those marked for retest"
  ),
  retryProblems: text("Повторить проблемные (", "Retry problems ("),
  saveConditionsFutureTestRuns: text(
    "Сохраните условия для повторных прогонов или выберите конкретные кейсы.",
    "Save conditions for future test runs or select specific test cases."
  ),
  savePlan: text("Сохранить план", "Save plan"),
  search: text("Поиск", "Search"),
  searchByName: text("Поиск по названию", "Search by name"),
  searchTestRun: text("Поиск по прогону", "Search test run"),
  searchWithinSelection: text("Поиск внутри выборки", "Search within selection"),
  selectAll: text("Выбрать все", "Select all"),
  selectByConditions: text("Подобрать по условиям", "Select by conditions"),
  selected: text("Выбрано", "Selected"),
  selectedTestCaseIdsWill: text(
    "Сохранятся ID отмеченных кейсов. Новые совпадения автоматически не добавятся.",
    "The selected test case IDs will be saved. New matches will not be added automatically."
  ),
  selectedTestRunsSummary: text("Итоги выбранных прогонов", "Selected test runs summary"),
  selectionCriteria: text("Условия отбора", "Selection criteria"),
  showMore: text("Показать ещё ·", "Show more ·"),
  singleCaseSource: text("Источник кейса", "Test case source"),
  stateBeforeHistoryTrackingBegan: text(
    "Состояние до начала ведения истории",
    "State before history tracking began"
  ),
  stepResults: text("Результаты шагов (", "Step results ("),
  tags: text("Теги ·", "Tags ·"),
  testCaseFilter: text("Фильтр тест-кейсов", "Test case filter"),
  testCaseIdComment: text("Кейс, ID, комментарий", "Test case, ID, comment"),
  testCaseSource: text("Источник кейсов", "Test case source"),
  testComment: text("Комментарий к проверке", "Test comment"),
  testRun: text("прогон", "test run"),
  testRunMilestone: text("Майлстоун прогона", "Test run milestone"),
  testRunMilestoneLabel: text("Майлстоун прогона ·", "Test run milestone ·"),
  testRunNotFound: text("Прогон не найден", "Test run not found"),
  testRunSections: text("Разделы тест-ранов", "Test run sections"),
  testRunSummary: text("Итоги прогона", "Test run summary"),
  testRuns: text("Прогоны (", "Test runs ("),
  testrailStatus: text("Статус TestRail", "TestRail status"),
  theyWillBeExcludedFrom: text(
    ". Они не войдут в результаты прогона.",
    ". They will be excluded from the test run results."
  ),
  thqlQueriesAreLimited4: text(
    "Лимит THQL — 4 000 символов",
    "THQL queries are limited to 4,000 characters"
  ),
  unavailableOrArchived: text("Недоступно или в архиве ·", "Unavailable or archived ·"),
  unsavedComments: text("Несохранённых комментариев —", "Unsaved comments —"),
  untested: text("Без проверки", "Untested"),
  untestedCount: text("Осталось без проверки ·", "Untested ·"),
  untestedStatus: text("Не проверен", "Untested"),
  verdict: text("Результат проверки", "Verdict"),
  verdictPrefix: text("Итог ·", "Verdict ·"),
  withProblems: text("С проблемами", "With problems"),
  youCannotCreateNewTest: text(
    "Для завершённого майлстоуна нельзя создавать новые прогоны.",
    "You cannot create new test runs for a completed milestone."
  )
} as const;
