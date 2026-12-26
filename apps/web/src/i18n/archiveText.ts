import { message, text } from "./language.js";

export const archiveText = {
  uploadRedacted: text("Загрузка скрыта", "Upload redacted"),
  archiveRedacted: text("Имя архива скрыто", "Archive name redacted"),
  accessArchiveIntakeDenied: text(
    "Доступ к приему архивов закрыт",
    "Access to archive intake denied"
  ),
  accessArchiveStatusDenied: text(
    "Доступ к статусу архива закрыт",
    "Access to archive status denied"
  ),
  accessSyntheticReplayFixturesDenied: text(
    "Доступ к синтетическим фикстурам replay закрыт",
    "Access to synthetic replay fixtures denied"
  ),
  accountsForDuplicates: text("с учетом дублей", "accounts for duplicates"),
  accountsForRetries: text("с учетом ретраев", "accounts for retries"),
  actorProjectDetailsRemainRedacted: message(
    "{0}. Данные участника и проекта остаются отредактированными.",
    "{0}. Actor and project details remain redacted."
  ),
  allActors: text("все участники", "all actors"),
  allRecords: text("Все записи", "All records"),
  apiDoesntListArchiveIntake: text(
    "Возможности API пока не объявляют прием архивов.",
    "The API doesn’t list archive intake as a capability yet."
  ),
  apiEndpoint: text("API-граница", "API endpoint"),
  apiListsArchiveIntakePlanned: text(
    "Возможности API объявляют прием архивов как запланированный режим.",
    "The API lists archive intake as a planned capability."
  ),
  archiveData: text("Данные архива", "Archive data"),
  archiveDiagnosticsComeFromLimited: text(
    "Диагностика архива читается из ограниченной проекции статуса; мутации выполняются через документированные границы API и worker.",
    "Archive diagnostics come from a limited status view. Changes go through the documented API and worker interfaces."
  ),
  archiveIntakeDiagnosticsAreOffline: text(
    "Диагностика приема архивов offline, пока API-соединение не восстановится.",
    "Archive intake diagnostics are offline until the API connection is restored."
  ),
  archiveIntakeDiagnosticsAreUnavailable: text(
    "Диагностика приема архивов недоступна, потому что API вернул ошибку.",
    "Archive intake diagnostics are unavailable because the API returned an error."
  ),
  archiveIntakeNotAdvertised: text("Прием архивов не объявлен", "Archive intake not advertised"),
  archiveIntakePartiallyAvailable: text(
    "Прием архивов частично доступен",
    "Archive intake partially available"
  ),
  archiveIntakePlanned: text("Прием архивов запланирован", "Archive intake planned"),
  archiveIntakeReadinessWillAppear: text(
    "Ожидаем capabilities перед показом готовности приема архивов.",
    "Archive intake readiness will appear once the API capabilities load."
  ),
  archiveIntakeUnavailable: text("Прием архивов недоступен", "Archive intake unavailable"),
  archiveJobsAreHiddenBecause: text(
    "Задачи архива не показаны, потому что capabilities не объявляет прием архивов.",
    "Archive jobs are hidden because the API doesn’t list archive intake as a capability."
  ),
  archiveMode: text("Режим архива", "Archive mode"),
  archiveReplayEvidenceWillAppear: text(
    "Ждем ограниченную материализованную модель чтения перед показом доказательств replay архива.",
    "Archive replay evidence will appear once the materialized read model returns the limited data set."
  ),
  archiveScheduled: text("архив запланирован", "archive intake planned"),
  archiveStatusRequestReturnedNo: text(
    "Чтение статуса архива не вернуло задач загрузки архива для этого запуска.",
    "The archive status request returned no archive upload jobs for this launch."
  ),
  archiveStatusRequestSucceededPage: text(
    "Чтение статуса архива подключено; на этой странице нет диагностики worker.",
    "The archive status request succeeded. This page has no worker diagnostics."
  ),
  archiveStatusRequestSucceededReturned: text(
    "Чтение статуса архива подключено и не вернуло задач загрузки архива.",
    "The archive status request succeeded and returned no archive upload jobs."
  ),
  archiveStatusViewHidesRaw: text(
    "UI статуса архива не показывает исходные данные, локальные пути, ссылки хранения, подписанные ссылки, токены или мутации.",
    "The archive status view hides raw data, local paths, storage references, signed URLs, tokens, and changes."
  ),
  archiveStatusViewShowsLimited: text(
    "Прогресс распаковки worker представлен ограниченной проекцией статуса архива.",
    "The archive status view shows limited details about the worker’s extraction progress."
  ),
  attemptGroups: message("{0} групп попыток", "{0} attempt groups"),
  changesUnavailable: text("мутации недоступны", "changes unavailable"),
  compressionThreshold: text("Порог сжатия", "Compression threshold"),
  concurrentUploads: text("Параллельность загрузки", "Concurrent uploads"),
  couldntDownloadTheAttachment: text(
    "Не удалось скачать вложение.",
    "Couldn’t download the attachment."
  ),
  couldntLoadArchiveDiagnosticEntries: text(
    "Не удалось загрузить диагностические записи архива.",
    "Couldn’t load archive diagnostic entries."
  ),
  couldntLoadArchiveUploadStatus: text(
    "Не удалось загрузить состояние архивных загрузок.",
    "Couldn’t load archive upload status."
  ),
  couldntLoadTestrailArchive: text(
    "Не удалось загрузить архив TestRail.",
    "Couldn’t load the TestRail archive."
  ),
  couldntReadArchiveStatus: text(
    "Чтение статуса архива завершилось ошибкой",
    "Couldn’t read the archive status"
  ),
  couldntReadTheFixture: text("Чтение фикстуры завершилось ошибкой", "Couldn’t read the fixture"),
  couldntReadTheFixtureLabel: text(
    "Чтение фикстуры завершилось ошибкой.",
    "Couldn’t read the fixture."
  ),
  deniedRedacted: text("запрещено / отредактировано", "denied / redacted"),
  deterministic: text("детерминировано", "deterministic"),
  diagnosticDetailsRedacted: text(
    "детали диагностики отредактированы",
    "diagnostic details redacted"
  ),
  diagnosticEntries: message("{0} диагностик", "{0} diagnostic entries"),
  diagnosticsHidden: text("диагностика скрыта", "diagnostics hidden"),
  diagnosticsPage: text("Страница диагностики", "Diagnostics page"),
  diagnosticsPending: text("диагностика ожидается", "diagnostics pending"),
  diagnosticsUnavailable: text("диагностика недоступна", "diagnostics unavailable"),
  digestPending: text("дайджест ожидается", "digest pending"),
  digestRedacted: text("дайджест отредактирован", "digest redacted"),
  digests: message("{0} дайджест", "{0} digests"),
  documentedApiEndpointAcceptsArchive: text(
    "Загрузки архивов принимаются через документированную API-границу; панель показывает только диагностику чтения.",
    "The documented API endpoint accepts archive uploads. This panel shows read-only diagnostics."
  ),
  fixtureRedacted: text("фикстура отредактирована", "fixture redacted"),
  fixtures: message("{0} фикстур", "{0} fixtures"),
  fixturesPending: text("фикстуры ожидаются", "fixtures pending"),
  handlesAccessDenialSafely: text("безопасный denied-path", "handles access denial safely"),
  hidden: text("скрыты", "hidden"),
  ingestionPolicyMetadataSpecifiesUpload: text(
    "Ограничение параллельности приема приходит из метаданных политики ingestion.",
    "The ingestion policy metadata specifies the upload concurrency limit."
  ),
  jobs: message("{0} задач", "{0} jobs"),
  launchRedacted: text("Запуск отредактирован", "Launch redacted"),
  limit: message("лимит {0}", "limit {0}"),
  limited: text("ограничено", "limited"),
  linkedRecord: text("Связанная запись ·", "Linked record ·"),
  loadingArchive: text("Загружаем архив…", "Loading archive…"),
  loadingArchiveIntakeStatus: text("Загрузка приема архивов", "Loading archive intake status"),
  loadingSyntheticReplayFixtures: text(
    "Загружаем синтетические фикстуры replay",
    "Loading synthetic replay fixtures"
  ),
  localArchiveCapabilityDetailsRemain: message(
    "{0}. Локальный контекст capability архива остается видимым.",
    "{0}. Local archive capability details remain visible."
  ),
  materializationDenied: text("материализация закрыта", "materialization denied"),
  materializedFixtureSummariesConfirmArchive: text(
    "Материализованные сводки фикстур подтверждают совместимость replay архива только по отредактированным синтетическим контрактам.",
    "The materialized fixture summaries confirm archive replay compatibility only for redacted synthetic contracts."
  ),
  materializedReadModelReturnedNo: text(
    "Материализованная модель чтения не вернула synthetic-сводки для этого проекта.",
    "The materialized read model returned no synthetic fixture summaries for this project."
  ),
  materializedSummaryRedacted: text(
    "материализованная сводка отредактирована",
    "materialized summary redacted"
  ),
  networkErrorPreventedFixtureFrom: text(
    "Чтение фикстуры недоступно из-за сети.",
    "A network error prevented the fixture from loading."
  ),
  noRecordsArchive: text("Нет записей в архиве.", "No records in the archive."),
  noSyntheticReplayFixturesFound: text(
    "Синтетические фикстуры replay не найдены",
    "No synthetic replay fixtures found"
  ),
  nondeterministic: text("не детерминировано", "nondeterministic"),
  notIncluded: text("не включены", "not included"),
  notLoaded: text("не загружено", "not loaded"),
  ofDiagnosticEntriesLimit: message(
    "{0} из {1} диагностик, лимит {2}",
    "{0} of {1} diagnostic entries, limit {2}"
  ),
  ofLimit: message("{0} из {1}, лимит {2}", "{0} of {1}, limit {2}"),
  onlySomeArchiveDiagnosticsAre: text(
    "Диагностика архива частично доступна: лимиты страниц или задачи с ошибками скрывают дополнительные доказательства чтения.",
    "Only some archive diagnostics are available. Page limits or failed jobs hide additional details."
  ),
  pending: text("ожидаем", "pending"),
  permissiondeniederrorContractHidesArchiveIntake: text(
    "Диагностика приема архивов скрыта контрактом PermissionDeniedError.",
    "The PermissionDeniedError contract hides archive intake diagnostics."
  ),
  projectActorScopesRemainRedacted: message(
    "{0}. Скоуп проекта и участника остается отредактированным.",
    "{0}. Project and actor scopes remain redacted."
  ),
  projectRedacted: text("Проект отредактирован", "Project redacted"),
  projectScopeRedacted: message(
    "{0} / скоуп проекта / отредактировано",
    "{0} / project scope / redacted"
  ),
  publicApiCapabilitiesContractSpecifies: text(
    "Политика сжатия архива читается из публичного контракта capabilities.",
    "The public API capabilities contract specifies the archive compression policy."
  ),
  rawDataRedacted: text("исходные данные отредактированы", "raw data redacted"),
  readFailedRedacted: text("чтение упало / отредактировано", "read failed / redacted"),
  readModePending: text("режим чтения ожидается", "read mode pending"),
  readOnlyDiagnosticsChangesGo: text(
    "диагностика только для чтения; мутации используют границы API и worker",
    "read-only diagnostics · changes go through the API and worker interfaces"
  ),
  readOnlyExcludesRawArchive: text(
    "только чтение; без исходных данных архива и объектов хранения",
    "read-only, excludes raw archive data and stored objects"
  ),
  readRequestBlocked: text("запрос чтения заблокирован", "read request blocked"),
  readRequestFailed: text("запрос чтения завершился ошибкой", "read request failed"),
  redacted: text("отредактированы", "redacted"),
  redactedLowercase: text("отредактировано", "redacted"),
  restApiLimitsArchiveStatus: text(
    "REST-чтение статуса архива ограничено проектом, участником и режимом чтения.",
    "The REST API limits archive status reads by project, actor, and read mode."
  ),
  scenarioRedacted: text("сценарий отредактирован", "scenario redacted"),
  sourceId: text("ID в источнике ·", "Source ID ·"),
  statusRead: text("Чтение статуса", "Status read"),
  statusRedacted: text("статус отредактирован", "status redacted"),
  storageDiagnosticsShowOnlySafe: text(
    "Диагностика сохранения показывает только безопасные счетчики и метаданные архива.",
    "Storage diagnostics show only safe counts and archive metadata."
  ),
  supportedAttachmentsParsingErrors: message(
    "{0} поддержано, {1} вложений, {2} ошибок парсинга",
    "{0} supported, {1} attachments, {2} parsing errors"
  ),
  supportedIgnored: message("{0} поддержано / {1} проигнорировано", "{0} supported / {1} ignored"),
  syntheticReplayFixturesPartiallyLoaded: text(
    "Синтетические фикстуры replay загружены частично",
    "Synthetic replay fixtures partially loaded"
  ),
  syntheticReplayFixturesReady: text(
    "Синтетические фикстуры replay готовы",
    "Synthetic replay fixtures ready"
  ),
  syntheticReplayFixturesUnavailable: text(
    "Синтетические фикстуры replay недоступны",
    "Synthetic replay fixtures unavailable"
  ),
  testrailArchive: text("Архив TestRail", "TestRail archive"),
  unavailable: text("Недоступно", "Unavailable"),
  unavailableLowercase: text("недоступно", "unavailable"),
  uploadsReadLaunchesReadRead: text(
    "uploads:read + launches:read / только чтение",
    "uploads:read + launches:read / read-only"
  ),
  validationDiagnosticsAreLimitedExclude: text(
    "Диагностика валидации ограничена и не показывает исходное содержимое архива.",
    "Validation diagnostics are limited and exclude the original archive contents."
  ),
  waitingArchiveStatusViewFrom: text(
    "Ожидаем проекцию REST-чтения статуса архива.",
    "Waiting for the archive status view from the REST API."
  ),
  workerDiagnosticsArePaginatedCapped: text(
    "Диагностика worker постраничная и ограничена перед отображением.",
    "Worker diagnostics are paginated and capped before display."
  ),
  workerDiagnosticsPageEmptyArchive: text(
    "Страница диагностики worker ограничена, отредактирована и пуста для текущего чтения статуса архива.",
    "The worker diagnostics page is empty for this archive status request. Diagnostic entries are capped and redacted."
  ),
  workerDiagnosticsPageHasntLoaded: text(
    "Страница диагностики worker еще не вернулась.",
    "The worker diagnostics page hasn’t loaded yet."
  )
} as const;
