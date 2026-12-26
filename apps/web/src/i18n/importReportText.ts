import { text } from "./language.js";

export const importReportText = {
  addUp10AttachmentsLimit: text(
    "Допускается до 10 вложений, не более 5 МиБ на файл и 10 МиБ суммарно.",
    "You can add up to 10 attachments, with a limit of 5 MiB per file and 10 MiB in total."
  ),
  attachmentAlreadyLinkedAnotherRecord: text(
    "Вложение уже связано с другой записью.",
    "This attachment is already linked to another record."
  ),
  attachmentSizeDiffersFromReported: text(
    "Размер вложения не совпадает с заявленным или превышает 5 МиБ.",
    "The attachment size differs from the reported size or exceeds 5 MiB."
  ),
  attachmentSizeDiffersFromReportedLabel: text(
    "Размер вложения не совпадает с заявленным или превышает 2 МиБ.",
    "The attachment size differs from the reported size or exceeds 2 MiB."
  ),
  batch: text("Пакет", "Batch"),
  checkConfigurationsTestrail: text(
    "Проверьте конфигурации в TestRail.",
    "Check the configurations in TestRail."
  ),
  checkConnectionTestrailApi: text(
    "Проверьте подключение к API TestRail.",
    "Check the connection to the TestRail API."
  ),
  checkContentsDetailsTestPlan: text(
    "Проверьте состав и данные тест-плана.",
    "Check the contents and details of the test plan."
  ),
  checkFieldSettingsTestrail: text(
    "Проверьте настройки поля в TestRail.",
    "Check the field settings in TestRail."
  ),
  checkFieldValueTestrail: text(
    "Проверьте значение поля в TestRail.",
    "Check the field value in TestRail."
  ),
  checkFormatTestrailResponse: text(
    "Проверьте формат ответа TestRail.",
    "Check the format of the TestRail response."
  ),
  checkMilestoneDetailsHierarchyTestrail: text(
    "Проверьте данные и вложенность майлстоунов в TestRail.",
    "Check the milestone details and hierarchy in TestRail."
  ),
  checkResultDetailsTestrail: text(
    "Проверьте данные результата в TestRail.",
    "Check the result details in TestRail."
  ),
  checkScenarioStepsAreFilled: text(
    "Проверьте заполнение шагов сценария.",
    "Check that the scenario steps are filled in correctly."
  ),
  checkSectionNamesHierarchy: text(
    "Проверьте названия и структуру разделов.",
    "Check the section names and hierarchy."
  ),
  checkSharedStepTestrail: text(
    "Проверьте общий шаг в TestRail.",
    "Check the shared step in TestRail."
  ),
  checkSuiteSettingsTestrail: text(
    "Проверьте настройки набора в TestRail.",
    "Check the suite settings in TestRail."
  ),
  checkTemplateTestrail: text("Проверьте шаблон в TestRail.", "Check the template in TestRail."),
  checkTestCaseFieldsTestrail: text(
    "Проверьте поля кейса в TestRail.",
    "Check the test case fields in TestRail."
  ),
  checkTestrailUsernameApiKey: text(
    "Проверьте логин и ключ API в TestRail.",
    "Check your TestRail username and API key."
  ),
  checkTestsOtherDetailsTest: text(
    "Проверьте состав и данные прогона.",
    "Check the tests and other details in the test run."
  ),
  checkTheAttachmentDetails: text("Проверьте данные вложения.", "Check the attachment details."),
  checkUserDetailsTestrail: text(
    "Проверьте данные пользователя в TestRail.",
    "Check the user details in TestRail."
  ),
  configurationGroup: text("Конфигурации #", "Configuration group #"),
  conflicts: text("Конфликты", "Conflicts"),
  contentsTestrailProjectHaveChanged: text(
    "Состав проекта в TestRail изменился. Запустите новый предпросмотр.",
    "The contents of the TestRail project have changed. Generate a new preview."
  ),
  couldntDecryptOrVerifySaved: text(
    "Не удалось расшифровать или проверить сохранённые данные подключения к TestRail.",
    "Couldn’t decrypt or verify the saved TestRail connection details."
  ),
  couldntDetermineExactlyWhereShared: text(
    "Не удалось однозначно определить место общего шага в сценарии.",
    "Couldn’t determine exactly where the shared step belongs in the scenario."
  ),
  couldntDetermineWhichResultAttachment: text(
    "Не удалось однозначно определить результат для вложения.",
    "Couldn’t determine which result this attachment belongs to."
  ),
  couldntExpandSharedStep: text(
    "Не удалось раскрыть общий шаг.",
    "Couldn’t expand the shared step."
  ),
  couldntParseTestCaseRevision: text(
    "Не удалось разобрать историю изменений кейса.",
    "Couldn’t parse the test case revision history."
  ),
  couldntProcessDataCheckAccess: text(
    "Не удалось обработать данные. Проверьте доступ к TestRail и повторите попытку.",
    "Couldn’t process the data. Check your access to TestRail and try again."
  ),
  couldntRetrieveSharedStep: text(
    "Не удалось получить общий шаг.",
    "Couldn’t retrieve the shared step."
  ),
  couldntSaveDataRetryImport: text(
    "Не удалось сохранить данные. Повторите импорт.",
    "Couldn’t save the data. Retry the import."
  ),
  customFieldsTemplatesSharedSteps: text(
    "Пользовательские поля, шаблоны и общие шаги",
    "Custom fields, templates, and shared steps"
  ),
  duplicateIdSource: text("Повторный ID в источнике.", "Duplicate ID in the source."),
  field: text("Поле #", "Field #"),
  fieldCountLimitExceeded: text(
    "Превышено ограничение на количество полей.",
    "Field count limit exceeded."
  ),
  fieldTypeIsntSupported: text("Тип поля не поддерживается.", "This field type isn’t supported."),
  folderPathExceeds200Characters: text(
    "Путь к папке длиннее 200 символов.",
    "The folder path exceeds 200 characters."
  ),
  importMissingTestCasesFrom: text(
    "Импортируйте недостающие кейсы из этого же проекта TestRail и повторите перенос.",
    "Import the missing test cases from the same TestRail project and retry the migration."
  ),
  importSizeLimitExceeded: text(
    "Превышено ограничение объёма импорта.",
    "Import size limit exceeded."
  ),
  jobWasInterruptedConnectionDetails: text(
    "Задание прервано. Данные подключения для него не сохранены.",
    "The job was interrupted. Its connection details weren’t saved."
  ),
  linkedConfigurationNotFound: text(
    "Связанная конфигурация не найдена.",
    "Linked configuration not found."
  ),
  linkedMilestoneNotFound: text("Связанный майлстоун не найден.", "Linked milestone not found."),
  linkedSuiteNotFound: text("Связанный набор не найден.", "Linked suite not found."),
  makeSureAllPlansTest: text(
    "Проверьте, все ли планы, прогоны и результаты перенесены из этого проекта TestRail. Повторите импорт после восстановления недостающих связей.",
    "Make sure all plans, test runs, and results have been imported from this TestRail project. Restore any missing links and retry the import."
  ),
  milestone: text("Майлстоун #", "Milestone #"),
  milestonesUsersResultAttachments: text(
    "Майлстоуны, пользователи и вложения результатов",
    "Milestones, users, and result attachments"
  ),
  noLinkedTestCasesMigrate: text(
    "Нет связанных кейсов для переноса.",
    "No linked test cases to migrate."
  ),
  noVerdictMatchesTestrailStatus: text(
    "Для статуса TestRail нет соответствующей оценки.",
    "No verdict matches this TestRail status."
  ),
  numberOrTotalSizeResult: text(
    "Превышено ограничение на число или объём вложений результата.",
    "The number or total size of result attachments exceeds the limit."
  ),
  oneFileFailedDownloadSo: text(
    "Остальные вложения теста пропущены из-за ошибки загрузки одного из файлов.",
    "One file failed to download, so the remaining attachments for this test were skipped."
  ),
  plan: text("План #", "Plan #"),
  plansLinked: text("Привязано планов", "Plans linked"),
  plansTestRunsResultHistory: text(
    "Планы, прогоны и история результатов",
    "Plans, test runs, and result history"
  ),
  plansToLink: text("Привязать планов", "Plans to link"),
  previouslyImportedDataMissingFrom: text(
    "В источнике отсутствуют ранее импортированные данные.",
    "Previously imported data is missing from the source."
  ),
  processingTimedOutTryAgain: text(
    "Истекло время обработки. Повторите позже.",
    "Processing timed out. Try again later."
  ),
  projectAccessChangedCheckImport: text(
    "Доступ к проекту изменился. Для продолжения проверьте права на импорт.",
    "Project access has changed. Check your import permissions to continue."
  ),
  recordBelongsDifferentProject: text(
    "Запись относится к другому проекту.",
    "This record belongs to a different project."
  ),
  recordNotFoundTestrail: text("Запись не найдена в TestRail.", "Record not found in TestRail."),
  referenceDataChangedDuringImport: text(
    "Справочник изменился в ходе импорта. Повторите импорт с начала.",
    "Reference data changed during the import. Restart the import from the beginning."
  ),
  resultAttachments: text("Вложения результатов", "Result attachments"),
  resultAttachmentsAreUnavailableCheck: text(
    "Вложения результатов недоступны. Проверьте версию TestRail и права доступа.",
    "Result attachments are unavailable. Check your TestRail version and permissions."
  ),
  scenarioChangedReimportTestCases: text(
    "Сценарий изменился. Сначала повторите импорт кейсов.",
    "The scenario has changed. Reimport the test cases first."
  ),
  scenarioExceedsStepCountOr: text(
    "Сценарий превышает лимит шагов или длины текста.",
    "The scenario exceeds the step count or text length limit."
  ),
  section: text("Раздел #", "Section #"),
  serverAutomaticallyResumedJobFrom: text(
    "Сервер автоматически продолжил задание с сохранённой позиции.",
    "The server automatically resumed the job from the last saved position."
  ),
  sharedStep: text("Общий шаг #", "Shared step #"),
  sharedStepNotFound: text("Общий шаг не найден.", "Shared step not found."),
  sharedStepsAreUnavailableCheck: text(
    "Общие шаги недоступны. Проверьте версию TestRail и права доступа.",
    "Shared steps are unavailable. Check your TestRail version and permissions."
  ),
  stepAttachmentMissingFromFile: text(
    "Вложение из шага отсутствует в списке файлов.",
    "The step attachment is missing from the file list."
  ),
  suite: text("Набор #", "Suite #"),
  suitesConfigurationsReferenceDataResult: text(
    "Наборы, конфигурации, справочники, поля результатов, история правок и дополнительные вложения",
    "Suites, configurations, reference data, result fields, revision history, and additional attachments"
  ),
  template: text("Шаблон #", "Template #"),
  testCaseFieldNotFound: text(
    "Поле кейса не найдено в справочнике.",
    "Test case field not found in the field definitions."
  ),
  testCaseHasntBeenImported: text(
    "Кейс ещё не импортирован из этого проекта TestRail.",
    "This test case hasn’t been imported from this TestRail project yet."
  ),
  testCaseSectionNotFound: text("Не найден раздел кейса.", "Test case section not found."),
  testCaseTemplateNotFound: text("Шаблон кейса не найден.", "Test case template not found."),
  testCaseWasDeletedTestrail: text(
    "Кейс удалён в TestRail.",
    "This test case was deleted in TestRail."
  ),
  testCasesChecked: text("Проверено кейсов", "Test cases checked"),
  testCasesFoldersStepsAttachments: text(
    "Кейсы, папки, шаги и вложения",
    "Test cases, folders, steps, and attachments"
  ),
  testRun: text("Прогон #", "Test run #"),
  testRunProperties: text("Свойства прогонов", "Test run properties"),
  testRunsLinked: text("Привязано прогонов", "Test runs linked"),
  testRunsToLink: text("Привязать прогонов", "Test runs to link"),
  testrailRecordLimitExceeded: text(
    "Превышен лимит записей TestRail.",
    "TestRail record limit exceeded."
  ),
  testrailRequestLimitExceeded: text(
    "Превышен лимит обращений к TestRail.",
    "TestRail request limit exceeded."
  ),
  testrailResponseTooLarge: text(
    "Ответ TestRail слишком большой.",
    "The TestRail response is too large."
  ),
  testrailReturnedPagesOutSequence: text(
    "Нарушена последовательность страниц TestRail.",
    "TestRail returned pages out of sequence."
  ),
  testrailStatusSavedLocalVerdict: text(
    "Статус TestRail сохранён. Локальная оценка «Пропущен».",
    "TestRail status saved. The local verdict is “Skipped”."
  ),
  testrailVersionOrPermissionsPrevent: text(
    "Эта версия TestRail или права доступа не позволяют прочитать справочники полей, шаблонов и общих шагов. Остальные данные обрабатываются отдельно.",
    "Your TestRail version or permissions prevent access to field, template, and shared step definitions. Other data is processed separately."
  ),
  testrailsRequestRateLimitWas: text(
    "TestRail ограничил частоту запросов. Повторите позже.",
    "TestRail’s request rate limit was reached. Try again later."
  ),
  testsWithoutLinkedTestCase: text(
    "Проверки без связи с кейсом пропускаются.",
    "Tests without a linked test case are skipped."
  ),
  thereAreLocalChanges: text("Есть локальные изменения.", "There are local changes."),
  timedOutWaitingResponseFrom: text(
    "Истекло время ожидания ответа TestRail.",
    "Timed out waiting for a response from TestRail."
  ),
  toCreate: text("К созданию", "To create"),
  toUpdate: text("К обновлению", "To update"),
  unlinked: text("Без связи", "Unlinked"),
  unlinkedTestCases: text("Кейсы без связи", "Unlinked test cases"),
  user: text("Пользователь #", "User #"),
  userDirectoryUnavailableCheckTestrail: text(
    "Справочник пользователей недоступен. Проверьте версию TestRail и права доступа.",
    "The user directory is unavailable. Check your TestRail version and permissions."
  ),
  userPausedJob: text("Задание приостановлено по запросу пользователя.", "A user paused the job."),
  versionTestrailServerDoesntSupport: text(
    "Эта версия TestRail Server не позволяет отдельно проверить открытые прогоны.",
    "This version of TestRail Server doesn’t support checking open test runs separately."
  ),
  warnings: text("Замечания ·", "Warnings ·"),
  youDontHaveAccessData: text(
    "Нет доступа к данным в TestRail.",
    "You don’t have access to the data in TestRail."
  )
} as const;
