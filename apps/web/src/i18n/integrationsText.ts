import { message, text } from "./language.js";

export const integrationsText = {
  active: text("Активна", "Active"),
  addIntegration: text("Добавление интеграции", "Add integration"),
  addLinkTemplate: text("Добавьте {value} в шаблон ссылки.", "Add {value} to the link template."),
  allureLabel: text("Лейбл Allure", "Allure label"),
  clientId: text("Идентификатор клиента", "Client ID"),
  clientSecretEnvironmentVariable: text("Переменная секрета", "Client secret environment variable"),
  close: message("Закрыть {0}", "Close {0}"),
  confirmDeleteIntegration: text("Удалить интеграцию?", "Delete integration?"),
  couldntAddOidcProviderTry: text(
    "Не удалось добавить OIDC-провайдер. Попробуйте снова.",
    "Couldn’t add the OIDC provider. Try again."
  ),
  couldntCreateScimTokenTry: text(
    "Не удалось создать SCIM-токен. Попробуйте снова.",
    "Couldn’t create the SCIM token. Try again."
  ),
  couldntLoadSsoScimSettings: text(
    "Не удалось загрузить настройки SSO и SCIM. Попробуйте снова.",
    "Couldn’t load SSO and SCIM settings. Try again."
  ),
  couldntUpdateOidcProviderTry: text(
    "Не удалось изменить OIDC-провайдер. Попробуйте снова.",
    "Couldn’t update the OIDC provider. Try again."
  ),
  couldntVerifyOidcDiscoveryTry: text(
    "Не удалось проверить OIDC discovery. Попробуйте снова.",
    "Couldn’t verify OIDC discovery. Try again."
  ),
  creatingToken: text("Создаём токен…", "Creating token…"),
  customField: text("Кастомное поле", "Custom field"),
  defaultRole: text("Роль по умолчанию", "Default role"),
  deleteIntegration: text("Удалить интеграцию", "Delete integration"),
  deleteNamedIntegration: message("Удалить интеграцию {0}", "Delete integration {0}"),
  disabled: text("Выключена", "Disabled"),
  disabledLowercase: text("выключен", "disabled"),
  eGExample123: text("Например, EXAMPLE-123", "e.g., EXAMPLE-123"),
  eGJira: text("Например, Jira", "e.g., Jira"),
  eGJiraIssue: text("Например, JIRA_ISSUE", "e.g., JIRA_ISSUE"),
  editIntegration: text("Редактировать интеграцию", "Edit integration"),
  editIntegrationTitle: text("Редактирование интеграции", "Edit integration"),
  editNamedIntegration: message("Редактировать интеграцию {0}", "Edit integration {0}"),
  enterAnIntegrationName: text("Укажите название интеграции.", "Enter an integration name."),
  enterFullUrl: text("Укажите полный адрес с", "Enter the full URL with"),
  enterNameValueSource: text(
    "Укажите имя источника значения.",
    "Enter the name of the value source."
  ),
  enterValidCompleteUrl: text(
    "Укажите корректный полный адрес ссылки.",
    "Enter a valid, complete URL."
  ),
  fullTestName: text("Полное имя теста", "Full test name"),
  historyId: text("ID истории", "History ID"),
  inTheTestResult: text("В результате теста:", "In the test result:"),
  integration: message("Интеграция {0}", "Integration {0}"),
  integrationEnabled: text("Интеграция включена", "Integration enabled"),
  issuerHttps: text("Центр выдачи (HTTPS)", "Issuer (HTTPS)"),
  labelEnterKeyFromAllure: text(
    "Для лейбла укажите ключ из allure-results, например JIRA_ISSUE.",
    "For a label, enter a key from allure-results, such as JIRA_ISSUE."
  ),
  link: text("Ссылка:", "Link:"),
  linkProviders: text("Провайдеры ссылок", "Link providers"),
  linkTemplate: text("Шаблон ссылки", "Link template"),
  loadingProviders: text("Загружаем провайдеров…", "Loading providers…"),
  loadingScimSettings: text("Загружаем настройки SCIM…", "Loading SCIM settings…"),
  name: text("Название *", "Name *"),
  noLinkProvidersConfiguredYet: text(
    "Провайдеры ссылок ещё не настроены",
    "No link providers configured yet"
  ),
  noOidcProvidersConfigured: text("OIDC-провайдеры не настроены.", "No OIDC providers configured."),
  noTokenCreated: text("Токен не создан", "No token created"),
  oidcDiscoveryVerified: text("OIDC discovery подтверждён", "OIDC discovery verified"),
  oidcProviderAdded: text("OIDC-провайдер добавлен", "OIDC provider added"),
  oidcProviderDisabled: text("OIDC-провайдер выключен", "OIDC provider disabled"),
  oidcProviderEnabled: text("OIDC-провайдер включён", "OIDC provider enabled"),
  oidcProviders: text("Провайдеры OIDC", "OIDC providers"),
  placeIssueId: text("в месте идентификатора задачи.", "in place of the issue ID."),
  projectAdministrator: text("Администратор проекта", "Project administrator"),
  providersUnavailable: text("Провайдеры недоступны.", "Providers unavailable."),
  provisioningEnabled: text("Провижининг включён", "Provisioning enabled"),
  removeSecretFromUrlParameters: text(
    "Уберите секрет из параметров ссылки.",
    "Remove the secret from the URL parameters."
  ),
  removeUsernamePasswordFromIntegration: text(
    "Уберите логин и пароль из адреса интеграции.",
    "Remove the username and password from the integration URL."
  ),
  requiredLinkTemplate: text("Шаблон ссылки *", "Link template *"),
  roleForNewUsers: text("Роль новых пользователей", "Role for new users"),
  rotate: text("Ротировать", "Rotate"),
  sampleValue: text("Пример значения", "Sample value"),
  scimEndpointWillAppearOnce: text(
    "SCIM endpoint появится после создания токена",
    "The SCIM endpoint will appear once you create a token"
  ),
  scimSettingsUnavailable: text("Настройки SCIM недоступны.", "SCIM settings unavailable."),
  scimTokenCreatedDisplayedOnce: text(
    "SCIM-токен создан и показан один раз",
    "SCIM token created and displayed once"
  ),
  scimUsers: text("Пользователей из SCIM:", "SCIM users:"),
  sourceName: text("Имя источника", "Source name"),
  sourceType: text("Тип источника", "Source type"),
  ssoAndAutomaticProvisioning: text("SSO и автопровижининг", "SSO and automatic provisioning"),
  testKey: text("Ключ теста", "Test key"),
  useAnHttpsUrl: text("Используйте адрес HTTPS.", "Use an HTTPS URL."),
  verifyOidcDiscovery: text("Проверить OIDC discovery", "Verify OIDC discovery"),
  verifyOidcDiscoveryFor: message(
    "Проверить OIDC discovery для {0}",
    "Verify OIDC discovery for {0}"
  ),
  willRemoveProviderFromProject: message(
    "Провайдер «{0}» будет удалён из настроек проекта.",
    "This will remove the provider “{0}” from project settings."
  )
} as const;
