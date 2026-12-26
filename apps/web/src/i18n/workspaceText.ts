import { message, text } from "./language.js";

export const workspaceText = {
  apiRuntime: text("Время запуска API", "API runtime"),
  apiLaunch: text("Запуск API", "API launch"),
  importedResult: text("Импортированный результат", "Imported result"),
  failureDetails: text("Подробности сбоя сохранены", "Failure details captured"),
  accessDenied: text("Доступ закрыт", "Access denied"),
  accessRestrictions: text("Состояние закрытого доступа", "Access restrictions"),
  accessSummary: text("Сводка закрытого доступа", "Access summary"),
  apiConnected: text("API доступен", "API connected"),
  attachment: text("вложение", "attachment"),
  attachmentsRestricted: text("Вложения закрыты", "Attachments restricted"),
  authenticationFailed: text("авторизация отклонена", "authentication failed"),
  authorizationRequired: text("Требуется авторизация", "Sign-in required"),
  breadcrumb: text("Навигационная цепочка", "Breadcrumb"),
  cannotCompleteAction: text("Не удалось выполнить действие", "Could not complete the action"),
  cannotCompleteActionLabel: text(
    "Не удалось выполнить действие.",
    "Could not complete the action."
  ),
  cannotFindLaunchSelectedResult: text(
    "Не найден запуск для выбранного результата",
    "Could not find the launch for the selected result"
  ),
  cannotIdentifyLaunchResult: text(
    "Не удалось определить запуск результата",
    "Could not identify the launch for this result"
  ),
  cannotLoadData: text("Не удалось загрузить данные.", "Could not load data."),
  cannotLoadResultDetails: text(
    "Не удалось загрузить подробности результата.",
    "Could not load result details."
  ),
  cannotLoadSecurityAuditLog: text(
    "Не удалось загрузить проверку журнала безопасности.",
    "Could not load the security audit log check."
  ),
  cannotReachServerCheckConnection: text(
    "Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз.",
    "Could not reach the server. Check your connection and try again."
  ),
  cannotRefreshWorkspace: text(
    "Не удалось обновить рабочую область.",
    "Could not refresh the workspace."
  ),
  cannotVerifySessionSignAgain: text(
    "Не удалось подтвердить авторизацию. Войдите снова.",
    "Could not verify your session. Sign in again."
  ),
  changes: text("Изменения", "Changes"),
  changesDisabled: text("Изменения отключены", "Changes disabled"),
  closeNavigationMenu: text("Закрыть меню разделов", "Close navigation menu"),
  collapseMenu: text("Свернуть меню", "Collapse menu"),
  confirmDeleteDefect: text("Удалить дефект?", "Delete defect?"),
  connectingToTheApi: text("API загружается", "Connecting to the API"),
  contactAccessAdministratorPerformAction: text(
    "Действие выполняется через администратора доступа",
    "Contact your access administrator to perform this action"
  ),
  createdBy: text("Создатель", "Created by"),
  dataChangedRefreshPageTry: text(
    "Данные изменились. Обновите страницу и попробуйте ещё раз.",
    "The data has changed. Refresh the page and try again."
  ),
  dataNotFoundRefreshPage: text(
    "Данные не найдены. Обновите страницу и попробуйте ещё раз.",
    "Data not found. Refresh the page and try again."
  ),
  day: text("день", "day"),
  daysFew: text("дня", "days"),
  defect: text("Дефект", "Defect"),
  defectWillBeRemovedFrom: message(
    'Дефект "{0}" будет удален из активных связей, но останется в истории тестов.',
    "Defect “{0}” will be removed from active links and kept in the test history."
  ),
  deleteDefect: text("Удалить дефект", "Delete defect"),
  deleteLaunch: text("Удалить запуск?", "Delete launch?"),
  editingUploadingChangingQualityGates: text(
    "Редактирование, загрузка и изменение гейтов недоступны в режиме закрытого доступа.",
    "Editing, uploading and changing quality gates are unavailable with restricted access."
  ),
  enterReasonQuarantine: text("Укажите причину карантина", "Enter a reason for quarantine"),
  exampleKnownPaymentIssuePending: text(
    "Например: известный дефект оплаты, ждем исправление в релизе",
    "For example, a known payment issue pending a fix in the next release"
  ),
  expandMenu: text("Развернуть меню", "Expand menu"),
  fileNamesDownloadLinksStorage: text(
    "Имена файлов, ссылки на скачивание и данные хранения остаются недоступны.",
    "File names, download links and storage details are unavailable."
  ),
  goToDashboards: text("Перейти на дашборды", "Go to dashboards"),
  gotIt: text("Понятно", "Got it"),
  insufficientPermissions: text("недостаточно прав", "insufficient permissions"),
  itemsPerPage: message("Количество записей на странице: {0}", "Items per page: {0}"),
  jobsAreReady: text("Задачи готовы", "Jobs are ready"),
  launchListsResultsTracesDiagnostics: text(
    "Списки запусков, результаты, трассы и служебные сведения не отображаются без доступа.",
    "Launch lists, results, traces and diagnostics are hidden without access."
  ),
  launchResultsAttachmentsUploadsHistory: message(
    "Запуск{0} и связанные с ним результаты, вложения, загрузки и записи истории будут удалены из проекта. Отменить это действие нельзя.",
    "Launch{0} and its results, attachments, uploads and history will be removed from the project. This action cannot be undone."
  ),
  launchesHidden: text("Запуски скрыты", "Launches hidden"),
  linkBetweenDefectTestCase: message(
    'Связь дефекта "{0}" с тест-кейсом{1} будет удалена из активных связей и сохранена в истории.',
    "The link between defect “{0}” and test case{1} will be removed from active links and kept in the history."
  ),
  listNavigation: message("Навигация по списку: {0}", "List navigation: {0}"),
  loadedFirstPageLaunchResults: text(
    "Результаты запуска загружены первой ограниченной страницей.",
    "Loaded the first page of launch results."
  ),
  loadedFirstPageLaunches: text(
    "Список запусков загружен первой ограниченной страницей.",
    "Loaded the first page of launches."
  ),
  loading: text("Загружаем", "Loading"),
  sectionUnavailable: text(
    "Не удалось загрузить раздел. Обновите страницу.",
    "Could not load this section. Refresh the page."
  ),
  loadingInterface: text("Загрузка интерфейса…", "Loading interface…"),
  loadingSection: message("{0}, загрузка", "{0}, loading"),
  mainNavigation: text("Основная навигация", "Main navigation"),
  management: text("Управление", "Management"),
  nextPage: message("Следующая страница: {0}", "Next page: {0}"),
  noActiveSession: text("нет авторизованной сессии", "no active session"),
  offline: message("{0}, нет подключения", "{0}, offline"),
  openNavigationMenu: text("Открыть меню разделов", "Open navigation menu"),
  openProjectsCurrentProject: message(
    "Открыть проекты · текущий: {0}",
    "Open projects · current project: {0}"
  ),
  openedSelectedResultWithoutLoading: text(
    "Открыта карточка выбранного результата без загрузки всего запуска.",
    "Opened the selected result without loading the entire launch."
  ),
  previousPage: message("Предыдущая страница: {0}", "Previous page: {0}"),
  project: text("проект", "project"),
  projectAccessDenied: text("Доступ к проекту закрыт", "Project access denied"),
  projectAccessDeniedLowercase: text("доступ к проекту закрыт", "project access denied"),
  projectMetadataMembersSettingsAre: text(
    "Метаданные проекта, участники и настройки скрыты, пока права доступа не выданы.",
    "Project metadata, members and settings are hidden until access is granted."
  ),
  projectNavigation: text("Навигация проекта", "Project navigation"),
  quarantineResult: text("Перенести результат в карантин", "Quarantine result"),
  ready: message("{0}, готово", "{0}, ready"),
  refreshingData: text("Обновляем данные", "Refreshing data"),
  requestAccess: text("Запросить доступ", "Request access"),
  requestFailedCheckInputTry: text(
    "Не удалось выполнить запрос. Проверьте данные и попробуйте ещё раз.",
    "Request failed. Check your input and try again."
  ),
  resource: text("Ресурс", "Resource"),
  resourceLowercase: text("ресурс", "resource"),
  resultFew: text("результата", "results"),
  resultOne: text("результат", "result"),
  saveChange: text("Сохранить изменение", "Save change"),
  sectionAccessDenied: message("{0}, доступ закрыт", "{0}, access denied"),
  sectionNavigation: text("Навигация по разделам", "Section navigation"),
  serviceRejectedCredentials: text(
    "Текущая авторизация не принята сервисом.",
    "The service rejected your credentials."
  ),
  serviceReturnedUnexpectedResponseTry: text(
    "Сервис вернул неожиданный ответ. Попробуйте ещё раз.",
    "The service returned an unexpected response. Try again."
  ),
  serviceTemporarilyUnavailableTryAgain: text(
    "Сервис временно недоступен. Попробуйте позже.",
    "The service is temporarily unavailable. Try again later."
  ),
  showingCachedDataUntilApi: message(
    'Показываем кешированные данные раздела "{0}", пока API не восстановится.',
    "Showing cached data for “{0}” until the API recovers."
  ),
  showingFallbackDataBecauseApi: message(
    'Показываем резервные данные раздела "{0}", потому что API вернул ошибку.',
    "Showing fallback data for “{0}” because the API returned an error."
  ),
  signIn: text("Авторизация", "Sign in"),
  signInRequired: text("Нужна авторизация", "Sign-in required"),
  signOrCreateAccountMake: text(
    "Войдите или зарегистрируйтесь, чтобы выполнять изменения в проекте.",
    "Sign in or create an account to make changes to this project."
  ),
  testCaseArchived: text("Тест-кейс переведён в архивный статус", "Test case archived"),
  testing: text("Тестирование", "Testing"),
  thereNoActiveSessionWorkspace: text(
    "Для этой рабочей области нет активной авторизованной сессии.",
    "There is no active session for this workspace."
  ),
  tooManyRequestsWaitMoment: text(
    "Слишком много запросов. Подождите немного и попробуйте ещё раз.",
    "Too many requests. Wait a moment and try again."
  ),
  unavailableAreas: text("Недоступные состояния раздела", "Unavailable areas"),
  unlinkDefect: text("Отвязать дефект", "Unlink defect"),
  unlinkDefectFromTestCase: text("Отвязать дефект от тест-кейса?", "Unlink defect from test case?"),
  useApiOrWorkerAction: text(
    "Действие доступно через API или границу worker; эта панель показывает только безопасную диагностику.",
    "Use the API or worker for this action. This panel only displays safe diagnostics."
  ),
  waitingApiLocalDemoStill: text(
    "Ждем данные API, локальная демо-модель остается доступной.",
    "Waiting for the API. The local demo is still available."
  ),
  youDoNotHavePermission: text(
    "Текущие права не позволяют открыть этот раздел.",
    "You do not have permission to open this section."
  ),
  youDoNotHavePermissionLabel: text(
    "У вас нет прав для этого действия.",
    "You do not have permission to perform this action."
  )
} as const;
