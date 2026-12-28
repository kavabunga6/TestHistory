import { text, message } from "./language.js";
export const stabilityText = {
  title: text("Стабильность", "Stability"),
  overview: text("Обзор", "Overview"),
  results: text("Отклонения", "Deviations"),
  allSignals: text("Все признаки", "All signals"),
  scope: message(
    "До {0} последних завершённых запусков. Ветки и наборы параметров сравниваются отдельно.",
    "Up to {0} recent closed launches. Each branch and parameter set is compared separately."
  ),
  signal: text("Признак", "Signal"),
  launches: text("Запуски", "Launches"),
  variants: text("Варианты тестов", "Test variants"),
  flakyResult: text("Нестабильный", "Flaky"),
  slowerResult: text("Замедление", "Slowdown"),
  flaky: text("Нестабильные", "Flaky"),
  slow: text("Замедлились", "Slower"),
  recovered: text("Успех после повтора", "Passed on retry"),
  query: text("Тест, ветка, владелец", "Test, branch, owner"),
  test: text("Тест", "Test"),
  attempts: text("Повторы", "Retries"),
  changes: message("Смены статуса\u00a0({0})", "Status changes\u00a0({0})"),
  recoveries: message("Успех после повтора\u00a0({0})", "Passed on retry\u00a0({0})"),
  failures: text("Сбои", "Failures"),
  latest: text("Последнее время", "Latest duration"),
  median: text("Медиана", "Median"),
  basis: message("Замеров ({0})", "Samples ({0})"),
  explanation: text("Как определяются отклонения", "How signals are calculated"),
  rule: message(
    "Тест считается нестабильным, если статус изменился хотя бы {0} раза, повтор после сбоя прошёл успешно или в отчёте есть пометка flaky. В каждом запуске учитываем последний вердикт теста.",
    "A test is flaky if it switches outcome at least {0} times, recovers on retry or is marked flaky in the report. Each launch contributes its last verdict."
  ),
  durationRule: message(
    "Замедление фиксируется, если последний успешный результат дольше медианы минимум в {0} раза и на {1} мс. Для сравнения нужны минимум {2} предыдущих успешных замера.",
    "A slowdown requires a passing result at least {0} times the median and at least {1} ms slower. The baseline requires at least {2} previous passing durations."
  ),
  healthy: text(
    "В выборке нет нестабильных тестов и замедлений.",
    "No flakiness or slowdowns in this sample."
  ),
  noData: text(
    "Для анализа нужны завершённые запуски с результатами.",
    "Close a launch with test results to see stability signals."
  )
};
