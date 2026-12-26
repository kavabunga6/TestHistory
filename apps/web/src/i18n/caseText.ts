import { message, text } from "./language.js";

export const caseText = {
  action: text("· Действие", "· Action"),
  after: text("Стало", "After"),
  afterFirstEditYouCan: text(
    "После первой правки здесь можно будет сравнить исходную и новую версии кейса.",
    "After your first edit, you can compare the original and revised test case here."
  ),
  allAttempts: text("Все попытки", "All attempts"),
  allAutomatedTests: text("Все автотесты", "All automated tests"),
  allureIdMapping: text("Сопоставление Allure-идентификаторов", "Allure ID mapping"),
  archived: text("Архивный", "Archived"),
  archiving: text("Архивирование", "Archived"),
  attempt: text("· попытка", "· attempt"),
  attemptsLatestLaunch: text("Попытки последнего запуска", "Attempts in the latest launch"),
  automatedTest: text("Автотест:", "Automated test:"),
  automatedTestCoverageArchive: text(
    "Покрытие автотестами и архив",
    "Automated test coverage and archive"
  ),
  automatedTestCurrentlyUnavailable: message(
    "Автотест {0} сейчас недоступен.",
    "Automated test {0} is currently unavailable."
  ),
  automatedTestIdAlreadyUse: text(
    "Этот ID автотеста уже используется в другом проекте",
    "This automated test ID is already in use in another project"
  ),
  automatedTestNoLaunchesYet: text(
    "У этого автотеста ещё нет запусков.",
    "This automated test has no launches yet."
  ),
  b: text("Б) ·", "B) ·"),
  before: text("Было", "Before"),
  cannotCheckWhetherLatestResult: text(
    "Не удалось проверить карантин последнего результата",
    "Could not check whether the latest result is in quarantine"
  ),
  cannotLoadRevisions: text("Не удалось загрузить версии.", "Could not load revisions."),
  canonicalTestCase: text("Канонический кейс", "Canonical test case"),
  changeLink: text("Изменить привязку", "Change link"),
  changedFields: text("Изменено полей —", "Changed fields —"),
  closeQuickEntry: text("Закрыть быстрый ввод", "Close quick entry"),
  compareRevisionsAfterNextEdit: text(
    ". Сравнение станет доступно после следующей правки.",
    ". You can compare revisions after the next edit."
  ),
  confidence: text("Уверенность", "Confidence"),
  copySteps: text("Копировать шаги", "Copy steps"),
  createDraft: text("Создать черновик", "Create draft"),
  createTestCase: text("Создать тест-кейс", "Create test case"),
  created: text("Создание", "Created"),
  createdDraft: text("Создан черновик «", "Created draft «"),
  customFields: text("Кастомные поля", "Custom fields"),
  defectHistory: text("История дефектов", "Defect history"),
  defectsAndIssues: text("Дефекты и задачи", "Defects and issues"),
  deleted: text("Удален", "Deleted"),
  deprecated: text("Устарел", "Deprecated"),
  draftName: text("Название черновика", "Draft name"),
  enterOpenShiftEnterAdd: text(
    "Enter — открыть, Shift + Enter — добавить ещё",
    "Enter to open, Shift + Enter to add another"
  ),
  entryNoLinkSpecificLaunch: text(
    "Для этой записи нет ссылки на конкретный результат запуска",
    "This entry has no link to a specific launch result"
  ),
  excluded: text("исключен", "excluded"),
  expandScenario: text("Развернуть сценарий", "Expand scenario"),
  expandStep: text("Раскрыть шаг", "Expand step"),
  expectedResult: text("· Ожидание", "· Expected result"),
  failedBrokenTestsOnly: text("Только ошибки и сбои", "Failed and broken tests only"),
  field: text("Поле ·", "Field ·"),
  finalResultsByLaunchParameter: text(
    "Итоговые результаты по запускам и наборам параметров.",
    "Final results by launch and parameter set."
  ),
  fullName: text("Полное имя", "Full name"),
  goToStep: text("К шагу", "Go to step"),
  hideProperties: text("Скрыть свойства", "Hide properties"),
  historyComparison: text("Сравнение истории", "History comparison"),
  historyId: text("Идентификатор истории", "History ID"),
  historyMerged: text("История объединена", "History merged"),
  historySplit: text("История разделена", "History split"),
  identityCorrected: text("Идентичность исправлена", "Identity corrected"),
  identityHistory: text("История идентичности", "Identity history"),
  identityStatus: text("Состояние идентичности", "Identity status"),
  inReview: text("На проверке", "In review"),
  latestResult: message("Последний результат: {0}", "Latest result: {0}"),
  latestResultInQuarantine: text("Последний результат в карантине", "Latest result in quarantine"),
  latestResultNotQuarantine: text(
    "Последний результат не в карантине",
    "Latest result is not in quarantine"
  ),
  launchResultsWillAppearHere: text(
    "После привязки здесь появятся результаты запусков.",
    "Launch results will appear here once you link an automated test."
  ),
  linkAutomatedTest: text("Связать с автотестом", "Link automated test"),
  linkedAutomatedTests: text("Связанные АТ", "Linked automated tests"),
  loadingRevisions: text("Загружаем версии…", "Loading revisions…"),
  modified: text("Изменено", "Modified"),
  moveTestCaseArchive: text("Переместить тест-кейс в архив?", "Move test case to archive?"),
  noAutomatedTestLinked: text("Автотест не привязан.", "No automated test linked."),
  noDefectsAreLinkedTest: text(
    "Дефекты не связаны с тест-кейсом.",
    "No defects are linked to this test case."
  ),
  noDescription: text("Нет описания", "No description"),
  noFailedOrBrokenTests: text("Ошибок и сбоев нет.", "No failed or broken tests."),
  noFieldsOrLinksSpecified: text("Поля и связи не указаны", "No fields or links specified"),
  noStepsAddedYet: text("Шаги пока не добавлены.", "No steps added yet."),
  openAttempt: message("Открыть попытку {0}", "Open attempt {0}"),
  openResultFor: message("Открыть результат {0}: {1}", "Open result for {0}: {1}"),
  openResultFromHistory: message(
    "Открыть результат из истории «{0}»",
    "Open the result for “{0}” from history"
  ),
  openResultFromLoadedHistory: message(
    "Открыть результат из загруженной истории: {0}",
    "Open result from loaded history: {0}"
  ),
  openingEditor: text("Открываем редактор…", "Opening editor…"),
  originalRevision: text("Исходная версия", "Original revision"),
  pressCtrlCOrC: text(
    "Скопируйте выделенный текст через Ctrl + C или ⌘ + C",
    "Press Ctrl + C or ⌘ + C to copy the selected text"
  ),
  previousHistoryIds: text("Предыдущие идентификаторы истории", "Previous history IDs"),
  primaryAutomatedTest: text("Основной АТ", "Primary automated test"),
  quickAddByName: text("Быстро добавить по названию", "Quick add by name"),
  reasonWillBeLoadedFrom: text(
    "Причина будет загружена из политики карантина.",
    "The reason will be loaded from the quarantine policy."
  ),
  recentResultsFromOldestNewest: message(
    "Последние результаты от раннего к новому: {0}",
    "Recent results from oldest to newest: {0}"
  ),
  relatedTestCases: text("Связанные тест-кейсы", "Related test cases"),
  relationships: text("Связи", "Relationships"),
  removeFromListOptionRestore: text(
    "Убрать из списка с возможностью восстановления",
    "Remove from the list with the option to restore later"
  ),
  removedFromActiveLinks: text("· удален из активных связей", "· removed from active links"),
  restoreTestCase: text("Восстановить тест-кейс?", "Restore test case?"),
  restored: text("Восстановление", "Restored"),
  resultHistory: text("История результатов (", "Result history ("),
  resultIncludedNoSteps: text("Шаги не переданы в результате.", "The result included no steps."),
  revisionHistory: text("История изменений", "Revision history"),
  revisionsAreIdentical: text("Версии совпадают", "Revisions are identical"),
  scenarioFromTestResult: text("Сценарий из тестового результата", "Scenario from test result"),
  selectedTestCaseDetails: text("Детали выбранного тест-кейса", "Selected test case details"),
  showAllFields: text("Показать все поля", "Show all fields"),
  showMoreRemaining: text("Показать ещё · осталось", "Show more · remaining"),
  showProperties: text("Показать свойства", "Show properties"),
  showingAllAttemptsIncludingRetries: text(
    "Показаны все попытки, включая перезапуски.",
    "Showing all attempts, including retries."
  ),
  step: text("Шаг", "Step"),
  stepWithValue: message("Шаг {0}: {1}", "Step {0}: {1}"),
  steps: text("· Шаги", "· Steps"),
  stepsCopied: text("Шаги скопированы", "Steps copied"),
  swapRevisions: text("Поменять версии местами", "Swap revisions"),
  system: text("Система", "System"),
  testCaseDetails: text("Основные данные тест-кейса", "Test case details"),
  testCaseNoAutomatedTest: text(
    "У этого тест-кейса ещё нет запусков АТ.",
    "This test case has no automated test launches yet."
  ),
  testCaseStatus: message("Состояние кейса: {0}", "Test case status: {0}"),
  testCaseSteps: text("Шаги тест-кейса", "Test case steps"),
  testCaseTabs: text("Вкладки тест-кейса", "Test case tabs"),
  testrailSharedStep: text("Общий шаг TestRail #", "TestRail shared step #"),
  testrailTemplate: text("Шаблон TestRail #", "TestRail template #"),
  thereWereNoRetriesLatest: text(
    "В последнем запуске перезапусков не было.",
    "There were no retries in the latest launch."
  ),
  theseAttemptsAreFromLatest: text(
    "Попытки относятся только к последнему запуску. Итоговой считается последняя попытка.",
    "These attempts are from the latest launch only. The last attempt determines the final result."
  ),
  uncertainMatch: text("Сомнительное совпадение", "Uncertain match"),
  valueHidden: text("значение скрыто", "value hidden"),
  willDisappearFromMainList: text(
    "исчезнет из основного списка. Сценарий, связи и результаты запусков сохранятся. Восстановить кейс можно в разделе «Архив».",
    "will disappear from the main list. Its scenario, links, and launch results will be preserved. You can restore the test case from the archive."
  ),
  willReturnListStatus: message(
    "вернётся в список со статусом «{0}».",
    "will return to the list with the status «{0}»."
  )
} as const;
