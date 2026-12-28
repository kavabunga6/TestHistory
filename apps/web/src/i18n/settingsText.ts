import { message, searchable, text } from "./language.js";

export const settingsText = {
  accessIntegrationsDataRetentionPolicies: text(
    "Доступ, интеграции и правила хранения данных",
    "Access, integrations, and data retention policies"
  ),
  addMember: text("Добавление участника", "Add member"),
  additionalOptions: text("Дополнительные параметры", "Additional options"),
  apiTokens: text("API токены", "API tokens"),
  artifactRetention: text("Хранение артефактов", "Artifact retention"),
  artifactsRead: text("Артефакты: чтение", "Artifacts: read"),
  attachmentRetentionDays: text("Хранить вложения, дней", "Attachment retention (days)"),
  auditLogRead: text("Аудит: чтение", "Audit log: read"),
  blocked: text("Закрыто", "Blocked"),
  checkConnectionTryAgain: text(
    "Проверьте соединение и повторите попытку.",
    "Check your connection and try again."
  ),
  cleanupGracePeriodDays: text("Отсрочка очистки, дней", "Cleanup grace period (days)"),
  clearSearch: text("Сбросить поиск", "Clear search"),
  closeMemberEditor: text("Закрыть редактирование участника", "Close member editor"),
  closePermissionsMatrix: text("Закрыть матрицу прав", "Close permissions matrix"),
  compressStoredTextArtifacts: text(
    "Сжимать новые текстовые файлы при хранении",
    "Compress new text files in storage"
  ),
  couldntLoadProjectSettingsRefresh: text(
    "Не удалось получить настройки проекта. Обновите страницу и попробуйте снова.",
    "Couldn’t load project settings. Refresh the page and try again."
  ),
  couldntLoadProjects: text("Не удалось загрузить проекты", "Couldn’t load projects"),
  couldntLoadProjectsLabel: text("Не удалось загрузить проекты.", "Couldn’t load projects."),
  couldntSaveProjectSettingsTry: text(
    "Не удалось сохранить настройки проекта. Попробуйте снова.",
    "Couldn’t save project settings. Try again."
  ),
  createProjectOrAskAccess: text(
    "Создайте проект или попросите предоставить к нему доступ.",
    "Create a project or ask for access to one."
  ),
  customFieldMappings: text("Маппинг кастомных полей", "Custom field mappings"),
  dataVisibility: text("Видимость данных", "Data visibility"),
  defaultFieldValue: text("Значение поля по умолчанию", "Default field value"),
  defaultValue: text("Значение по умолчанию", "Default value"),
  defectsRead: text("Дефекты: чтение", "Defects: read"),
  defectsWrite: text("Дефекты: запись", "Defects: write"),
  deleteBinaryArtifactsWhenRetention: text(
    "Включать просроченные бинарные файлы в план очистки",
    "Include expired binary files in cleanup plans"
  ),
  deleteMapping: text("Удалить маппинг", "Delete mapping"),
  deleteMappingFor: message("Удалить маппинг {0}", "Delete mapping for {0}"),
  disabled: text("Отключен", "Disabled"),
  disabledLowercase: text("отключен", "disabled"),
  editMember: text("Редактировать участника", "Edit member"),
  editMemberTitle: text("Редактирование участника", "Edit member"),
  editNamedMember: message("Редактировать участника {0}", "Edit member {0}"),
  email: text("Электронная почта", "Email"),
  enabled: text("Включено", "Enabled"),
  enterMembersEmailAddress: text("Укажите email участника", "Enter the member’s email address"),
  exportsRead: text("Экспорт: чтение", "Exports: read"),
  failedDays: text("Провален, дней", "Failed, days"),
  failedDaysShort: text("Провален, дн.", "Failed (days)"),
  fetchingAvailableProjects: text("Получаем доступные проекты.", "Fetching available projects."),
  fieldMappingsSaved: text("Маппинг полей сохранен", "Field mappings saved"),
  fieldSource: text("Источник поля", "Field source"),
  foundOfProjects: message("Найдено {0} из {1} проектов", "Found {0} of {1} projects"),
  generalCleanupRules: text("Общие правила очистки", "General cleanup rules"),
  integrationsSaved: text("Интеграции сохранены", "Integrations saved"),
  internal: text("Внутренний", "Internal"),
  invited: text("Приглашен", "Invited"),
  invitedLowercase: text("приглашен", "invited"),
  key: text("Код", "Key"),
  launchesRead: text("Запуски: чтение", "Launches: read"),
  launchesWrite: text("Запуски: запись", "Launches: write"),
  limitMb: text("Лимит, МБ", "Limit (MB)"),
  loadingAccessSettings: text("Загружаем настройки доступа", "Loading access settings"),
  loadingProject: text("Загружаем проект…", "Loading project…"),
  loadingProjects: text("Загружаем проекты", "Loading projects"),
  loadingSettings: text("Загрузка настроек", "Loading settings"),
  loadingSettingsSelectedProject: text(
    "Загружаем настройки выбранного проекта…",
    "Loading settings for the selected project…"
  ),
  logsAndJson: searchable("Логи и JSON", "Logs and JSON"),
  maintainer: text("Мейнтейнер", "Maintainer"),
  manageDefects: text("Управление дефектами", "Manage defects"),
  manageQuarantine: text("Управление карантином", "Manage quarantine"),
  manual: text("Вручную", "Manual"),
  mb: text("МБ", "MB"),
  memberSettingsSaved: text("Настройки участников сохранены", "Member settings saved"),
  members: text("Участники", "Members"),
  nameKeyId: text("Имя, код, ID", "Name, key, ID"),
  neverExpires: text("без срока", "never expires"),
  neverUsed: text("не использовался", "never used"),
  noFieldMappingsConfiguredYet: text(
    "Сопоставления полей пока не настроены.",
    "No field mappings configured yet."
  ),
  noMappingsYetAddField: text(
    "Нет сопоставлений. Добавьте поле, чтобы сохранить данные из результата теста.",
    "No mappings yet. Add a field to save data from a test result."
  ),
  noMembersYetAddSomeone: text(
    "Участников пока нет. Добавьте человека, чтобы предоставить ему доступ к проекту.",
    "No members yet. Add someone to give them access to this project."
  ),
  noProjectMembersYet: text("Участников проекта пока нет.", "No project members yet."),
  noProjectsAvailable: text("Нет доступных проектов", "No projects available"),
  noProjectsAvailableCreateProject: text(
    "Нет доступных проектов. Сначала создайте проект.",
    "No projects available. Create a project first."
  ),
  noProjectsAvailableYet: text("Пока нет доступных проектов", "No projects available yet"),
  noProjectsFound: text("Проекты не найдены", "No projects found"),
  noResultsFor: message("По запросу «{0}» ничего не найдено.", "No results for “{0}”."),
  noRetentionRulesSetIndividual: text(
    "Правила хранения по типам артефактов пока не заданы.",
    "No retention rules set for individual artifact types yet."
  ),
  openDashboard: text("Открыть дашборд", "Open dashboard"),
  passedDays: text("Пройден, дней", "Passed, days"),
  passedDaysFor: message("{0}, дней для успешных тестов", "{0}, days for passing tests"),
  passedDaysShort: text("Пройден, дн.", "Passed (days)"),
  passwordsTokensSignedUrlsStorage: text(
    "Пароли, токены, подписанные URL, ссылки на хранилище и локальные пути скрываются.",
    "Passwords, tokens, signed URLs, storage references, and local paths are hidden."
  ),
  permissionsMatrix: text("Матрица прав", "Permissions matrix"),
  private: text("Закрытый", "Private"),
  projectId: text("ID проекта", "Project ID"),
  projectList: text("Список проектов", "Project list"),
  projectMembers: text("Участники проекта", "Project members"),
  projectMembersProjectsServiceTokens: text(
    "История сравнений доступна участникам проекта и сервисным токенам проекта.",
    "Project members and the project’s service tokens can access the comparison history."
  ),
  projectNoAdditionalVisibilityRules: text(
    "У проекта нет дополнительных правил видимости.",
    "This project has no additional visibility rules."
  ),
  projectSettings: text("Настройки проекта", "Project settings"),
  projectVisibility: text("Видимость проекта", "Project visibility"),
  publicDemo: text("Публичная демоверсия", "Public demo"),
  quarantineDays: text("Карантин, дн.", "Quarantine (days)"),
  quarantineWrite: text("Карантин: запись", "Quarantine: write"),
  quarantinedDays: text("Карантин, дней", "Quarantined, days"),
  rawDataHiddenProjectInterface: text(
    "Исходные данные скрыты в интерфейсе проекта и публичных API-ответах.",
    "Raw data is hidden in the project interface and public API responses."
  ),
  rawDataIsolation: text("Изоляция исходных данных", "Raw data isolation"),
  read: text("чтение", "read"),
  refreshProjects: text("Обновить проекты", "Refresh projects"),
  requestFailed: text("Не удалось выполнить запрос", "Request failed"),
  required: text("Обязательное", "Required"),
  requiredField: message("Обязательное поле {0}", "Required field {0}"),
  restricted: text("Ограничено", "Restricted"),
  resultHistoryAndComparison: text(
    "История и сравнение результатов",
    "Result history and comparison"
  ),
  resultsRead: text("Результаты: чтение", "Results: read"),
  resultsWrite: text("Результаты: запись", "Results: write"),
  retentionByArtifactType: text("Сроки по типам артефактов", "Retention by artifact type"),
  retentionGracePeriodsBelowApply: text(
    "Для успешных тестов действует больший из двух сроков хранения — общий или по типу файла. К нему прибавляется отсрочка. Очистка учитывает и дату, установленную при загрузке, если она позже.",
    "Passing tests use the longer of the general and file type retention periods, plus the grace period. A later cleanup date set at upload still applies."
  ),
  retentionPeriodsByArtifactType: text(
    "Сроки хранения по типам артефактов",
    "Retention periods by artifact type"
  ),
  retentionSettingsSaved: text("Настройки хранения сохранены", "Retention settings saved"),
  role: text("Роль", "Role"),
  roleDoesntAllowYouAccess: text(
    "Ваш аккаунт не входит в роли, которым разрешен доступ к настройкам проекта.",
    "Your role doesn’t allow you to access project settings."
  ),
  screenshots: searchable("Скриншоты", "Screenshots"),
  scrollRightSeeRemainingPermissions: text(
    "Прокрутите таблицу вправо, чтобы увидеть остальные права.",
    "Scroll right to see the remaining permissions."
  ),
  searchProjects: text("Поиск проектов", "Search projects"),
  sectionChangedLoadLatestSettings: text(
    "Этот раздел уже изменён. Загрузите актуальные настройки и повторите правку.",
    "This section has changed. Load the latest settings and make your changes again."
  ),
  selectProject: text("Выбрать проект", "Select project"),
  selectProjectWorkTestsLaunches: text(
    "Выберите проект для работы с тестами и запусками.",
    "Select a project to work with tests and launches."
  ),
  selected: text("Выбран", "Selected"),
  sensitiveDataMasking: text("Маскирование чувствительных данных", "Sensitive data masking"),
  retentionStorageHelp: text(
    "Сжатие применяется, если оно уменьшает размер файла. Сохранение настроек не меняет загруженные файлы. Очистку отдельно подтверждает администратор в разделе «Операции».",
    "Compression is used when it saves space. Saving settings leaves existing files intact. An administrator confirms cleanup separately in Operations."
  ),
  serverReturnedSettingsDifferentProject: text(
    "Сервер вернул настройки другого проекта. Обновите страницу.",
    "The server returned settings for a different project. Refresh the page."
  ),
  settingsAccess: text("Доступ к настройкам", "Settings access"),
  settingsLoadedFromApi: text("Настройки загружены из API", "Settings loaded from the API"),
  settingsOverview: text("Сводка настроек", "Settings overview"),
  settingsRead: text("Настройки: чтение", "Settings: read"),
  settingsSections: text("Разделы настроек", "Settings sections"),
  settingsUnavailable: text("Настройки недоступны", "Settings unavailable"),
  settingsWrite: text("Настройки: запись", "Settings: write"),
  showPermissionsMatrix: text("Показать матрицу прав", "Show permissions matrix"),
  protectedRetentionHelp: text(
    "Очистка пропускает вложения неуспешных и нестабильных тестов, а также тестов в карантине. Сроки для них и лимиты размера приведены для справки.",
    "Cleanup skips attachments from failed, flaky and quarantined tests. Their retention periods and the size limits are for reference."
  ),
  tokenCreatedViaApi: text("Токен создан через API", "Token created via the API"),
  tokenRevokedViaApi: text("Токен отозван через API", "Token revoked via the API"),
  tokens: text("Токены", "Tokens"),
  totalProjects: message("Всего проектов: {0}", "Total projects: {0}"),
  uploadResults: text("Загрузка результатов", "Upload results"),
  uploadsRead: text("Загрузки: чтение", "Uploads: read"),
  uploadsWrite: text("Загрузки: запись", "Uploads: write"),
  videosAndTraces: searchable("Видео и trace", "Videos and traces"),
  viewLaunches: text("Просмотр запусков", "View launches"),
  visibility: text("Видимость", "Visibility"),
  visibilitySettingsSaved: text("Настройки видимости сохранены", "Visibility settings saved"),
  youHaveReadOnlyAccess: text(
    "Ваш доступ к настройкам проекта открыт только на чтение. Создание и отзыв API токенов доступны владельцам проекта.",
    "You have read-only access to project settings. Only project owners can create and revoke API tokens."
  )
} as const;
