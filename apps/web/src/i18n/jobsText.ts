import { message, text } from "./language.js";

export const jobsText = {
  acceptsAllureCompatibleJsonBatches: text(
    "Принимает Allure-совместимые JSON пакеты или чанки.",
    "Accepts Allure-compatible JSON batches or chunks."
  ),
  accessMaterializedFixtureDenied: text(
    "Доступ к материализованной фикстуре закрыт",
    "Access to materialized fixture denied"
  ),
  apiModulesReportTestCase: text(
    "Готовность синхронизации кейсов берется из модулей API",
    "API modules report test case sync readiness"
  ),
  apiModulesReportTestHistory: text(
    "Готовность истории тестов берется из модулей API",
    "API modules report test history readiness"
  ),
  apiReadiness: text("Готовность по API", "API readiness"),
  archiveActions: message("{0}: действия архива", "{0}: archive actions"),
  archiveDiagnostics: message("{0}, диагностика архивов", "{0}, archive diagnostics"),
  archiveFilesMaterializedRowsAre: text(
    "UI скрывает архивные файлы и материализованные строки, пока чтение не станет успешным.",
    "Archive files and materialized rows are hidden until the request succeeds."
  ),
  archiveFixtureActions: text("Действия фикстур архива", "Archive fixture actions"),
  archiveFixtureSummaries: text("Сводки фикстур архива", "Archive fixture summaries"),
  archiveFixtureSummary: text("Сводка фикстур архива", "Archive fixture summary"),
  archiveIntakeStatus: message("{0}, состояние загрузки архивов", "{0}, archive intake status"),
  archiveReadMetadata: message("{0}, метаданные чтения архивов", "{0}, archive read metadata"),
  archiveReplayEvidenceHiddenUntil: text(
    "Доказательства replay архива скрыты, пока модель чтения недоступна.",
    "Archive replay evidence is hidden until the read model is available."
  ),
  archiveUpload: text(": загрузка архивов", ": archive upload"),
  archiveUploadDiagnosticsAreAvailable: text(
    "Диагностика загрузки архива доступна, но синтетическая фикстура replay не найдена в этом скоупе.",
    "Archive upload diagnostics are available. No synthetic replay fixture was found in this scope."
  ),
  archiveUploadStatuses: message("{0}, статусы загрузки архивов", "{0}, archive upload statuses"),
  artifactCleanup: text("Очистка артефактов", "Artifact cleanup"),
  artifactModulePending: text("модуль артефактов ожидает", "artifact module pending"),
  available: text("доступен", "available"),
  batchAndChunked: text("пакетно + чанками", "batch and chunked"),
  batchOnly: text("только пакетно", "batch only"),
  boundaries: text("Границы", "Boundaries"),
  cannotReadMaterializedFixture: text(
    "Чтение материализованной фикстуры недоступно",
    "Could not read the materialized fixture"
  ),
  capabilitiesLimitedStatusDataIndicate: text(
    "Глубина очереди отражается через capabilities и bounded status projections",
    "Capabilities and limited status data indicate queue depth"
  ),
  check: text("проверка", "check"),
  cleanupPolicyDefined: text("Политика очистки объявлена", "Cleanup policy defined"),
  cleanupRequiresRetentionPolicy: text(
    "Очистке нужна политика хранения",
    "Cleanup requires a retention policy"
  ),
  closed: message("{0} закрыто", "{0} closed"),
  closedLaunchesAreAvailableAnalytics: text(
    "Закрытые запуски доступны для аналитики и истории.",
    "Closed launches are available in analytics and history."
  ),
  concurrencyUnspecified: text("параллельность не объявлена", "concurrency unspecified"),
  concurrentUploads: message("{0} параллельных загрузок", "{0} concurrent uploads"),
  convertsRawLaunchDataInto: text(
    "Преобразует исходные данные запуска в сущности результатов.",
    "Converts raw launch data into results."
  ),
  days: message("{0} дней", "{0} days"),
  daysOfRetention: message("{0} дней хранения", "{0} days of retention"),
  defectsLinked: text("дефекты связаны", "defects linked"),
  defectsPending: text("дефекты ожидают", "defects pending"),
  diagnosticArchiveReplay: text("Диагностический replay архива", "Diagnostic archive replay"),
  diagnosticArchiveReplayReturnedNo: text(
    "Чтение диагностического replay архива завершилось без строк синтетических фикстур.",
    "Diagnostic archive replay returned no synthetic fixture rows."
  ),
  diagnostics: text("диагностик", "diagnostics"),
  diagnosticsWithoutChanges: text("Диагностика без мутаций", "Read-only diagnostics"),
  digest: text("Дайджест", "Digest"),
  emptyFixture: text("Фикстура пуста", "Empty fixture"),
  fixtureDetailsOnPage: text("Детали фикстуры на странице", "Fixture details on this page"),
  fixturePagePartiallyAvailable: text(
    "Страница фикстур доступна частично",
    "Fixture page partially available"
  ),
  fixturePartiallyLoaded: text("Фикстура загружена частично", "Fixture partially loaded"),
  fixtureReady: text("Фикстура готова", "Fixture ready"),
  fixtureReadyToRead: text("Фикстура готова к чтению", "Fixture ready to read"),
  fixtureRowsActionsAreHidden: text(
    "Строки и действия фикстур скрыты, пока не придет ограниченная страница чтения.",
    "Fixture rows and actions are hidden until the page loads."
  ),
  fixtureRowsDigestMemberProject: text(
    "Строки фикстуры, дайджест, данные участника и проекта не отображаются.",
    "Fixture rows, digest, member and project data are hidden."
  ),
  fixtureSummariesHidden: text("Сводки фикстур скрыты", "Fixture summaries hidden"),
  fixtureSummariesUnavailable: text("Сводки фикстур недоступны", "Fixture summaries unavailable"),
  fixtureUnavailable: text("Фикстура недоступна", "Fixture unavailable"),
  fixtures: text("Фикстуры", "Fixtures"),
  historyDataReady: text("данные истории готовы", "history data ready"),
  historyMaterialization: text("Материализация истории", "History materialization"),
  inProgress: text("в работе", "in progress"),
  index: text("Индекс", "Index"),
  indexedArtifacts: message("{0} артефактов в индексе", "{0} indexed artifacts"),
  jobs: text("задачи", "jobs"),
  jobsShowLaunchProcessingProgress: text(
    "Задачи показывают готовность обработки запусков и границы телеметрии воркеров.",
    "Jobs show launch processing progress and the scope of worker telemetry."
  ),
  jsonResultsAreAcceptedVia: text(
    "JSON-результаты принимаются поддержанными режимами загрузки.",
    "JSON results are accepted via supported upload methods."
  ),
  launchBeenCreatedAcceptingResults: text(
    "Запись запуска создана и принимает результаты.",
    "The launch has been created and is accepting results."
  ),
  launchLifecycle: text("Жизненный цикл запуска", "Launch lifecycle"),
  launchLifecycleQueueReadiness: text(
    "Жизненный цикл запусков и готовность очередей",
    "Launch lifecycle and queue readiness"
  ),
  launchLifecycleStatusDeterminesClosing: text(
    "Задачи закрытия выводятся из состояния жизненного цикла запуска",
    "Launch lifecycle status determines closing jobs"
  ),
  launchStatusDefectsAreReady: text(
    "Статус запуска и дефекты готовы для оценки гейта.",
    "Launch status and defects are ready for quality gate evaluation."
  ),
  limitedDiagnostics: text("Ограниченная диагностика", "Limited diagnostics"),
  limitedWorkerDiagnostics: text("Ограниченная диагностика воркеров", "Limited worker diagnostics"),
  loadingFixture: text("Фикстура загружается", "Loading fixture"),
  loadingMaterializedFixtureSummaries: text(
    "Загружаем материализованные сводки фикстур",
    "Loading materialized fixture summaries"
  ),
  memberOrProjectDoesNot: text(
    "Доказательства фикстур по правам не отображаются для этого участника или проекта.",
    "This member or project does not have permission to view fixture evidence."
  ),
  mode: text("Режим", "Mode"),
  noFixtureSummariesScope: text(
    "Нет сводок фикстур в скоупе",
    "No fixture summaries in this scope"
  ),
  noMaterializedFixtureSummaries: text(
    "Нет материализованных сводок фикстур",
    "No materialized fixture summaries"
  ),
  onlyLimitedQueueDiagnosticsAre: text(
    "Очереди показаны как ограниченные диагностические статусы без runtime-секретов",
    "Only limited queue diagnostics are shown. Runtime secrets are hidden"
  ),
  onlyRedactedCountsDigestScenario: text(
    "Показаны только отредактированные счетчики, дайджест и названия сценариев.",
    "Only redacted counts, the digest and scenario names are shown."
  ),
  open: message("{0} открыто", "{0} open"),
  pending: text("ожидает", "pending"),
  policyReady: text("политика готова", "policy ready"),
  policyUnspecified: text("политика не объявлена", "policy unspecified"),
  preparesStoredFilesScheduledCleanup: text(
    "Готовит сохраненные файлы к выполнению политики очистки.",
    "Prepares stored files for scheduled cleanup."
  ),
  processing: text("Обработка", "Processing"),
  processingLowercase: text("обработка", "processing"),
  qualityGate: text("Гейт качества", "Quality gate"),
  queue: text("Очередь", "Queue"),
  queueTransport: text("Транспорт очередей", "Queue transport"),
  queuesAndWorkers: text("Очереди и воркеры", "Queues and workers"),
  readModelLimitsVisibleRows: text(
    "Видимые строки ограничены лимитом страницы материализованной модели чтения.",
    "The read model limits visible rows to the page size."
  ),
  readOnlyDiagnostics: text("Диагностика только для чтения", "Read-only diagnostics"),
  resultParsing: text("Разбор результатов", "Result parsing"),
  resultUploadAndProcessing: text(
    "Загрузка и обработка результатов",
    "Result upload and processing"
  ),
  resultsAreNormalizedLaunchesTest: text(
    "Результаты нормализуются для запусков, кейсов и истории.",
    "Results are normalized for launches, test cases and history."
  ),
  retentionPolicyPending: text("политика хранения ожидает", "retention policy pending"),
  retryViaWorkerQueue: text("Повтор через очередь воркера", "Retry via worker queue"),
  safeCapabilitiesStatusDataIndicate: text(
    "Готовность воркера представлена безопасными capabilities и статусными проекциями",
    "Safe capabilities and status data indicate worker readiness"
  ),
  sourceArchiveFilesAreHidden: text(
    "Исходные архивные файлы скрыты, пока не ответит контракт чтения фикстур.",
    "Source archive files are hidden until the fixture data arrives."
  ),
  statesInTheModel: text("состояний в модели", "states in the model"),
  summaryRedacted: text("Сводка отредактирована", "Summary redacted"),
  syntheticReplayFixtureEvidence: text(
    "Доказательства синтетических фикстур replay",
    "Synthetic replay fixture evidence"
  ),
  testCaseSync: text("Синхронизация кейсов", "Test case sync"),
  testCaseSyncPending: text("синхронизация кейсов ожидает", "test case sync pending"),
  testCaseSyncReady: text("синхронизация кейсов готова", "test case sync ready"),
  unavailable: text("недоступен", "unavailable"),
  updatesTestCasesIncomingResults: text(
    "Дополняет кейсы данными из входящих результатов.",
    "Updates test cases with incoming results."
  ),
  updatesTestHistoryDataFuture: text(
    "Обновляет историю тестов и данные для будущих разрезов качества.",
    "Updates test history and data for future quality reports."
  ),
  upload: text("Загрузка", "Upload"),
  uploadIntake: text("Прием загрузок", "Upload intake"),
  uploadViaApi: text("Загрузка через API", "Upload via API"),
  value50TestCases: text("50 кейсов", "50 test cases"),
  waitingForCapabilities: text("capabilities ожидаются", "waiting for capabilities"),
  waitingForFixtureSummaries: text("Сводки фикстур ожидаются", "Waiting for fixture summaries"),
  worker: text("Воркер", "Worker"),
  workerHandlesCleanupInterfaceDisplays: text(
    "Очистка выполняется worker boundary; UI показывает политику и безопасные счетчики",
    "The worker handles cleanup. The interface displays the policy and safe counts"
  ),
  workerOperations: text("Операционная модель обработчиков", "Worker operations")
} as const;
