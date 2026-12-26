import { message, text } from "./language.js";

export const accountText = {
  accountAlreadyExistsSignOr: text(
    "Учётная запись уже существует. Войдите или укажите другой email.",
    "This account already exists. Sign in or use a different email address."
  ),
  activeSessions: text("Активные сессии", "Active sessions"),
  activity: text("Активность", "Activity"),
  administrator: text("Администратор", "Administrator"),
  administratorsCanResetPasswordAnother: text(
    "Здесь администратор может сбросить пароль другой активной учётной записи.",
    "Administrators can reset the password for another active account here."
  ),
  apiTokens: text("API-токены", "API tokens"),
  appsUsingTokenWillLose: text(
    "Приложения с этим токеном потеряют доступ. Восстановить токен нельзя.",
    "Apps using this token will lose access. You can’t restore the token."
  ),
  artifacts: text("Артефакты", "Artifacts"),
  auditLog: text("Аудит", "Audit log"),
  authenticationMode: text("Режим авторизации", "Authentication mode"),
  backToUsers: text("К пользователям", "Back to users"),
  bodyText: text("Основной текст", "Body text"),
  cannotLoadList: text("Не удалось загрузить список.", "Could not load the list."),
  changePassword: text("Сменить пароль", "Change password"),
  checkNameEmailPasswordTry: text(
    "Проверьте имя, email и пароль и попробуйте снова.",
    "Check your name, email, and password and try again."
  ),
  checkSignForm: text("Проверить форму авторизации", "Check the sign-in form"),
  checkout: text("Оформление заказа", "Checkout"),
  closeApiTokenCreationDialog: text(
    "Закрыть создание API токена",
    "Close the API token creation dialog"
  ),
  closeProfile: text("Закрыть профиль", "Close profile"),
  closeTextSettings: text("Закрыть настройки текста", "Close text settings"),
  confirmNewPassword: text("Повторите новый пароль", "Confirm new password"),
  confirmSignOutEverywhere: text(
    "Выйти на всех устройствах, включая это?",
    "Sign out on all devices, including this one?"
  ),
  copyTheTokenManually: text("Скопируйте токен вручную.", "Copy the token manually."),
  copyToken: text("Скопировать токен", "Copy token"),
  couldntChangeThePassword: text("Не удалось изменить пароль.", "Couldn’t change the password."),
  couldntCopyTokenSelectCopy: text(
    "Не удалось скопировать. Выделите токен и скопируйте вручную.",
    "Couldn’t copy the token. Select it and copy it manually."
  ),
  couldntCreateAccountTryAgain: text(
    "Не удалось создать учётную запись. Попробуйте позже.",
    "Couldn’t create your account. Try again later."
  ),
  couldntCreateAccountTryAgainLabel: text(
    "Не удалось создать учётную запись. Попробуйте ещё раз.",
    "Couldn’t create your account. Try again."
  ),
  couldntEndTheSession: text("Не удалось завершить сессию.", "Couldn’t end the session."),
  couldntLoadTokenList: text(
    "Не удалось загрузить список токенов.",
    "Couldn’t load the token list."
  ),
  invalidCredentials: text(
    "Не удалось войти. Проверьте данные для входа. Если они верны, обратитесь к администратору.",
    "Couldn’t sign in. Check your credentials. If they’re correct, contact your administrator."
  ),
  couldntSignTryAgain: text(
    "Не удалось выполнить вход. Попробуйте ещё раз.",
    "Couldn’t sign in. Try again."
  ),
  couldntSignTryAgainLater: text(
    "Не удалось выполнить вход. Попробуйте позже.",
    "Couldn’t sign in. Try again later."
  ),
  couldntUpdateTokenList: text(
    "Не удалось изменить список токенов.",
    "Couldn’t update the token list."
  ),
  couldntUpdateYourName: text("Не удалось обновить имя.", "Couldn’t update your name."),
  countsLabelsStatusesDatesDurations: text(
    "Счётчики, метки, статусы, даты, длительность и пояснения.",
    "Counts, labels, statuses, dates, durations and help text."
  ),
  createAnAccount: text("Создайте учётную запись", "Create an account"),
  createAndRevokeTokens: text("Создание и отзыв токенов", "Create and revoke tokens"),
  createApiToken: text("Создание API токена", "Create API token"),
  createUser: text("Создать пользователя", "Create user"),
  created: text("· Создан", "· Created"),
  creating: text("Создаём…", "Creating…"),
  currentPassword: text("Текущий пароль", "Current password"),
  currentSession: text("Текущая сессия", "Current session"),
  currentUser: text("Текущий пользователь", "Current user"),
  decreaseSize: message("Уменьшить: {0}", "Decrease size: {0}"),
  dontUseOwnPasswordAnother: text(
    "Не используйте свой пароль для другого пользователя.",
    "Don’t use your own password for another user."
  ),
  emailOrUsername: text("Email или логин", "Email or username"),
  endSession: text("Завершить сессию", "End session"),
  endSessionStartedOn: text("Завершить сессию от", "End the session that started on"),
  endTheCurrentSession: text("Завершить текущую сессию?", "End the current session?"),
  endingSessionsDoesntRevokeApi: text(
    "Завершение сессий не отзывает API-токены.",
    "Ending sessions doesn’t revoke API tokens."
  ),
  enterATokenName: text("Укажите название токена.", "Enter a token name."),
  enterFutureDateTime: text("Укажите дату и время в будущем.", "Enter a future date and time."),
  enterNewPassword8256: text(
    "Введите новый пароль длиной от 8 до 256 символов.",
    "Enter a new password with 8 to 256 characters."
  ),
  expiration: text("Срок действия", "Expiration"),
  expired: text("Истёк", "Expired"),
  expiredLowercase: text("истёк", "expired"),
  expires: text("Действует до", "Expires"),
  expiresWithValue: message("Срок действия до {0}", "Expires {0}"),
  exports: text("Экспорт", "Exports"),
  font: text("Шрифт", "Font"),
  hide: text("Скрыть", "Hide"),
  hidePassword: text("Скрыть пароль", "Hide password"),
  hideTokenValue: text("Скрыть значение токена", "Hide token value"),
  in180Days: text("через 180 дней", "in 180 days"),
  in30Days: text("через 30 дней", "in 30 days"),
  incorrectAdministratorPassword: text(
    "Неверный пароль администратора.",
    "Incorrect administrator password."
  ),
  incorrectCurrentPassword: text("Неверный текущий пароль.", "Incorrect current password."),
  increaseSize: message("Увеличить: {0}", "Increase size: {0}"),
  lastUsed: text("Использован", "Last used"),
  lastUsedAt: message("· Последнее использование {0}", "· Last used {0}"),
  launchTestProjectOrDialog: text(
    "Название запуска, теста, проекта или диалога.",
    "Launch, test, project or dialog title."
  ),
  leaveDateBlankCreateToken: text(
    "Оставьте дату пустой, чтобы создать бессрочный токен.",
    "Leave the date blank to create a token that never expires."
  ),
  listRowsButtonsFieldsDescriptions: text(
    "Строки списков, кнопки, поля и описания.",
    "List rows, buttons, fields and descriptions."
  ),
  listTokens: text("Просмотр списка токенов", "List tokens"),
  loadingPersonalTokens: text("Загружаем личные токены…", "Loading personal tokens…"),
  localConsole: text("Локальная консоль", "Local console"),
  myProfile: text("Мой профиль", "My profile"),
  nameMustBeLeastTwo: text(
    "В имени должно быть не меньше двух символов.",
    "Your name must be at least two characters long."
  ),
  nameSaved: text("Имя сохранено.", "Name saved."),
  neverExpires: text("Без срока действия", "Never expires"),
  newPassword: text("Новый пароль", "New password"),
  newPasswordMustBeDifferent: text(
    "Новый пароль должен отличаться от текущего.",
    "Your new password must be different from your current password."
  ),
  newToken: text("Новый токен", "New token"),
  noOtherActiveUsers: text("Других активных пользователей нет.", "No other active users."),
  noPersonalTokensMessage: text("Личных токенов пока нет.", "No personal tokens yet."),
  noPersonalTokensYet: text("Личных токенов пока нет", "No personal tokens yet"),
  noProjectTokensYet: text("Токены проекта ещё не созданы", "No project tokens yet"),
  tokenRequiresMember: text(
    "Для создания токена нужен активный участник проекта.",
    "Add an active project member to create a token."
  ),
  noResultsFound: text("Ничего не найдено", "No results found"),
  pageTitles: text("Заголовки экранов", "Page titles"),
  password: text("Пароль", "Password"),
  passwordChange: text("Смена пароля", "Change password"),
  passwordChangedAllOtherSessions: text(
    "Пароль изменён. Остальные сессии завершены.",
    "Password changed. All other sessions have ended."
  ),
  passwordChangedAllSessionsUser: text(
    "Пароль изменён. Все сессии пользователя завершены.",
    "Password changed. All sessions for this user have ended."
  ),
  passwordsDontMatch: text("Пароли не совпадают.", "Passwords don’t match."),
  permissions: text("Права", "Permissions"),
  personalInformation: text("Личные данные", "Personal information"),
  personalToken: text("Личный токен", "Personal token"),
  personalTokenCount: text("Личные токены (", "Personal tokens ("),
  personalTokenCreated: text("Личный токен создан", "Personal token created"),
  personalTokenName: text("Название личного токена", "Personal token name"),
  personalTokens: text("Личные токены", "Personal tokens"),
  pleaseWait: text("Подождите…", "Please wait…"),
  profileSection: text("Раздел профиля", "Profile section"),
  profileSections: text("Разделы профиля", "Profile sections"),
  projectApiTokens: text("API токены проекта", "Project API tokens"),
  projectTokenCreated: text("Токен проекта создан", "Project token created"),
  read: text("Чтение", "Read"),
  registrationUnavailableContactAdministrator: text(
    "Регистрация недоступна. Обратитесь к администратору.",
    "Registration is unavailable. Contact your administrator."
  ),
  resetPassword: text("Сбросить пароль", "Reset password"),
  revoke: text("Отозвать", "Revoke"),
  revokeNamedPersonalToken: message("Отозвать личный токен {0}", "Revoke personal token {0}"),
  revokePersonalToken: text("Отозвать личный токен", "Revoke personal token"),
  revokeToken: message("Отозвать токен {0}", "Revoke token {0}"),
  revokeTokenAction: text("Отозвать токен", "Revoke token"),
  revokeTokenPrefix: text("Отозвать токен «", "Revoke token «"),
  revoked: text("Отозван", "Revoked"),
  revokedLowercase: text("отозван", "revoked"),
  revokedOn: text("Дата отзыва", "Revoked on"),
  revoking: text("Отзываем…", "Revoking…"),
  saveTokenNowYouWont: text(
    "Сохраните токен сейчас. После закрытия его нельзя будет посмотреть снова.",
    "Save the token now. You won’t be able to view it again after closing this dialog."
  ),
  searchByNameOrEmail: text("Поиск по имени или почте", "Search by name or email"),
  sectionContent: text("Содержимое раздела", "Section content"),
  sectionHeadings: text("Заголовки разделов", "Section headings"),
  selectLeastOnePermission: text(
    "Выберите хотя бы одно право доступа",
    "Select at least one permission"
  ),
  serverDidntConfirmOperationRefresh: text(
    "Сервер не подтвердил операцию. Обновите список. Если токен создан, но вы не получили его значение, отзовите его.",
    "The server didn’t confirm the operation. Refresh the list. If the token was created but you didn’t receive its value, revoke it."
  ),
  serverDidntConfirmTokenRevocation: text(
    "Сервер не подтвердил отзыв токена. Обновите список и проверьте его статус.",
    "The server didn’t confirm the token revocation. Refresh the list and check the token’s status."
  ),
  session: text("Сессия", "Session"),
  sessionAlreadyEnded: text("Сессия уже завершена.", "This session has already ended."),
  sessionEnded: text("Сессия завершена.", "Session ended."),
  sessions: text("Сессии", "Sessions"),
  showPassword: text("Показать пароль", "Show password"),
  signIn: text("Войти", "Sign in"),
  signInTab: text("Вход", "Sign in"),
  signOut: text("Выйти", "Sign out"),
  signOutEverywhere: text("Выйти везде", "Sign out everywhere"),
  signOutOnAllDevices: text("Выйти со всех устройств", "Sign out on all devices"),
  signUp: text("Регистрация", "Sign up"),
  signWorkspace: text("Войдите в рабочее пространство", "Sign in to your workspace"),
  signedIn: text("Вход выполнен", "Signed in"),
  supportingText: text("Вспомогательный текст", "Supporting text"),
  tabPanelSectionGroupTable: text(
    "Названия вкладок, панелей, секций, групп и таблиц.",
    "Tab, panel, section, group and table titles."
  ),
  testhistoryUsers: text("Пользователи TestHistory", "TestHistory users"),
  textSize: text("Размер текста", "Text size"),
  textSizeWithValue: message("{0}, размер", "{0}, text size"),
  theseFourTextSizesApply: text(
    "Четыре размера применяются ко всему интерфейсу и сохраняются для вашего профиля.",
    "These four text sizes apply across the interface and are saved to your profile."
  ),
  tokenCreated: text("Токен создан", "Token created"),
  until: message("до {0}", "until {0}"),
  uploads: text("Загрузки", "Uploads"),
  userCreated: text("Пользователь создан", "User created"),
  userNoLongerAvailable: text(
    "Пользователь больше недоступен.",
    "This user is no longer available."
  ),
  validity: text("Действует", "Validity"),
  value27Tests: text("27 тестов", "27 tests"),
  value8To256Characters: text("От 8 до 256 символов", "8 to 256 characters"),
  viewProfile: text("Просмотр профиля", "View profile"),
  willEndAllSessionsUser: text(
    "Все сессии этого пользователя завершатся. Передайте новый пароль лично.",
    "This will end all sessions for this user. Give them the new password in person."
  ),
  write: text("Запись", "Write"),
  youllStaySignedHereAfter: text(
    "После смены пароля вы останетесь в этой сессии. На других устройствах потребуется войти заново.",
    "You’ll stay signed in here after changing your password. You’ll need to sign in again on other devices."
  ),
  yourAdministratorPassword: text("Ваш пароль администратора", "Your administrator password")
} as const;
