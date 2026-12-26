import { text } from "./language.js";

export const analyzerText = {
  accountNoAvailableProjects: text(
    "У этой учётной записи нет доступных проектов.",
    "This account has no available projects."
  ),
  add: text("Добавить «", "Add «"),
  analysisComplete: text("Проверка завершена", "Analysis complete"),
  analysisExcludedRevisionHistoryAttachments: text(
    "История правок и вложения исключены из проверки.",
    "The analysis excluded revision history and attachments."
  ),
  analysisPreviewLeaveProjectData: text(
    "Анализ и предпросмотр не меняют данные проекта. Вложения кейсов скачиваются для сравнения. При постоянном хранении сервер сохраняет прогресс и журнал, а ключ API хранит в зашифрованном виде до завершения задания. После перезапуска сервера активные задания продолжатся автоматически, приостановленные останутся на паузе.",
    "Analysis and preview leave project data unchanged. Test case attachments are downloaded for comparison. With persistent storage, the server saves progress and logs, keeping the API key encrypted until the job finishes. After a server restart, active jobs resume automatically and paused jobs stay paused."
  ),
  analyze: text("Анализировать", "Analyze"),
  analyzingProject: text("Анализируем проект…", "Analyzing project…"),
  anotherOperationProgressWaitFinish: text(
    "Другая операция уже выполняется. Дождитесь её завершения.",
    "Another operation is in progress. Wait for it to finish."
  ),
  apiKey: text("Ключ API", "API key"),
  availableFileMetadataWasChecked: text(
    "Проверены доступные метаданные файлов, без скачивания содержимого.",
    "Available file metadata was checked without downloading file contents."
  ),
  bddScenario: text("Сценарий BDD", "BDD scenario"),
  checkHttpsUrlMakeSure: text(
    "Проверьте HTTPS-адрес и разрешение хоста в TESTHISTORY_OUTBOUND_HOST_ALLOWLIST.",
    "Check the HTTPS URL and make sure TESTHISTORY_OUTBOUND_HOST_ALLOWLIST includes the host."
  ),
  checkTestrailUsernameApiKey: text(
    "Проверьте логин, ключ API и права чтения в TestRail.",
    "Check your TestRail username, API key, and read permissions."
  ),
  checkbox: text("Флажок", "Checkbox"),
  checkingAccess: text("Проверяем доступ…", "Checking access…"),
  completed: text("· Завершён", "· Completed"),
  configurationGroups: text("Группы конфигураций", "Configuration groups"),
  connectTestrail: text("Подключить TestRail", "Connect TestRail"),
  couldntLoadTestrailFieldsClose: text(
    "Не удалось загрузить поля TestRail. Закройте справочник и откройте снова.",
    "Couldn’t load TestRail fields. Close the directory and reopen it."
  ),
  couldntLoadTestrailUsersClose: text(
    "Не удалось загрузить пользователей TestRail. Закройте справочник и откройте снова.",
    "Couldn’t load TestRail users. Close the directory and reopen it."
  ),
  couldntVerifyTheSource: text("Не удалось проверить источник.", "Couldn’t verify the source."),
  customStatuses: text("Пользовательские статусы", "Custom statuses"),
  dataIncompleteCountsIncludeOnly: text(
    "Данные неполные. Числа отражают только полученные записи.",
    "Data is incomplete. Counts include only the records retrieved."
  ),
  date: text("Дата", "Date"),
  default: text("По умолчанию —", "Default —"),
  deletedTestCases: text("Удалённые кейсы", "Deleted test cases"),
  deployment: text("Размещение", "Deployment"),
  disabled: text("Отключён", "Disabled"),
  dropdown: text("Список", "Dropdown"),
  encryptionSavedConnectionDetailsIsnt: text(
    "На сервере TestHistory не настроено шифрование подключений. Попросите администратора задать TESTHISTORY_INTEGRATION_MASTER_KEY длиной не менее 32 случайных символов и повторите попытку.",
    "Encryption for saved connection details isn’t configured on the TestHistory server. Ask your administrator to set TESTHISTORY_INTEGRATION_MASTER_KEY to at least 32 random characters and try again."
  ),
  enterHttpsProjectUrlOn: text(
    "Укажите HTTPS-адрес проекта на testrail.io, testrail.com или testrail.net без параметров.",
    "Enter an HTTPS project URL on testrail.io, testrail.com, or testrail.net without query parameters."
  ),
  enterUrlSameTestrailInstance: text(
    "Введите адрес той же установки TestRail, логин и ключ API, затем повторите действие для проекта #",
    "Enter the URL of the same TestRail instance, your username, and your API key, then try again for project #"
  ),
  fetchProjects: text("Получить проекты", "Fetch projects"),
  fieldsSpecializedDataTypes: text(
    "Поля со специальным типом данных",
    "Fields with specialized data types"
  ),
  groupsMoreThan200Configurations: text(
    "Группы с более чем 200 конфигурациями",
    "Groups with more than 200 configurations"
  ),
  importPreview: text("Предпросмотр импорта", "Import preview"),
  inTheTestCase: text("В кейсе —", "In the test case —"),
  includeRevisionHistoryAttachmentsAnalysis: text(
    "Проверить также историю правок и вложения при анализе. Это займёт больше времени.",
    "Include revision history and attachments in the analysis. This will take longer."
  ),
  integer: text("Целое число", "Integer"),
  loadingDirectory: text("Загружаем справочник…", "Loading directory…"),
  makeSureYouveSelectedSame: text(
    "Проверьте, что выбрана та же установка TestRail и нет другого запущенного задания.",
    "Make sure you’ve selected the same TestRail instance and no other job is running."
  ),
  multiSelect: text("Множественный выбор", "Multi-select"),
  nestedMilestones: text("Вложенные майлстоуны", "Nested milestones"),
  noMatches: text("Совпадений нет.", "No matches."),
  noResponseFromTestrailApi: text(
    "Нет ответа от API TestRail. Проверьте адрес, сертификат и доступ к API.",
    "No response from the TestRail API. Check the URL, certificate, and API access."
  ),
  noTestrailFieldsAvailableCheck: text(
    "Нет доступных полей TestRail. Проверьте импорт в настройках проекта.",
    "No TestRail fields available. Check the import in project settings."
  ),
  noTestrailUsersHaveBeen: text(
    "Пользователи TestRail ещё не импортированы.",
    "No TestRail users have been imported yet."
  ),
  noUsersFound: text("Пользователи не найдены.", "No users found."),
  options: text("Варианты —", "Options —"),
  partialReport: text("Частичный отчёт", "Partial report"),
  plans: text("Планы", "Plans"),
  project: text("Проект #", "Project #"),
  projectAndMigrationScope: text("Проект и состав переноса", "Project and migration scope"),
  projectExceedsPreviewMemoryLimit: text(
    "Проект превышает лимит памяти предпросмотра. Выберите меньше разделов.",
    "This project exceeds the preview memory limit. Select fewer sections."
  ),
  projectFields: text("Поля проекта (", "Project fields ("),
  recordsUnknownStatus: text("Записи с неизвестным статусом", "Records with an unknown status"),
  recordsWithoutAVerdict: text("Записи без оценки", "Records without a verdict"),
  recordsWithoutAccessibleTest: text(
    "Записи без доступной проверки",
    "Records without an accessible test"
  ),
  repeatVerdicts: text("Повторные оценки", "Repeat verdicts"),
  requestsToTestrail: text("Запросы к TestRail (", "Requests to TestRail ("),
  requiredInTestrail: text("· Обязательное в TestRail", "· Required in TestRail"),
  reviewBeforeMigration: text("Требуют проверки перед переносом", "Review before migration"),
  scenariosMoreThan500Steps: text(
    "Сценарии длиннее 500 шагов",
    "Scenarios with more than 500 steps"
  ),
  searchByFieldNameOr: text("Поиск по названию или ID поля", "Search by field name or ID"),
  searchByNameEmailOr: text(
    "Поиск по имени, почте или ID пользователя TestRail",
    "Search by name, email, or TestRail user ID"
  ),
  sizeInBytes: text("Объём в байтах", "Size in bytes"),
  standaloneTestRuns: text("Вне планов", "Standalone test runs"),
  statusesAndVerdictCounts: text("Статусы и число оценок (", "Statuses and verdict counts ("),
  string: text("Строка", "String"),
  templates: text("Шаблоны — #", "Templates — #"),
  testCaseChanges: text("Изменения кейсов", "Test case changes"),
  testCaseFilesLargerThan: text("Файлы кейсов больше 5 МиБ", "Test case files larger than 5 MiB"),
  testCasesMoreThan100: text(
    "Кейсы с более чем 100 полями",
    "Test cases with more than 100 fields"
  ),
  testCasesSharedStepGroups: text(
    "Кейсы с общими блоками шагов",
    "Test cases with shared step groups"
  ),
  testResultFilesLargerThan: text(
    "Файлы проверок больше 2 МиБ",
    "Test result files larger than 2 MiB"
  ),
  testRunsMoreThan10: text(
    "Прогоны свыше 10 000 проверок",
    "Test runs with more than 10,000 tests"
  ),
  testrailAnalysisAndImport: text("Анализ и импорт TestRail", "TestRail analysis and import"),
  testrailConnection: text("Подключение к TestRail", "TestRail connection"),
  testrailFieldDirectory: text("Справочник полей TestRail", "TestRail field directory"),
  testrailProject: text("Проект TestRail", "TestRail project"),
  testrailReport: text("Отчёт TestRail", "TestRail report"),
  testrailServerAddHostTesthistory: text(
    "Для Server разрешите хост в переменной TESTHISTORY_OUTBOUND_HOST_ALLOWLIST на сервере TestHistory. Укажите адрес установки без index.php.",
    "For TestRail Server, add the host to TESTHISTORY_OUTBOUND_HOST_ALLOWLIST on the TestHistory server. Enter the instance URL without index.php."
  ),
  testrailUrl: text("Адрес TestRail", "TestRail URL"),
  testrailUserDirectory: text("Справочник пользователей TestRail", "TestRail user directory"),
  testrailsRequestRateLimitWas: text(
    "TestRail ограничил частоту запросов. Повторите проверку позже.",
    "TestRail’s request rate limit was reached. Try again later."
  ),
  tests: text("Проверки", "Tests"),
  testsWithoutAccessibleTestCase: text(
    "Проверки без доступного кейса",
    "Tests without an accessible test case"
  ),
  theseRecordsPreserveAuthorshipProject: text(
    "Эти записи сохраняют авторство в истории проекта. Они не дают доступа к TestHistory.",
    "These records preserve authorship in the project history. They don’t grant access to TestHistory."
  ),
  type: text("· тип", "· type"),
  typeNumber: text("Тип #", "Type #"),
  updatingJob: text("Обновляем задание…", "Updating job…")
} as const;
