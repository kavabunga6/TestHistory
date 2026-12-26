import { message, text } from "./language.js";

export const historyAuditText = {
  deniedTitle: text("Нет доступа к сравнению истории", "History comparison access denied"),
  deniedMessage: text(
    "У вас нет доступа к расширенным данным сравнения в этом проекте.",
    "You cannot view additional comparison data in this project."
  ),
  partialTitle: text(
    "Сравнение истории доступно частично",
    "History comparison partially available"
  ),
  partialMessage: text(
    "Некоторые поля сравнения недоступны или скрыты правами доступа.",
    "Some comparison fields are unavailable or hidden by permissions."
  ),
  emptyTitle: text("Журнал проверки прав пуст", "No permission audit records yet"),
  emptyMessage: text(
    "Для выбранного кейса в этом проекте нет доступных записей проверки прав.",
    "There are no permission audit records for the selected test case in this scope."
  ),
  metadataOnly: text(
    "Показаны только метаданные. Исходная история и данные для сравнения скрыты.",
    "Only metadata is shown. Raw comparison inputs and history are hidden."
  ),
  accepted: text("Принято", "Accepted"),
  accessAuditRecordDenied: text("Запись аудита запрещена", "Access to audit record denied"),
  accessScope: text("Область доступа", "Access scope"),
  actorOrProjectPermissionsPrevent: text(
    "Доказательства инвариантов скрыты правами автора или проекта.",
    "Actor or project permissions prevent you from viewing invariant evidence."
  ),
  actorScope: text("Область автора", "Actor scope"),
  actorScopeLowercase: text("область автора", "actor scope"),
  allActors: text("все авторы", "all actors"),
  allComparisonInputsAreHidden: text(
    ". Все исходные данные сравнения скрыты.",
    ". All comparison inputs are hidden."
  ),
  allSensitiveComparisonInputsAre: text(
    ". Все чувствительные входные данные сравнения скрыты.",
    ". All sensitive comparison inputs are hidden."
  ),
  auditActor: text("Автор аудита", "Audit actor"),
  auditChecksums: text("Контрольные суммы аудита", "Audit checksums"),
  auditEvents: text("События аудита", "Audit events"),
  auditHistoryComparisonPermissions: text(
    "Аудит прав на сравнение истории",
    "Audit of history comparison permissions"
  ),
  auditInvariantAvailability: text(
    "Доступность инвариантов аудита",
    "Audit invariant availability"
  ),
  auditInvariantsHistoryComparisonPermissions: text(
    "Инварианты аудита прав на сравнение истории",
    "Audit invariants for history comparison permissions"
  ),
  auditOpenOnPage: text("Аудит открыт на странице", "Audit open on this page"),
  auditPartiallyAvailable: text("Аудит частично доступен", "Audit partially available"),
  auditReady: text("Аудит готов", "Audit ready"),
  auditRecordReady: text("Запись аудита готова", "Audit record ready"),
  auditRecords: text("Записи аудита", "Audit records"),
  auditUnavailable: text("Аудит недоступен", "Audit unavailable"),
  auditedProject: text("Проект аудита", "Audited project"),
  checkFailed: text("Проверка не пройдена", "Check failed"),
  checkMode: text("Режим проверки", "Check mode"),
  checkResults: text("Результаты проверок", "Check results"),
  checksRepeatabilityProjectPermissionsActor: text(
    "Проверки повторяемости и прав проекта и автора.",
    "Checks for repeatability, project permissions, and actor permissions."
  ),
  comparisonInputs: text("Исходные данные сравнения", "Comparison inputs"),
  comparisonInputsHidden: text("исходные данные сравнения скрыты", "comparison inputs hidden"),
  dataSource: text("Источник чтения", "Data source"),
  denied: text("Запрещено", "Denied"),
  determinism: text("Детерминированность", "Determinism"),
  duplicates: text("Дубликаты", "Duplicates"),
  eventHidden: text("событие скрыто", "event hidden"),
  eventMetadata: text("метаданные события", "event metadata"),
  eventMetadataHidden: text("метаданные события скрыты", "event metadata hidden"),
  eventUniqueness: text("Уникальность событий", "Event uniqueness"),
  events: text("событий", "events"),
  ignored: text("Игнорировано", "Ignored"),
  invariantActor: text("Автор инварианта", "Invariant actor"),
  invariantChecksums: text("Контрольные суммы инвариантов", "Invariant checksums"),
  invariantEvents: text("События инвариантов", "Invariant events"),
  invariantEvidenceHidden: text("Доказательства инвариантов скрыты", "Invariant evidence hidden"),
  invariantProject: text("Проект инварианта", "Invariant project"),
  invariantsPartiallyAvailable: text(
    "Инварианты частично доступны",
    "Invariants partially available"
  ),
  invariantsReady: text("Инварианты готовы", "Invariants ready"),
  invariantsUnavailable: text("Инварианты недоступны", "Invariants unavailable"),
  loadingPermissionsAuditInvariants: text(
    "Инварианты аудита прав загружаются",
    "Loading permissions audit invariants"
  ),
  moreAvailable: text(", есть еще", ", more available"),
  mutationsEnabled: text("мутации включены", "mutations enabled"),
  noAuditData: text("Аудита нет", "No audit data"),
  noAuditRecordsAreVisible: text(
    "Нет видимых записей аудита для этого автора и проекта.",
    "No audit records are visible for this actor and project."
  ),
  noInvariantCheckEventsAre: text(
    "Для области выбранного кейса нет доступных событий проверки инвариантов.",
    "No invariant check events are available within the scope of the selected test case."
  ),
  noInvariantCheckEventsYet: text(
    "Для выбранного тест-кейса пока нет событий проверки инвариантов.",
    "No invariant check events yet for the selected test case."
  ),
  noInvariantEventsAreVisible: text(
    "Нет видимых событий инвариантов для этого автора и проекта.",
    "No invariant events are visible for this actor and project."
  ),
  noInvariants: text("Инвариантов нет", "No invariants"),
  noMutations: text("Без мутаций", "No mutations"),
  noPermissionsAuditRecordsYet: text(
    "Для этого автора и проекта пока нет записей аудита прав.",
    "No permissions audit records yet for this actor and project."
  ),
  noSavedInvariantEvents: text("Сохраненных событий инвариантов нет", "No saved invariant events"),
  ofEvents: message("{0}-{1} из {2} событий{3}", "{0}-{1} of {2} events{3}"),
  ofRecords: message("{0}-{1} из {2} записей{3}", "{0}-{1} of {2} records{3}"),
  onlySomeChecksAreAvailable: text(
    "Доступна часть проверок. Исходные данные сравнения скрыты.",
    "Only some checks are available. Comparison inputs are hidden."
  ),
  partial: text("Частично", "Partial"),
  partialAuditRecord: text("Запись аудита частичная", "Partial audit record"),
  passed: text("пройдено", "passed"),
  permissionsAudit: text("Аудит прав", "Permissions audit"),
  permissionsAuditInvariants: text("Инварианты аудита прав", "Permissions audit invariants"),
  permissionsAuditViaMcp: text("MCP-чтение аудита прав", "Permissions audit via MCP"),
  permissionsAuditViaRest: text("REST-чтение аудита прав", "Permissions audit via REST"),
  projectActorAreHiddenComparison: text(
    "Проект и автор скрыты. Исходные данные сравнения не показываются.",
    "The project and actor are hidden. Comparison inputs are also hidden."
  ),
  projectHidden: text("Проект скрыт", "Project hidden"),
  projectScope: text("Область проекта", "Project scope"),
  projectScopeLowercase: text("область проекта", "project scope"),
  projectionDigest: text("Дайджест проекции", "Projection digest"),
  readOnlyInvariants: text("Инварианты только для чтения", "Read-only invariants"),
  reasonForAccess: text("Причина доступа", "Reason for access"),
  recalculationVerifiedByDigest: text(
    "Пересчет сверяется дайджестом",
    "Recalculation verified by digest"
  ),
  recomputation: text("Пересчет", "Recomputation"),
  recomputedDigest: text("Дайджест пересчета", "Recomputed digest"),
  redactedFields: text("Скрытые поля", "Redacted fields"),
  redactionPolicy: text("Политика редакции", "Redaction policy"),
  savedCheckResults: text("Сохраненные результаты проверок.", "Saved check results."),
  selectedTestCaseData: text("Данные выбранного кейса", "Selected test case data"),
  sensitiveInputsPermissionCheckAre: text(
    "Чувствительные исходные данные проверки прав скрыты.",
    "Sensitive inputs to the permission check are hidden."
  ),
  sensitiveSourceDataHidden: text(
    "Чувствительные исходные данные скрыты",
    "Sensitive source data hidden"
  ),
  sourceDataExposure: text("Раскрытие источника", "Source data exposure"),
  sourceDataHidden: text("Исходные данные скрыты", "Source data hidden"),
  sourceDataPreserved: text("Исходные данные сохранены", "Source data preserved"),
  sourceDigest: text("Дайджест источника", "Source digest"),
  sourceDigestUnavailable: text("дайджест источника недоступен", "source digest unavailable"),
  sourceItemsPreserved: text("исходных элементов сохранено", "source items preserved"),
  sourceItemsPreservedDigestsSource: message(
    "{0} исходных элементов сохранено, {1} дайджеста, исходные данные скрыты",
    "{0} source items preserved, {1} digests, source data hidden"
  ),
  testCasesReadReadOnly: text("test-cases:read / только чтение", "test-cases:read / read-only"),
  waitingSavedCheckResultsSelected: text(
    "Ждем сохраненные результаты проверок для выбранного кейса.",
    "Waiting for saved check results for the selected test case."
  ),
  workspaceScope: text("область рабочего пространства", "workspace scope")
} as const;
