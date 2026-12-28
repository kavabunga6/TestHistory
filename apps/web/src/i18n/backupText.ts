import { message, text } from "./language.js";

export const backupText = {
  title: text("Расписание резервных копий", "Backup schedule"),
  configure: text("Настроить расписание", "Set schedule"),
  change: text("Изменить расписание", "Edit schedule"),
  automation: text("Расписание", "Schedule"),
  frequency: text("Периодичность", "Frequency"),
  manual: text("Только вручную", "Manual only"),
  daily: text("Ежедневно", "Daily"),
  weekly: text("Еженедельно", "Weekly"),
  interval: text("С интервалом", "At intervals"),
  cron: text("По выражению Cron", "Cron"),
  expression: text("Выражение Cron", "Cron expression"),
  cronFields: text(
    "Минуты · Часы · День месяца · Месяц · День недели",
    "Minute · Hour · Day of month · Month · Day of week"
  ),
  forExample: text("Например,", "For example,"),
  cronExample: text("— по будням в 03:00", "runs at 03:00 on weekdays"),
  upcoming: text("Ближайшие запуски", "Upcoming backups"),
  checking: text("Рассчитываем время запуска…", "Calculating run times…"),
  previewFailed: text("Не удалось проверить расписание.", "Could not check the schedule."),
  cronSyntax: text(
    "Введите пять полей без секунд и команды.",
    "Enter five fields without seconds or a command."
  ),
  cronLength: message(
    "В выражении Cron должно быть не больше {0} символов.",
    "Use at most {0} characters in the cron expression."
  ),
  cronMinute: text("Проверьте минуты (0–59).", "Check the minute field (0–59)."),
  cronHour: text("Проверьте часы (0–23).", "Check the hour field (0–23)."),
  cronMonthDay: text("Проверьте день месяца (1–31).", "Check the day of the month (1–31)."),
  cronMonth: text("Проверьте месяц (1–12 или JAN–DEC).", "Check the month (1–12 or JAN–DEC)."),
  cronWeekDay: text(
    "Проверьте день недели (0–7 или SUN–SAT).",
    "Check the weekday (0–7 or SUN–SAT)."
  ),
  cronDate: text(
    "Такой даты нет. Проверьте день и месяц.",
    "This date does not exist. Check the day and month."
  ),
  cronTimeZone: text(
    "Сервер не поддерживает этот часовой пояс.",
    "The server does not support this time zone."
  ),
  repeat: text("Интервал", "Interval"),
  unit: text("Единица времени", "Time unit"),
  minutes: text("Минуты", "Minutes"),
  hours: text("Часы", "Hours"),
  days: text("Дни", "Days"),
  each: message("Раз в {0}", "Every {0}"),
  dailyAt: message("Ежедневно в {0}", "Daily at {0}"),
  weeklyAt: message("Еженедельно, {0} в {1}", "Weekly, {0} at {1}"),
  weekday: text("День недели", "Day of week"),
  time: text("Время запуска", "Start time"),
  zone: text("Часовой пояс", "Time zone"),
  retention: text("Срок хранения", "Retention"),
  retentionDays: text("Срок хранения, дней", "Retention in days"),
  unlimited: text("Без ограничения", "No expiry"),
  manualHint: text(
    "Автоматическое создание и удаление копий отключено. Копию можно создать вручную в любой момент.",
    "Automatic backups and expiry are off. You can still create backups manually."
  ),
  keepAll: text(
    "Оставьте срок пустым, чтобы хранить все копии. Ручные копии всегда сохраняются.",
    "Leave retention blank to keep all backups. Manual backups are always kept."
  ),
  expires: text(
    "Сервер удалит старые автоматические копии только после успешной проверки новой. Ручные копии сохранятся.",
    "Older automatic backups expire only after a new scheduled backup passes its restore check. Manual backups are kept."
  ),
  bounds: message("Введите целое число от 1 до {0}.", "Enter a whole number from 1 to {0}."),
  timeRequired: text("Укажите время запуска.", "Enter a start time."),
  conflict: text(
    "Расписание уже изменили. Закройте форму и откройте её снова, чтобы увидеть новые настройки.",
    "The schedule has changed. Close and reopen the form to see the latest settings."
  ),
  invalid: text(
    "Проверьте расписание, часовой пояс и срок хранения.",
    "Check the schedule, time zone and retention."
  ),
  saveFailed: text(
    "Не удалось сохранить расписание. Проверьте права на запись в каталог копий.",
    "Could not save the schedule. Check write access to the backup directory."
  ),
  busy: text(
    "С копиями уже идёт работа. Дождитесь завершения операции.",
    "Another backup operation is in progress. Wait for it to finish."
  ),
  saved: text("Расписание сохранено", "Schedule saved"),
  verify: text("Проверить восстановление", "Test restore"),
  isolated: text(
    "Проверка восстанавливает копию во временном хранилище. Рабочие данные не меняются.",
    "The backup is restored in temporary storage. Live data stays unchanged."
  ),
  history: text("История копий", "Backup history"),
  created: text("Создана", "Created"),
  scheduled: text("По расписанию", "Scheduled"),
  onDemand: text("Вручную", "Manual"),
  latestBadge: text("Последняя", "Latest"),
  size: text("Объём данных", "Data size"),
  fileCount: message("Файлов ({0})", "Files ({0})"),
  restoreCheck: text("Проверка восстановления", "Restore test"),
  checkAction: text("Проверить", "Test restore"),
  initial: text("При создании", "At creation"),
  passed: text("Пройдена", "Passed"),
  notPassed: text("Не пройдена", "Failed"),
  running: text("Проверяем…", "Checking…"),
  downloadHint: text(
    "Копии скачиваются в зашифрованном TAR-архиве. Для восстановления нужен отдельный ключ.",
    "Downloads contain encrypted backup files in a TAR archive. Recovery requires the separate key."
  ),
  actionFor: message("{0} — копия от {1}", "{0} — backup from {1}"),
  deleteTitle: text("Удалить резервную копию?", "Delete backup?"),
  deleteBody: message(
    "Копия от {0} ({1}) будет удалена с сервера без возможности отмены. Рабочие данные сохранятся.",
    "The backup from {0} ({1}) will be permanently deleted from the server. Live data will be preserved."
  ),
  onlyCopy: text("Это единственная доступная копия.", "This is the only available backup."),
  checkOther: text(
    "Перед удалением убедитесь, что у вас есть другая проверенная копия.",
    "Make sure you have another verified backup before deleting this one."
  ),
  deleted: message("Копия от {0} удалена.", "Deleted the backup from {0}."),
  missing: text(
    "Копия удалена или заменена. Обновите список.",
    "This backup was removed or replaced. Refresh the list."
  ),
  unavailable: message(
    "На этой странице есть незавершённые или недоступные копии ({0}). Если создание завершилось, проверьте хранилище и ключ.",
    "Incomplete or unavailable backups on this page ({0}). If creation has finished, check storage and the key."
  ),
  cannotRead: text(
    "Не удалось прочитать копию. Проверьте архив и права доступа.",
    "Could not read the backup. Check the archive and access permissions."
  ),
  deleteFailed: text(
    "Не удалось подтвердить удаление. Обновите список и проверьте каталог копий.",
    "Could not confirm deletion. Refresh the list and check the backup directory."
  ),
  verified: message(
    "Восстановление проверено {0}. Длительность {1}.",
    "Restore tested on {0} in {1}."
  ),
  failed: message("Проверка восстановления не пройдена {0}.", "Restore test failed on {0}."),
  initialCheck: text("Проверка при создании", "Initial restore check"),
  latest: text("Последняя копия", "Latest backup"),
  removed: message("Удалено просроченных копий ({0})", "Expired backups removed ({0})"),
  removalFailed: message(
    "Не удалось завершить очистку старых копий. Ошибок ({0}). Проверьте каталог копий.",
    "Some old backups could not be removed. Errors ({0}). Check the backup directory."
  )
};
