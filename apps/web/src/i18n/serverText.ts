import { text, message } from "./language.js";
export const serverText = {
  ageSince: text("Возраст копии", "Backup age"),
  volume: text("Свободно для копий", "Free on backup volume"),
  multipartCleanup: text("Отмена загрузок S3", "S3 upload cancellations"),
  multipartCounts: message(
    "Повторных запросов ({0}), без подтверждения ({1})",
    "Retries ({0}), unconfirmed ({1})"
  ),
  checkMultipart: text(
    "Проверьте незавершённые загрузки в S3.",
    "Check incomplete multipart uploads in S3."
  ),
  ingress: text("Приём данных", "Incoming bodies"),
  overloaded: text("Отклонено при приёме", "Rejected on arrival"),
  runtime: text("Процесс сервера", "Server process"),
  cpu: text("Загрузка CPU", "CPU usage"),
  oneCore: text("100% соответствует одному ядру", "100% equals one core"),
  lag: text("Задержка цикла событий, p95", "Event loop delay, p95"),
  uptime: text("Время работы", "Uptime"),
  file: text("Файловое хранилище", "File storage"),
  postgres: text("База PostgreSQL", "PostgreSQL database"),
  inMemory: text("Хранилище в памяти", "In-memory storage"),
  days: message("{0} дн.", "{0} d"),
  hours: message("{0} ч", "{0} h"),
  disk: text("Свободно на диске", "Free disk space"),
  spool: text("Свободно для загрузок", "Free on upload volume"),
  snapshot: text("Снимок базы", "Database snapshot"),
  writable: text("Запись доступна", "Writable"),
  unwritable: text("Сбой записи", "Write error"),
  migrations: text("Не все миграции применены", "Incomplete migrations"),
  lastFailure: text("Последний сбой записи", "Last write failure"),
  memory: text("Память процесса (RSS)", "Process memory (RSS)"),
  heap: text("Куча JavaScript", "JavaScript heap"),
  external: text("Внешняя память", "External memory"),
  buffers: text("Из неё под буферы", "Buffers within external memory"),
  queue: text("Загрузка отчётов", "Report ingestion"),
  reserved: text("Зарезервировано", "Reserved"),
  peak: text("Пиковое значение", "Peak"),
  open: text("Открытые сессии", "Open sessions"),
  received: text("Получено данных", "Received data"),
  processing: text("В обработке", "Processing"),
  active: text("Активные операции", "Active operations"),
  refused: text("Отклонено по лимиту", "Capacity rejections"),
  waiting: text("Ожидание в очереди", "Oldest queued job"),
  timings: text("Скорость обработки", "Processing times"),
  sample: text("Замеров", "Samples"),
  total: text("Всего", "Total"),
  duration: text("Длительность", "Duration"),
  receive: text("Приём файлов", "Receiving files"),
  commit: text("Фиксация загрузки", "Committing uploads"),
  process: text("Обработка", "Processing"),
  download: text("Выдача файлов", "File downloads"),
  backup: text("Резервные копии", "Backups"),
  start: text("Создать копию", "Create backup"),
  accepted: text(
    "Сервер принял задание. Здесь появится результат проверки восстановления.",
    "Backup accepted. Recovery check results will appear here."
  ),
  setup: text(
    "Укажите на сервере каталог копий и файл ключа шифрования.",
    "Configure a backup directory and encryption key file on the server."
  ),
  schedule: text("Интервал", "Interval"),
  manual: text("Вручную", "Manual"),
  next: text("Следующая копия", "Next backup"),
  last: text("Последняя проверенная копия", "Last verified backup"),
  notYet: text("Проверенных копий пока нет.", "No verified backups yet."),
  verified: text("Восстановление проверено", "Restore verified"),
  objects: text("Файлов", "Files"),
  size: text("Объём файлов в хранилище", "Stored file size"),
  source: text("Исходный объём файлов", "Original file size"),
  minutes: message("{0} мин", "{0} min"),
  backupStateDisabled: text("Отключено", "Disabled"),
  backupStateIdle: text("Готово", "Ready"),
  backupStateCapture: text("Создание копии", "Backing up"),
  backupStateVerify: text("Проверка восстановления", "Verifying restore"),
  backupStateFailed: text("Сбой", "Failed"),
  backupErrorConfiguration: text(
    "Проверьте конфигурацию копирования и ключ.",
    "Check backup settings and encryption key."
  ),
  backupErrorStorage: text(
    "Проверьте доступ и свободное место в хранилище.",
    "Check storage access and available space."
  ),
  backupErrorVerification: text(
    "Не удалось восстановить копию. Проверьте её перед использованием.",
    "Restore failed. Verify the backup before using it."
  ),
  backupErrorCancelled: text("Копирование остановлено.", "Backup stopped."),
  allProjects: text("Все проекты", "All projects"),
  type: text("Тип файла", "File type"),
  age: text("Не моложе, дней", "Minimum age in days"),
  calculate: text("Рассчитать", "Calculate"),
  policy: text(
    "Действует срок хранения проекта. Здесь можно только увеличить срок. Расчёт ничего не удаляет.",
    "Project retention still applies. You can only extend it here. The preview does not delete anything."
  ),
  none: text("Вложений по этим условиям нет.", "No attachments match these filters."),
  protected: text("Защищено", "Protected"),
  allFiles: text("Всего файлов", "Total files"),
  protectionFor: message(
    "Причины защиты файлов ({0}) — {1}, {2}",
    "Reasons for protecting files ({0}) — {1}, {2}"
  ),
  eligibleTotal: message(
    "Всего можно удалить файлов ({0}) объёмом {1}.",
    "A total of {0} files ({1}) are eligible for cleanup."
  ),
  selected: text("К удалению", "Selected"),
  space: text("Освободится", "Reclaimable"),
  bytes: text("Объём", "Size"),
  plan: text("План очистки", "Cleanup plan"),
  cleanupCheck: message(
    "Проверяем копию перед удалением файлов ({0}). Можно закрыть вкладку и вернуться позже.",
    "Verifying the backup before deleting {0} files. You can close the tab and return later."
  ),
  statusUnavailable: text(
    "Не удалось проверить состояние очистки. Удаление недоступно до следующей успешной проверки.",
    "Could not check the cleanup status. Deletion is unavailable until the check succeeds."
  ),
  cleanupUnknown: text(
    "Результат очистки не подтверждён. Проверьте состояние сервера и повторите расчёт, прежде чем отправлять новый запрос.",
    "Cleanup outcome unknown. Check the server and recalculate before issuing another request."
  ),
  lastCleanup: message("Последняя очистка, {0}", "Last cleanup, {0}"),
  planTime: message(
    "План действителен {0} минут. За один раз можно удалить до {1} файлов.",
    "The plan is valid for {0} minutes. You can delete up to {1} files at a time."
  ),
  backupRequired: text(
    "Нужна проверенная копия с этими файлами. Создайте её и повторите расчёт.",
    "A verified backup containing these files is required. Create one and recalculate."
  ),
  planChanged: text(
    "План устарел или данные изменились. Повторите расчёт.",
    "The plan expired or data changed. Recalculate before proceeding."
  ),
  confirm: text("Удалить вложения", "Delete attachments"),
  warning: message(
    "Будут удалены файлы ({0}) объёмом {1}. Сервер повторно проверит план и резервную копию. Восстановить файлы можно будет только из копии.",
    "This will remove {0} files ({1}). The server will recheck the plan and backup. Files can only be restored from a backup."
  ),
  removed: message(
    "Удалено файлов — {0}. Освобождено {1}.",
    "Deleted {0} files and reclaimed {1}."
  ),
  pending: message(
    "Вложения ({0}) исключены из отчётов. Сервер завершит очистку хранилища в фоне.",
    "Removed {0} attachments from reports. Storage cleanup will continue in the background."
  ),
  typesImage: text("Изображения", "Images"),
  typesVideo: text("Видео", "Video"),
  typesText: text("Текст и журналы", "Text and logs"),
  typesArchive: text("Архивы", "Archives"),
  typesOther: text("Прочее", "Other"),
  excludedActive: text("В работе", "In use"),
  excludedUnlinked: text("Связь не подтверждена", "Unverified reference"),
  excludedShared: text("Общие файлы", "Shared files"),
  excludedDiagnostic: text("Диагностика", "Diagnostics"),
  excludedRetained: text("Срок не истёк", "Retained")
};
