import { message, text } from "./language.js";

export const defectsText = {
  defectCluster: text("Группа дефектов", "Defect cluster"),
  backToDefects: text("К списку дефектов", "Back to defects"),
  cannotCheckDefectQuarantineHistory: text(
    "Не удалось проверить историю карантина дефектов.",
    "Could not check the defect quarantine history."
  ),
  cannotLoadDefectQuarantineStatus: text(
    "Не удалось загрузить состояние карантина дефектов.",
    "Could not load the defect quarantine status."
  ),
  changeSearchSeeRelatedDefects: text(
    "Измените поиск, чтобы увидеть связанные дефекты.",
    "Change your search to see related defects."
  ),
  checkLinkOrSelectDefect: text(
    "Проверьте ссылку или выберите дефект из списка.",
    "Check the link or select a defect from the list."
  ),
  closed: text("ЗАКРЫТ", "CLOSED"),
  copyDefectDescription: text("Скопировать описание дефекта", "Copy defect description"),
  copyDefectId: text("Скопировать ID дефекта", "Copy defect ID"),
  copyFailureReason: text("Скопировать причину сбоя", "Copy failure reason"),
  copyTestCaseId: text("Скопировать ID тест-кейса", "Copy test case ID"),
  critical: text("Критичная", "Critical"),
  defectDescription: text("Описание дефекта", "Defect description"),
  defectDetails: text("Детали дефекта", "Defect details"),
  defectList: text("Список дефектов", "Defect list"),
  defectNotFound: text("Дефект не найден", "Defect not found"),
  defectsFound: message("Найдено дефектов: {0}", "Defects found: {0}"),
  defectsInProject: message("{0} дефектов в проекте: {1}", "{0} defects in project: {1}"),
  dragResizeList: text("Потяните, чтобы изменить ширину списка", "Drag to resize the list"),
  firstSeen: text("Впервые", "First seen"),
  highestTestSeverity: text("Макс. серьёзность тестов", "Highest test severity"),
  lastSeen: text("Последний раз", "Last seen"),
  low: text("Низкая", "Low"),
  noDefectsFound: text("Дефекты не найдены", "No defects found"),
  noLaunchInformation: text("Нет информации о запусках", "No launch information"),
  noLinkedTestCases: text("· Нет связанных кейсов", "· No linked test cases"),
  noTestResults: text("Нет результатов тестов", "No test results"),
  normal: text("Обычная", "Normal"),
  open: text("ОТКРЫТ", "OPEN"),
  ownerTags: text("Владелец / теги", "Owner / tags"),
  rawResultsLocalPathsStorage: text(
    "Исходные данные результата, локальные пути, ссылки хранения, токены и подписанные ссылки не отображаются.",
    "Raw results, local paths, storage references, tokens and signed links are hidden."
  ),
  removeDefectFromActiveLinks: text(
    "Удалить дефект из активных связей, сохранив его в истории тестов",
    "Remove the defect from active links and keep it in test history"
  ),
  resizeDefectList: text("Изменить ширину списка дефектов", "Resize defect list"),
  selectDefectView: text("Выберите дефект для отображения", "Select a defect to view"),
  selectedDefectInformation: text("Информация о выбранном дефекте", "Selected defect information"),
  selectedDefectOnAnotherPage: text(
    "Выбранный дефект вне текущей страницы",
    "Selected defect is on another page"
  ),
  testOwners: text("Владельцы тестов", "Test owners")
} as const;
