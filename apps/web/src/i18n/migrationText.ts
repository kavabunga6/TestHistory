import { text } from "./language.js";

export const migrationText = {
  allProjectDataAlreadyBeen: text(
    "Все данные проекта уже перенесены.",
    "All project data has already been imported."
  ),
  allSelectedDataAlreadyBeen: text(
    "Все выбранные данные уже перенесены.",
    "All selected data has already been imported."
  ),
  batches: text("Пакеты (", "Batches ("),
  checkConnectionSettingsDataYou: text(
    "Проверьте параметры подключения и выбранные данные.",
    "Check the connection settings and the data you selected."
  ),
  checkUsernameApiKeyAccess: text(
    "Проверьте логин, ключ API и доступ к проекту TestRail.",
    "Check your username, API key, and access to the TestRail project."
  ),
  closeTabPersistentStorageJob: text(
    ". Можно закрыть вкладку. При постоянном хранении задание продолжится автоматически после перезапуска сервера.",
    ". You can close this tab. With persistent storage, the job resumes automatically after a server restart."
  ),
  completed: text("Завершено", "Completed"),
  completedWithWarnings: text("Завершён с замечаниями", "Completed with warnings"),
  conflicts: text("Конфликтов (", "Conflicts ("),
  conflictsLabel: text("Конфликты (", "Conflicts ("),
  couldntDownloadJsonFileCheck: text(
    "Не удалось скачать JSON. Проверьте разрешения браузера.",
    "Couldn’t download the JSON file. Check your browser permissions."
  ),
  couldntRetrieveOrProcessTestrail: text(
    "Не удалось получить или обработать ответ TestRail.",
    "Couldn’t retrieve or process the TestRail response."
  ),
  data: text("Данные", "Data"),
  dataToImport: text("Данные для импорта", "Data to import"),
  detailsAvailableLog: text("В журнале есть подробности (", "Details available in the log ("),
  errors: text("Ошибок (", "Errors ("),
  fieldsTemplatesSharedStepsTest: text(
    "Поля, шаблоны, общие шаги и прогоны смогут связаться только с уже перенесёнными кейсами этого проекта.",
    "Fields, templates, shared steps, and test runs can only link to test cases already imported from this project."
  ),
  hasWarnings: text("Есть замечания", "Has warnings"),
  import: text("Импорт", "Import"),
  importProject: text("Импортировать проект", "Import project"),
  incomplete: text("Не завершён", "Incomplete"),
  interrupted: text("Прерван", "Interrupted"),
  interruptedStatus: text("Прервано", "Interrupted"),
  jobLog: text("Журнал задания (", "Job log ("),
  lastRequestWasntConfirmedCheck: text(
    "Последний запрос остался без подтверждения. Сверьте результат в предпросмотре.",
    "The last request wasn’t confirmed. Check the result in the preview."
  ),
  lastThreeAttemptsBrowserCurrent: text(
    "Последние три попытки в этом браузере для текущего проекта и пользователя. Время указано по местному часовому поясу.",
    "The last three attempts in this browser for the current project and user. Times are shown in your local time zone."
  ),
  legacyBrowserLog: text("Прежний журнал в браузере ·", "Legacy browser log ·"),
  limitPerAttempt: text("). Лимит на попытку (", "). Limit per attempt ("),
  linkedToMilestones: text("Связано с майлстоунами", "Linked to milestones"),
  logNoDetailsAboutErrors: text(
    "В журнале нет подробностей об ошибках этого этапа.",
    "The log has no details about errors at this stage."
  ),
  logNoDetailsAboutWarnings: text(
    "В журнале нет подробностей о замечаниях этого этапа.",
    "The log has no details about warnings at this stage."
  ),
  makeSureYoureSignedTesthistory: text(
    "Проверьте вход в TestHistory и права на импорт.",
    "Make sure you’re signed in to TestHistory and have permission to import."
  ),
  makeSureYouveSelectedSame: text(
    "Проверьте, что выбрана та же установка TestRail. Подготовка повтора отметит незавершённые разделы, разделы с замечаниями и зависимые данные. Перед импортом проверьте предпросмотр.",
    "Make sure you’ve selected the same TestRail instance. Preparing a retry selects incomplete sections, sections with warnings, and dependent data. Review the preview before importing."
  ),
  migrationProgress: text("Ход переноса", "Migration progress"),
  missingTestCase: text("Нет кейса (", "Missing test case ("),
  newPreviewWillCheckAll: text(
    "Повторная проверка охватит все выбранные разделы и связи между ними.",
    "The new preview will check all selected sections and the links between them."
  ),
  noConfirmationFromServerCheck: text(
    "Нет подтверждения от сервера. Проверьте соединение и повторите предпросмотр.",
    "No confirmation from the server. Check your connection and generate a new preview."
  ),
  notStarted: text("Не начато", "Not started"),
  onceYouConfirmTesthistoryWill: text(
    "После подтверждения TestHistory повторно прочитает источник и перенесёт выбранные данные в текущий проект. Локальные правки сохранятся.",
    "Once you confirm, TestHistory will read the source again and import the selected data into the current project. Your local changes will be preserved."
  ),
  onlyDataFromBatchesReceived: text(
    "». Показаны данные полученных пакетов.",
    "». Only data from the batches received is shown."
  ),
  pause: text("Приостановить", "Pause"),
  paused: text("На паузе", "Paused"),
  pausing: text("Приостанавливаем…", "Pausing…"),
  plans: text("— планов", "— plans"),
  prepareRetry: text("Подготовить повтор", "Prepare retry"),
  processed: text(") · Обработано (", ") · Processed ("),
  processedLabel: text("Обработано (", "Processed ("),
  processedSuffix: text("· Обработано (", "· Processed ("),
  projectDataSummary: text("Сводка по данным проекта", "Project data summary"),
  projectImport: text("Импорт проекта", "Project import"),
  projectImportPreview: text("Предпросмотр импорта проекта", "Project import preview"),
  projectImportResults: text("Результаты импорта проекта", "Project import results"),
  refreshListCheckStatusJobs: text(
    "Обновите список, чтобы проверить состояние заданий на сервере.",
    "Refresh the list to check the status of jobs on the server."
  ),
  resultAttachmentsWillOnlyBe: text(
    "Вложения результатов будут добавлены только к ранее перенесённым прогонам и результатам этого проекта.",
    "Result attachments will only be added to test runs and results already imported from this project."
  ),
  resumeImport: text("Продолжить импорт", "Resume import"),
  resumePreview: text("Продолжить проверку", "Resume preview"),
  resumeReenterConnectionDetailsSame: text(
    "Для продолжения заново введите данные той же установки TestRail.",
    "To resume, reenter the connection details for the same TestRail instance."
  ),
  retryConnectSameInstanceSelect: text(
    "Для повтора подключитесь к той же установке и выберите проект TestRail #",
    "To retry, connect to the same instance and select TestRail project #"
  ),
  retryImport: text("Повторить импорт", "Retry import"),
  retryPreview: text("Повторить проверку", "Retry preview"),
  retryStageAllSubsequentSelected: text(
    "Повторить этот и следующие выбранные этапы",
    "Retry this stage and all subsequent selected stages"
  ),
  retryWillStartSelectedStage: text(
    "Повтор начнётся с выбранного этапа и затронет следующие отмеченные разделы. Уже перенесённые записи не дублируются.",
    "The retry will start at the selected stage and include all subsequent selected sections. Previously imported records won’t be duplicated."
  ),
  revisionHistoryAdditionalFilesWill: text(
    "История правок и дополнительные файлы появятся в архиве TestRail. Для привязки данных выберите кейсы и прогоны или импортируйте их заранее.",
    "Revision history and additional files will appear in the TestRail archive. To link the data, select test cases and test runs or import them first."
  ),
  selectAll: text("Выбрать всё", "Select all"),
  selectJob: text("Выбрать задание", "Select job"),
  selectLeastOneSectionImport: text(
    "Выберите хотя бы один раздел для импорта.",
    "Select at least one section to import."
  ),
  serverJobs: text("Серверные задания", "Server jobs"),
  serverReturnsUp100Warnings: text(
    "Сервер возвращает до 100 замечаний на пакет. Перечень может быть неполным.",
    "The server returns up to 100 warnings per batch. This list may be incomplete."
  ),
  serverWillResumeFromFirst: text(
    "Сервер начнёт с первого неподтверждённого пакета. Уже сохранённые записи не дублируются.",
    "The server will resume from the first unconfirmed batch. Previously saved records won’t be duplicated."
  ),
  sessionWasInterruptedOrAnother: text(
    "Сеанс прерван или уже идёт другой импорт. Повторите предпросмотр.",
    "The session was interrupted or another import is in progress. Generate a new preview."
  ),
  showLog: text("Показать журнал", "Show log"),
  skipped: text("Пропущено (", "Skipped ("),
  someRecordsAreMissingFrom: text(
    "В журнал и JSON вошли не все записи. Пропущено (",
    "Some records are missing from the log and JSON file. Omitted ("
  ),
  stage: text("Этап", "Stage"),
  stopped: text("Остановлен", "Stopped"),
  stoppedAtStage: text("Остановлено на этапе «", "Stopped at stage «"),
  stoppedByUserPreviouslySaved: text(
    "Остановлено пользователем. Уже записанные данные сохранены.",
    "Stopped by a user. Previously saved data was retained."
  ),
  testCaseAttachments: text("). Вложения кейсов (", "). Test case attachments ("),
  testCaseLinksLibraryItems: text(
    "Связи кейсов с библиотекой и полями",
    "Test case links to library items and fields"
  ),
  testRuns: text(", прогонов", ", test runs"),
  testrailJobs: text("Задания TestRail", "TestRail jobs"),
  testrailProject: text("Проект TestRail #", "TestRail project #"),
  testrailsRequestLimitWasReached: text(
    "Достигнут лимит запросов TestRail. Повторите попытку позже.",
    "TestRail’s request limit was reached. Try again later."
  ),
  toLinkToMilestones: text("Связать с майлстоунами", "To link to milestones"),
  unlinked: text("Без связи (", "Unlinked ("),
  usersWillAppearDirectoryWithout: text(
    "Пользователи появятся в справочнике без права входа.",
    "Users will appear in the directory without sign-in access."
  ),
  warningCount: text("Замечания (", "Warnings ("),
  warnings: text("Замечания", "Warnings"),
  warningsOmitted: text("Пропущено замечаний (", "Warnings omitted (")
} as const;
