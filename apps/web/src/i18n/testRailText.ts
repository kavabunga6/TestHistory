import { text } from "./language.js";

export const testRailText = {
  created: text("Создано", "Created"),
  downloadJson: text("Скачать JSON", "Download JSON"),
  foldersToUpdate: text("Папки к изменению", "Folders to update"),
  foldersUpdated: text("Изменено папок", "Folders updated"),
  resultRecords: text("Записи результатов", "Result records"),
  sharedSteps: text("Общие шаги", "Shared steps"),
  testhistoryCouldntProcessBatchCheck: text(
    "Не удалось обработать пакет в TestHistory. Проверьте журнал API и доступность хранилища.",
    "TestHistory couldn’t process the batch. Check the API log and make sure storage is available."
  ),
  unchanged: text("Без изменений", "Unchanged"),
  updated: text("Обновлено", "Updated")
} as const;
