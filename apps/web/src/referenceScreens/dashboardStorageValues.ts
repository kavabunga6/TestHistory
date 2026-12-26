// v1 dashboards store these identifiers as strings. The aggregate API and existing
// preferences use the same values regardless of the interface language.
export const storedResultsEntity = "Результаты тестов";

export const storedMetrics = {
  count: "Количество",
  passRate: "Доля успешных",
  averageDuration: "Средняя длительность",
  retryCount: "Количество ретраев",
  legacyPassRate: "Успешность",
  legacyDuration: "Длительность"
} as const;

export const storedDefaultTitles = {
  passRate: "Успешность запуска",
  statuses: "Распределение статусов",
  slowTests: "Самые долгие тесты",
  previousPassRate: "Успешность среза",
  previousSlowTests: "Медленные и рисковые тесты"
} as const;

// Also used as a fallback group key by the v1 aggregate API.
export const unspecifiedGroup = "Не задано";
