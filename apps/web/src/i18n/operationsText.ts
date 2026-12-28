import { text, message } from "./language.js";
export const operationsText = {
  jobs: text("Журнал заданий", "Job history"),
  server: text("Сервер и копии", "Server & backups"),
  storage: text("Очистка вложений", "Attachment cleanup"),
  jobsHint: text(
    "Импорт отчётов, переезды, задания CI и уведомления текущего проекта",
    "Report uploads, migrations, CI jobs and deliveries in this project"
  ),
  serverHint: text(
    "Ресурсы сервера, обработка отчётов и проверка восстановления данных",
    "Server resources, report processing and recovery checks"
  ),
  storageHint: text(
    "Проверьте объём вложений и срок хранения перед удалением",
    "Review attachment sizes and retention periods before deleting files"
  ),
  denied: text(
    "Этот раздел доступен только администратору.",
    "Only administrators can access this section."
  ),
  noProject: text("Выберите проект в боковом меню.", "Select a project in the sidebar."),
  unavailable: text(
    "Не удалось получить данные. Обновите страницу.",
    "Could not load data. Refresh the page."
  ),
  writeFailed: text(
    "Не удалось подтвердить действие. Проверьте текущее состояние перед повтором.",
    "Could not confirm the action. Check the current state before trying again."
  ),
  stale: text("Задание изменилось. Обновите журнал.", "This job has changed. Refresh the history."),
  part: message("Пакет {0}", "Batch {0}"),
  action: text("Действие", "Action"),
  status: text("Статус", "Status"),
  progress: text("Прогресс", "Progress"),
  updated: text("Обновлено", "Updated"),
  started: text("Создано", "Created"),
  kind: text("Тип задания", "Job type"),
  allKinds: text("Все типы заданий", "All job types"),
  task: text("Задание", "Job"),
  details: text("Подробнее", "Details"),
  noJobs: text("Заданий пока нет", "No jobs yet"),
  noMatches: text("По этим фильтрам ничего не найдено", "No matches for these filters"),
  reset: text("Сбросить фильтры", "Reset filters"),
  limited: message(
    "В журнале показано до {0} последних заданий каждого типа.",
    "Showing up to {0} recent jobs of each type."
  ),
  openLaunch: text("Открыть запуск", "Open launch"),
  openCi: text("Перейти в CI", "Open CI"),
  openRail: text("Открыть переезд", "Open migration"),
  resumeCli: text(
    "Продолжите загрузку через CLI с тем же файлом состояния.",
    "Resume the upload in the CLI with the same checkpoint file."
  ),
  connectRail: text(
    "Для продолжения откройте переезд и подключите TestRail.",
    "Open the migration and reconnect TestRail to continue."
  ),
  download: text("Скачать журнал JSON", "Download JSON log"),
  diagnostics: text(
    "Журнал без имён файлов, адресов и содержимого запросов",
    "Log without file names, URLs or request content"
  ),
  noEvents: text("Замечаний и ошибок нет.", "No warnings or errors."),
  omitted: message("Более ранних записей вне журнала — {0}.", "{0} earlier entries omitted."),
  attempts: text("Попытки", "Attempts"),
  nextTry: text("Следующая попытка", "Next attempt"),
  stage: text("Этап", "Stage"),
  taskId: text("Идентификатор задания", "Job ID"),
  copyId: text("Скопировать ID задания", "Copy job ID"),
  responseCode: text("Код HTTP", "HTTP status"),
  resume: text("Продолжить", "Resume"),
  pause: text("Приостановить", "Pause"),
  retry: text("Повторить отправку", "Retry delivery"),
  retryHint: text(
    "Сервер сделает одну дополнительную попытку. Если получатель не подтвердил прошлую доставку, он может получить уведомление повторно.",
    "The server will try once more. If the recipient did not acknowledge the previous delivery, they may receive a duplicate."
  ),
  pending: text(
    "Изменение принято. Статус обновится в журнале.",
    "Request accepted. Check the job history for updates."
  ),
  preview: text("Проверка", "Preview"),
  apply: text("Импорт", "Import"),
  unitChunks: text("Части", "Chunks"),
  unitFiles: text("Файлы", "Files"),
  unitStages: text("Этапы", "Stages"),
  kindsUpload: text("Загрузка отчёта", "Report upload"),
  kindsTestrail: text("Переезд из TestRail", "TestRail migration"),
  kindsCi: text("Задание CI", "CI job"),
  kindsDelivery: text("Доставка", "Delivery"),
  statesQueued: text("В очереди", "Queued"),
  statesRunning: text("В работе", "Running"),
  statesPaused: text("Приостановлено", "Paused"),
  statesCompleted: text("Завершено", "Completed"),
  statesPartial: text("С замечаниями", "With warnings"),
  statesFailed: text("Ошибка", "Failed"),
  statesCanceled: text("Отменено", "Canceled"),
  stagesReceive: text("Приём файлов", "Receiving files"),
  stagesParse: text("Обработка отчёта", "Processing report"),
  stagesAutomation: text("Автоматизация", "Automation"),
  stagesNotification: text("Уведомление", "Notification"),
  stagesIssue: text("Задача в трекере", "Tracker issue"),
  stagesCases: text("Тест-кейсы", "Test cases"),
  stagesAuthoring: text("Поля, шаблоны и шаги", "Fields, templates and steps"),
  stagesRuns: text("Планы, прогоны и результаты", "Plans, runs and results"),
  stagesDetails: text("Майлстоуны, пользователи и вложения", "Milestones, users and attachments"),
  stagesExtras: text("Дополнительные данные", "Additional data"),
  reasonsAccess: text("Отказ в доступе", "Access denied"),
  reasonsConnection: text("Не удалось подключиться", "Connection failed"),
  reasonsLimit: text("Превышен лимит", "Limit exceeded"),
  reasonsStorage: text("Ошибка хранилища", "Storage error"),
  reasonsData: text("Ошибка в данных", "Invalid data"),
  reasonsChecksum: text("Контрольная сумма не совпала", "Checksum mismatch"),
  reasonsCi: text("Ошибка задания CI", "CI job failed"),
  reasonsDelivery: text("Ошибка доставки", "Delivery failed"),
  reasonsExpired: text("Сессия истекла", "Session expired"),
  reasonsPaused: text("Запрошена пауза", "Pause requested"),
  reasonsCanceled: text("Задание отменено", "Job canceled"),
  reasonsWorker: text("Ожидание обработчика", "Waiting for a worker"),
  reasonsNotice: text("Замечание", "Warning"),
  reasonsRecovered: text("Задание восстановлено", "Job recovered"),
  reasonsFailure: text("Сбой обработки", "Processing failed")
};
