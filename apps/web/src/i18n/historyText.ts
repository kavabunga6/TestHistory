import { message, text } from "./language.js";

export const historyText = {
  accessDenied: text("Доступ запрещен", "Access denied"),
  accessHistoryComparisonDenied: text(
    "Доступ к сравнению истории запрещен",
    "Access to history comparison denied"
  ),
  anotherPageComparisonResultsAvailable: text(
    "Есть следующая страница сравнения",
    "Another page of comparison results is available"
  ),
  branchAndBuild: text("Ветка и сборка", "Branch and build"),
  branchAndBuildChanged: text("Изменились ветка и сборка", "Branch and build changed"),
  changesBetweenLaunches: text("Изменения между запусками", "Changes between launches"),
  changesOf: message("Изменения {0}-{1} из {2}", "Changes {0}-{1} of {2}"),
  comparisonActor: text("Автор сравнения", "Comparison actor"),
  comparisonRowsAreUnavailableTry: text(
    "Строки сравнения недоступны. Попробуйте открыть историю позже.",
    "Comparison rows are unavailable. Try opening the history again later."
  ),
  comparisonStatus: text("Готовность сравнения", "Comparison status"),
  current: text("Текущий", "Current"),
  defectSignature: text("Сигнатура дефекта", "Defect signature"),
  defectSignatureChanged: text("Изменилась сигнатура дефекта", "Defect signature changed"),
  durationChanged: text("Изменилась длительность", "Duration changed"),
  executorChanged: text("Изменился исполнитель", "Executor changed"),
  flakinessFlag: text("Признак нестабильности", "Flakiness flag"),
  flakinessFlagChanged: text("Изменился признак нестабильности", "Flakiness flag changed"),
  highImpact: text("высокое влияние", "high impact"),
  historyComparisonPartiallyAvailable: text(
    "Сравнение истории частично доступно",
    "History comparison partially available"
  ),
  historyComparisonPermissions: text(
    "Права на сравнение истории",
    "History comparison permissions"
  ),
  historyComparisonReady: text("Сравнение истории готово", "History comparison ready"),
  historyComparisonSelectedTestCase: text(
    "Сравнение истории выбранного тест-кейса",
    "History comparison for the selected test case"
  ),
  historyComparisonUnavailable: text(
    "Сравнение истории недоступно",
    "History comparison unavailable"
  ),
  insufficientPermissionsToCompare: text(
    "Недостаточно прав для сравнения",
    "Insufficient permissions to compare"
  ),
  labelsChanged: text("Изменились метки", "Labels changed"),
  launchesBeingCompared: text("Сравниваемые запуски", "Launches being compared"),
  loadingHistoryComparison: text("Сравнение истории загружается", "Loading history comparison"),
  lowImpact: text("низкое влияние", "low impact"),
  mediumImpact: text("среднее влияние", "medium impact"),
  noChangesBetweenSelectedLaunches: text(
    "Между сравниваемыми запусками нет изменений",
    "No changes between the selected launches"
  ),
  noChangesOnPage: text("На этой странице нет изменений", "No changes on this page"),
  noPermissionToCompare: text("Нет прав на сравнение", "No permission to compare"),
  noRedactionsApplied: text("Редакция не применялась", "No redactions applied"),
  parametersChanged: text("Изменились параметры", "Parameters changed"),
  partialComparison: text("Частичное сравнение", "Partial comparison"),
  previous: text("Предыдущий", "Previous"),
  readAccessGranted: text("Чтение разрешено", "Read access granted"),
  readAccessGrantedRedactions: text(
    "Чтение разрешено с редакцией",
    "Read access granted with redactions"
  ),
  readOnlyComparison: text("Сравнение только для чтения", "Read-only comparison"),
  redactedFields: message("Редакция применена: {0}", "Redacted fields: {0}"),
  retries: text("повторов", "retries"),
  retryPolicy: text("Политика повторов", "Retry policy"),
  retryPolicyChanged: text("Изменилась политика повторов", "Retry policy changed"),
  showingComparisonPageSelectedTest: text(
    "Показана страница сравнения выбранного тест-кейса.",
    "Showing the comparison page for the selected test case."
  ),
  someComparisonFieldsAreUnavailable: text(
    "Часть полей сравнения недоступна или скрыта правами.",
    "Some comparison fields are unavailable or hidden due to permissions."
  ),
  someDataIsUnavailable: text("Часть данных недоступна", "Some data is unavailable"),
  stable: text("стабилен", "stable"),
  statusChanged: text("Изменился статус", "Status changed"),
  statusDetails: text("Детали статуса", "Status details"),
  statusDetailsChanged: text("Изменились детали статуса", "Status details changed"),
  statusDurationRetriesFlakinessParameters: text(
    "Статус, длительность, повторы, нестабильность, параметры и детали статуса не изменились.",
    "Status, duration, retries, flakiness, parameters, and status details are unchanged."
  ),
  unavailableComparisonFields: text("Недоступные поля сравнения", "Unavailable comparison fields"),
  userOrProjectPermissionsPrevent: text(
    "Права пользователя или проекта не позволяют показать данные сравнения.",
    "User or project permissions prevent you from viewing comparison data."
  )
} as const;
