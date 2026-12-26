import { searchable } from "./language.js";
export const statusText = {
  broken: searchable("Сломан", "Broken"),
  closed: searchable("Закрыт", "Closed"),
  failed: searchable("Провален", "Failed"),
  open: searchable("Открыт", "Open"),
  passed: searchable("Пройден", "Passed"),
  quarantine: searchable("Карантин", "Quarantine"),
  skipped: searchable("Пропущен", "Skipped"),
  unknown: searchable("Неизвестен", "Unknown"),
  successful: searchable("Успешный", "Passed")
} as const;
