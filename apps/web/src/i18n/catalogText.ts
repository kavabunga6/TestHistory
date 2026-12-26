import { message, text } from "./language.js";

export const catalogText = {
  addTags: text("Добавить теги", "Add tags"),
  allFolders: text("Все папки", "All folders"),
  andAnother: text("и ещё", "and another"),
  backAutomatedTestCoverage: text("К покрытию АТ", "Back to automated test coverage"),
  backTestCaseList: text("К списку тест-кейсов", "Back to test case list"),
  backToTestRun: text("К прогону", "Back to test run"),
  bulkActions: text("Групповые действия", "Bulk actions"),
  changeFilterOrSearchQuery: text(
    "Измените фильтр или строку поиска.",
    "Change your filter or search query."
  ),
  changed: text("Изменено (", "Changed ("),
  changesCouldNotBeConfirmed: text(
    "Изменения не подтверждены. Проверьте кейс.",
    "Changes could not be confirmed. Check the test case."
  ),
  checkProjectLinkTestCase: text(
    "Проверьте проект и ссылку на кейс.",
    "Check the project and the link to the test case."
  ),
  clearPriority: text("Снять приоритет", "Clear priority"),
  createFirstTestCaseOr: text(
    "Создайте первый кейс или загрузите результаты автотестов.",
    "Create your first test case or upload automated test results."
  ),
  createFolder: text("Создать папку", "Create folder"),
  createTestCaseHereOr: text(
    "Создайте тест-кейс здесь или перенесите его из другой папки.",
    "Create a test case here or move one from another folder."
  ),
  createTestRunFromSelected: text(
    "Прогон по выбранным кейсам",
    "Create a test run from selected test cases"
  ),
  destinationFolder: text("Папка назначения", "Destination folder"),
  editTestCases: text("Изменить кейсы", "Edit test cases"),
  endOfPage: text("Конец страницы", "End of page"),
  errors: text("Ошибки (", "Errors ("),
  filterByConditions: text("Фильтр по условиям", "Filter by conditions"),
  finishing: text("Завершаем…", "Finishing…"),
  folderPath: text("Путь папки", "Folder path"),
  folders: text("Папки", "Folders"),
  forExamplePaymentsCards: text("Например, Оплата / Карты", "For example, Payments / Cards"),
  foundOf: message("Найдено {0} из {1}", "Found {0} of {1}"),
  foundOfTestCases: message("Найдено {0} из {1} тест-кейсов", "Found {0} of {1} test cases"),
  hideReport: text("Скрыть отчёт", "Hide report"),
  ifYouStopNowAny: text(
    "При остановке уже сохранённые изменения останутся в проекте.",
    "If you stop now, any changes already saved will remain in the project."
  ),
  latestResult: text("последний результат:", "latest result:"),
  latestResultPrefix: text("Последний результат —", "Latest result —"),
  leaveUnchanged: text("Не менять", "Leave unchanged"),
  listChangedRefreshCatalogMake: text(
    "Список изменился. Обновите каталог и повторите выбор.",
    "The list has changed. Refresh the catalog and make your selection again."
  ),
  loadingTestCase: text("Загружаем тест-кейс…", "Loading test case…"),
  loadingTestCases: text("Загружаем тест-кейсы…", "Loading test cases…"),
  manualTestCase: text("Ручной кейс", "Manual test case"),
  move: text("Перенести", "Move"),
  moveToArchive: text("Перенести в архив", "Move to archive"),
  moveToFolder: text("Перенести в папку", "Move to folder"),
  newFolder: text("Новая папка", "New folder"),
  nextTestCase: text("Следующий тест-кейс", "Next test case"),
  noAutomatedTestLaunches: text("без запусков АТ", "no automated test launches"),
  noFolder: text("Без папки", "No folder"),
  noTestCasesFolder: text("В папке нет кейсов", "No test cases in this folder"),
  openFolder: text("Открыть папку", "Open folder"),
  owner: message("{0}, {1}, владелец: {2}", "{0}, {1}, owner: {2}"),
  ownerPrefix: text("Владелец —", "Owner —"),
  previousTestCase: text("Предыдущий тест-кейс", "Previous test case"),
  priority: text("Приоритет —", "Priority —"),
  processed: text("Обработано", "Processed"),
  projectNoTestCasesYet: text("В проекте ещё нет кейсов.", "This project has no test cases yet."),
  readOnly: text("Только для чтения ·", "Read-only ·"),
  removeTags: text("Убрать теги", "Remove tags"),
  restoreTestCases: text("Восстановить кейсы", "Restore test cases"),
  searchInSelectedFolder: text("Поиск в выбранной папке", "Search in selected folder"),
  select: text("Выбрать", "Select"),
  selectAll: text("Выбрать все (", "Select all ("),
  selectAnotherFolderOrChange: text(
    "Выберите другую папку или измените вид списка.",
    "Select another folder or change the list view."
  ),
  selectExistingFolderOrEnter: text(
    "Выберите существующую папку или введите новый путь через /. Остальные свойства кейсов сохранятся.",
    "Select an existing folder or enter a new path using / as the separator. Other test case properties will stay the same."
  ),
  selectOrDeselectAllTest: text(
    "Выбрать или снять выбор на странице",
    "Select or deselect all test cases on this page"
  ),
  selectPage: text("Выбрать страницу", "Select page"),
  selectTestCaseHoldShift: text(
    "Выбрать кейс · Shift для диапазона",
    "Select test case · Hold Shift to select a range"
  ),
  selected: text("Выбрано (", "Selected ("),
  separateFolderLevelsFolderSaved: text(
    "Разделяйте уровни знаком /. Папка сохранится в проекте, когда вы создадите или перенесёте в неё первый кейс.",
    "Separate folder levels with /. The folder is saved to the project when you create or move the first test case into it."
  ),
  startOfPage: text("Начало страницы", "Start of page"),
  stopSelecting: text("Остановить выбор", "Stop selecting"),
  testCase: text("Тест-кейс", "Test case"),
  testCaseAutomatedTest: text("Кейс + АТ", "Test case + automated test"),
  testCaseAutomatedTests: message("Кейс + {0} АТ", "Test case + {0} automated tests"),
  testCaseCannotBeEdited: text(
    "Кейс недоступен для изменения.",
    "This test case cannot be edited."
  ),
  testCaseDetails: text("Детали тест-кейса", "Test case details"),
  testCaseFolders: text("Папки тест-кейсов", "Test case folders"),
  testCaseList: text("Список тест-кейсов", "Test case list"),
  testCaseStatusChangedCheck: text(
    "Статус кейса изменился. Проверьте его перед повтором.",
    "The test case status has changed. Check it before trying again."
  ),
  testCaseUnavailable: text("Тест-кейс недоступен", "Test case unavailable"),
  testCasesInProject: message("{0} тест-кейсов в проекте: {1}", "{0} test cases in project: {1}"),
  testCasesOnPage: text("Кейсы на текущей странице", "Test cases on this page"),
  testCasesProject: message("{0} {1} тест-кейсов в проекте", "{0} {1} test cases in the project"),
  testCasesYouCanRestore: text(
    "Здесь появятся тест-кейсы, которые можно восстановить.",
    "Test cases you can restore will appear here."
  ),
  theArchiveIsEmpty: text("Архив пуст", "The archive is empty"),
  theseTestCasesAreExcluded: text(
    ". Эти кейсы не выбраны.",
    ". These test cases are excluded from the selection."
  ),
  theseTestCasesWillNo: text(
    "Кейсы исчезнут из текущего каталога и новых прогонов. Их можно восстановить из архива.",
    "These test cases will no longer appear in the current catalog or in new test runs. You can restore them from the archive."
  ),
  theseTestCasesWillReturn: text(
    "Кейсы вернутся в каталог с прежними статусами.",
    "These test cases will return to the catalog with their previous statuses."
  ),
  thisPathAlreadyExists: text("Этот путь уже существует.", "This path already exists."),
  tryAnotherListView: text("Попробуйте другой вид списка.", "Try another list view."),
  unassign: text("Снять назначение", "Unassign"),
  unassigned: text("не назначен", "unassigned"),
  unchanged: text("Без изменений (", "Unchanged ("),
  unprocessed: text("· Не обработано (", "· Unprocessed ("),
  youCannotAddRemoveSame: text(
    "Один тег нельзя одновременно добавить и убрать.",
    "You cannot add and remove the same tag at the same time."
  )
} as const;
