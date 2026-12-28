import { message, text } from "./language.js";

export const automationText = {
  stabilityRegression: text("Нестабильность или замедление теста", "Flaky or slower test"),
  stabilityOwner: text("Владелец теста", "Test owner"),
  stabilityOwnerHelp: text(
    "Укажите владельца из отчёта или карточки теста. В сводку попадут отклонения только его тестов.",
    "Use the owner from a report or test case. The summary will include signals for this owner only."
  ),
  activeDraftTestCases: text("Активные и черновики", "Active and draft test cases"),
  addWebhookOrConnectSlack: text(
    "Добавьте webhook, Slack, Teams или Пачку.",
    "Add a webhook or connect Slack, Teams, or Pachca."
  ),
  allManualTestCasesHave: text(
    "У всех ручных кейсов есть автотесты.",
    "All manual test cases have automated tests."
  ),
  ascending: text("По возрастанию", "Ascending"),
  assignee: text("Ответственный", "Assignee"),
  automatedTestCoverage: text("Покрытие автотестами", "Automated test coverage"),
  automatedTestLinks: text("Связь с автотестами", "Automated test links"),
  automatedTestUnavailable: text("Автотест недоступен", "Automated test unavailable"),
  automationSections: text("Разделы автоматизации", "Automation sections"),
  baseHttpsUrl: text("Базовый адрес HTTPS", "Base HTTPS URL"),
  byAssignee: text("Ответственному", "Assignee"),
  canceled: text("Отменена", "Canceled"),
  cannotCopyIntegrationUrl: text(
    "Не удалось скопировать адрес интеграции",
    "Could not copy the integration URL"
  ),
  cannotLoadAutomatedTests: text(
    "Не удалось загрузить автотесты.",
    "Could not load automated tests."
  ),
  cannotLoadAutomation: text("Не удалось загрузить автоматизацию.", "Could not load automation."),
  cannotLoadAutomationData: text(
    "Не удалось загрузить данные об автоматизации.",
    "Could not load automation data."
  ),
  cannotSaveChangesTryAgain: text(
    "Не удалось сохранить изменения. Повторите попытку.",
    "Could not save changes. Try again."
  ),
  cannotUpdateCiJob: text("Не удалось обновить CI-задачу.", "Could not update the CI job."),
  cannotUpdateIntegration: text(
    "Не удалось изменить интеграцию.",
    "Could not update the integration."
  ),
  chartType: text("Вид графика", "Chart type"),
  ciJobCanceled: text("CI-задача отменена", "CI job canceled"),
  ciJobFailed: text("CI-задача завершилась ошибкой", "CI job failed"),
  ciJobSucceeded: text("CI-задача выполнена", "CI job succeeded"),
  ciJobs: text("CI-задачи", "CI jobs"),
  commaSeparatedTags: text("Теги через запятую", "Comma-separated tags"),
  commaSeparatedTestCaseIds: text("ID тест-кейсов через запятую", "Comma-separated test case IDs"),
  configured: text("настроена", "configured"),
  configuredLowercase: text("настроен", "configured"),
  connectJiraYoutrackGithubIssues: text(
    "Подключите Jira, YouTrack, GitHub Issues или generic HTTP API.",
    "Connect Jira, YouTrack, GitHub Issues, or a generic HTTP API."
  ),
  copyUrl: text("Копировать адрес", "Copy URL"),
  copyUrlFor: message("Копировать адрес «{0}»", "Copy URL for “{0}”"),
  countWithAutomation: text("Количество с АТ", "Count with automation"),
  countWithoutAutomation: text("Количество без АТ", "Count without automation"),
  coverageOverTime: text("Динамика покрытия", "Coverage over time"),
  createAProjectFirst: text("Сначала создайте проект", "Create a project first"),
  createFirstPlan: text("Создать первый план", "Create first plan"),
  createIssueInTracker: text("Создание задачи в трекере", "Create issue in tracker"),
  createPlan: text("Создать план", "Create plan"),
  createThqlSelectionAutomatedCi: text(
    "Создайте THQL-выборку для автоматизированного CI-прогона.",
    "Create a THQL selection for an automated CI test run."
  ),
  delivered: text("Доставлено", "Delivered"),
  delivering: text("Доставляется", "Delivering"),
  deliveryFailed: text("Ошибка доставки", "Delivery failed"),
  descending: text("По убыванию", "Descending"),
  disable: text("Отключить", "Disable"),
  disabled: text("Выключен", "Disabled"),
  editPlan: message("Редактировать план «{0}»", "Edit plan “{0}”"),
  editing: message("Редактирование: {0}", "Editing: {0}"),
  eventsSigning: text("событий · подпись", "events · signing"),
  eventsWillAppearHereWhen: text(
    "События появятся после срабатывания исходящих интеграций.",
    "Events will appear here when outbound integrations are triggered."
  ),
  filteredByThql: text("По фильтру THQL", "Filtered by THQL"),
  forExampleSmoke: text("Например: Smoke · {branch}", "For example, Smoke · {branch}"),
  found: text("· Найдено", "· Found"),
  httpsUrl: text("Адрес HTTPS", "HTTPS URL"),
  integrationDeliveries: text("Доставки интеграций", "Integration deliveries"),
  integrationUrl: text("Адрес интеграции", "Integration URL"),
  issueTracker: text("Трекер задач", "Issue tracker"),
  issueTrackers: text("Трекеры задач", "Issue trackers"),
  launchClosed: text("Запуск закрыт", "Launch closed"),
  launchFailed: text("Запуск завершился ошибкой", "Launch failed"),
  launchNameTemplate: text("Шаблон названия запуска", "Launch name template"),
  line: text("Линейный", "Line"),
  linked: text("АТ", "linked"),
  linkedAutomatedTests: text("Связанные автотесты", "Linked automated tests"),
  linkedAutomatedTestsLabel: text("Связанные автотесты (", "Linked automated tests ("),
  listSummaryUseDifferentQueries: text(
    "У списка и сводки разные запросы",
    "The list and summary use different queries"
  ),
  loadingAutomatedTestCoverage: text(
    "Загружаем покрытие автотестами…",
    "Loading automated test coverage…"
  ),
  loadingAutomation: text("Загружаем автоматизацию…", "Loading automation…"),
  makePrimary: text("Сделать основным", "Make primary"),
  makePrimaryAutomatedTest: message("Сделать основным {0}", "Make {0} the primary automated test"),
  markAsSuccessful: text("Завершить успешно", "Mark as successful"),
  metricInTheCenter: text("Показатель в центре", "Metric in the center"),
  nameOrId: text("Название или ID", "Name or ID"),
  nameTestCaseIdOr: text("Название, ID кейса или АТ", "Name, test case ID, or automated test ID"),
  noAutomatedTestsAreLinked: text(
    "У ручных кейсов пока нет привязанных автотестов.",
    "No automated tests are linked to manual test cases yet."
  ),
  noAutomatedTestsFound: text("Автотесты не найдены", "No automated tests found"),
  noCiJobsYet: text("CI-задач пока нет", "No CI jobs yet"),
  noDeliveriesYet: text("Доставок пока нет", "No deliveries yet"),
  noIssueTrackersConfigured: text("Трекеры не настроены", "No issue trackers configured"),
  noNotificationsConfigured: text("Уведомления не настроены", "No notifications configured"),
  noPlan: text("Без плана", "No plan"),
  noPlansYet: text("Планов пока нет", "No plans yet"),
  noResultsMatchSearch: text(
    "По вашему запросу ничего не найдено.",
    "No results match your search."
  ),
  noTestCasesMatchSelected: text(
    "Нет кейсов по выбранным условиям.",
    "No test cases match the selected conditions."
  ),
  notConfigured: text("не задана", "not configured"),
  notConfiguredLowercase: text("не задан", "not configured"),
  notification: text("Уведомление", "Notification"),
  notificationEvents: text("События для уведомлений", "Notification events"),
  notifications: text("Уведомления", "Notifications"),
  numberOfAutomatedTests: text("Количеству АТ", "Number of automated tests"),
  openExternalLinkDelivery: message(
    "Открыть внешнюю ссылку доставки «{0}»",
    "Open external link for delivery “{0}”"
  ),
  openFailedPipeline: text("Открыть упавший пайплайн", "Open failed pipeline"),
  outboundIntegrations: text("Исходящие интеграции", "Outbound integrations"),
  pachca: text("Пачка", "Pachca"),
  percentageTestCasesAutomation: text(
    "Доля кейсов с АТ",
    "Percentage of test cases with automation"
  ),
  pipelineUrl: text("Ссылка на pipeline", "Pipeline URL"),
  plan: text("План", "Plan"),
  plansAndCiJobs: text("Планы и CI-задачи", "Plans and CI jobs"),
  primaryAutomatedTest: text("Основной автотест", "Primary automated test"),
  priority: text("Приоритету", "Priority"),
  projectAutomatedTests: text("Автотесты проекта", "Project automated tests"),
  projectNoActiveOrDraft: text(
    "В проекте пока нет активных ручных кейсов или черновиков.",
    "This project has no active or draft manual test cases yet."
  ),
  projectOrRepositoryKey: text("Ключ проекта или репозитория", "Project or repository key"),
  provider: text("Провайдер", "Provider"),
  qualityGateFailed: text("Порог качества не пройден", "Quality gate failed"),
  queued: text("В очереди", "Queued"),
  recentDeliveries: text("Последние доставки", "Recent deliveries"),
  refreshCoverage: text("Обновить покрытие", "Refresh coverage"),
  refreshing: text("Обновляем…", "Refreshing…"),
  refreshingList: text("Обновляем список…", "Refreshing list…"),
  register: text("Зарегистрировать", "Register"),
  registerExternalPipelineOrWait: text(
    "Зарегистрируйте внешний pipeline или дождитесь webhook от CI.",
    "Register an external pipeline or wait for a webhook from CI."
  ),
  registering: text("Регистрируем…", "Registering…"),
  results: text("· Результатов", "· Results"),
  retrying: text("Повтор", "Retrying"),
  running: text("Выполняется", "Running"),
  savedSelectionsAutomatedTestCases: text(
    "Сохранённые выборки только автоматизированных кейсов.",
    "Saved selections of automated test cases only."
  ),
  searchByTestCaseName: text(
    "Поиск по названию кейса, ID кейса или автотеста",
    "Search by test case name, test case ID, or automated test ID"
  ),
  searching: text("Поиск…", "Searching…"),
  section: text("Разделу", "Section"),
  selectAutomatedTestFromList: text(
    "Выберите автотест из списка или очистите поиск.",
    "Select an automated test from the list or clear the search."
  ),
  selectAutomatedTestsViewHistory: text(
    "Отбор автоматизированных тестов и история внешних CI-прогонов.",
    "Select automated tests and view the history of external CI test runs."
  ),
  selectLeastOneEventSave: text(
    "Выберите хотя бы одно событие, чтобы сохранить уведомление.",
    "Select at least one event to save the notification."
  ),
  selectProjectOpenAutomation: text(
    "Выберите проект, чтобы открыть автоматизацию.",
    "Select a project to open automation."
  ),
  selectionMustIncludeThqlQuery: text(
    "Выборка должна содержать THQL, теги или ID тест-кейсов.",
    "Your selection must include a THQL query, tags or test case IDs."
  ),
  serverSideAdaptersSendSigned: text(
    "Подписанные уведомления и создание задач через серверные адаптеры. Секреты хранятся в окружении сервера.",
    "Server-side adapters send signed notifications and create issues. Secrets are stored in the server environment."
  ),
  setStatusJob: message(
    "Перевести задачу «{0}» в состояние «{1}»",
    "Set the status of job “{0}” to “{1}”"
  ),
  signingSecretEnvironmentVariable: text(
    "Переменная секрета подписи",
    "Signing secret environment variable"
  ),
  someTestCasesHaveIncomplete: text(
    "До первой сохранённой версии некоторых кейсов история неполная. Эти дни пропущены на графике.",
    "Some test cases have incomplete history before their first saved revision. The chart skips those days."
  ),
  sortOrder: text("Порядок", "Sort order"),
  specifyThqlQueryTagsOr: text(
    "Укажите THQL, теги или ID тест-кейсов.",
    "Specify a THQL query, tags or test case IDs."
  ),
  startJob: text("Начать выполнение", "Start job"),
  statusTestRunsRegisteredBy: text(
    "Состояния прогонов, зарегистрированных CI или webhook-интеграцией.",
    "Status of test runs registered by CI or a webhook integration."
  ),
  step: text("Ступенчатый", "Step"),
  token: text("· токен", "· token"),
  tokenEnvironmentVariable: text("Переменная токена", "Token environment variable"),
  totalTestCases: text("Всего кейсов", "Total test cases"),
  unlink: message("Отвязать {0}", "Unlink {0}"),
  urlCopied: text("Адрес скопирован", "URL copied"),
  value50AutomatedTestsSelected: text("Выбрано 50 автотестов", "50 automated tests selected"),
  withoutAutomation: text("без АТ", "without automation"),
  youDoNotHaveAccess: text(
    "Нет доступа к тест-кейсам проекта.",
    "You do not have access to this project’s test cases."
  )
} as const;
