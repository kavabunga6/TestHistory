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
    "Сервер занят копированием или проверкой. Дождитесь завершения.",
    "A backup or check is in progress. Wait for it to finish."
  ),
  saved: text("Расписание сохранено", "Schedule saved"),
  verify: text("Проверить восстановление", "Test restore"),
  isolated: text(
    "Проверка восстанавливает последнюю копию во временном хранилище. Рабочие данные не меняются.",
    "The latest backup is restored in temporary storage. Live data stays unchanged."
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
