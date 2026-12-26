import { text } from "./language.js";

export const caseFieldsText = {
  acceptance: text("Приёмочный", "Acceptance"),
  actionsExpectedResultsWillBecome: text(
    "Действия и ожидания станут одним текстовым блоком. До изменения текста можно переключиться обратно и вернуть отдельные шаги.",
    "Actions and expected results will become a single block of text. You can switch back and restore individual steps until you edit that text."
  ),
  addField: text("Добавить поле", "Add field"),
  addLinkOrIssue: text("Добавить ссылку или задачу", "Add link or issue"),
  addLinkOrIssueEnter: text("Добавить ссылку или задачу (Enter)", "Add link or issue (Enter)"),
  addUp50LinksOr: text(
    "Можно добавить до 50 ссылок или задач по 1 000 символов.",
    "You can add up to 50 links or issues with up to 1,000 characters each."
  ),
  archive: text("В архив «", "Archive «"),
  assignToMe: text("На меня", "Assign to me"),
  automated: text("Автоматизирован", "Automated"),
  backToLibrary: text("Назад в библиотеку", "Back to library"),
  basicFields: text("Основные поля", "Basic fields"),
  cannotLoadProjectLibrary: text(
    "Не удалось загрузить библиотеку проекта.",
    "Could not load the project library."
  ),
  cannotUpdateLibraryCheckFields: text(
    "Не удалось обновить библиотеку. Проверьте поля и повторите попытку.",
    "Could not update the library. Check the fields and try again."
  ),
  checkValueLimit5000: text(
    "Проверьте значение. Допускается до 5 000 символов.",
    "Check the value. The limit is 5,000 characters."
  ),
  chooseDifferentNameUp120: text(
    "Выберите другое название до 120 символов.",
    "Choose a different name of up to 120 characters."
  ),
  closeLibrary: text("Закрыть библиотеку", "Close library"),
  component: text("Компонент", "Component"),
  critical: text("Критический", "Critical"),
  customFields: text("Дополнительные поля", "Custom fields"),
  default: text("· По умолчанию", "· Default"),
  deleteField: text("Удалить поле", "Delete field"),
  edit: text("Изменить «", "Edit «"),
  enterAFieldName: text("Укажите название поля.", "Enter a field name."),
  enterSectionOrSelectGeneral: text(
    "Укажите раздел или выберите «Общее».",
    "Enter a section or select “General”."
  ),
  environment: text("Окружение", "Environment"),
  expectedResult: text("Ожидание —", "Expected result —"),
  fieldNameAlreadyExistsEnter: text(
    "Такое поле уже есть. Укажите другое название.",
    "A field with this name already exists. Enter a different name."
  ),
  fieldValue: text("Значение поля", "Field value"),
  fields: text("· Полей", "· Fields"),
  functional: text("Функциональный", "Functional"),
  general: text("Общее", "General"),
  high: text("Высокий", "High"),
  includingExpectedResultsBringsText: text(
    "Вместе с ожиданиями текст превышает 50 000 символов. Сократите сценарий или оставьте пошаговый шаблон.",
    "Including the expected results brings the text over 50,000 characters. Shorten the scenario or keep the step-by-step template."
  ),
  insert: text("Вставить", "Insert"),
  integration: text("Интеграционный", "Integration"),
  keepSteps: text("Оставить шаги", "Keep steps"),
  linksAndIssues: text("Ссылки и задачи", "Links and issues"),
  load: text("Нагрузочный", "Load"),
  loadingLibrary: text("Загружаем библиотеку…", "Loading library…"),
  low: text("Низкий", "Low"),
  maximumOf100Fields: text("Максимум 100 полей.", "Maximum of 100 fields."),
  medium: text("Средний", "Medium"),
  mergeIntoText: text("Объединить в текст", "Merge into text"),
  mergeStepsIntoText: text("Объединить шаги в текст?", "Merge steps into text?"),
  movedToArchive: text("Перенесено в архив", "Moved to archive"),
  nameInLibrary: text("Название в библиотеке", "Name in library"),
  newStep: text("Новый шаг", "New step"),
  noMatches: text("Совпадений нет", "No matches"),
  notPlanned: text("Не планируется", "Not planned"),
  onlyActionExpectedResultWill: text(
    "Сохранятся только действие и ожидание. Вставленные копии можно менять независимо.",
    "Only the action and expected result will be saved. You can edit each inserted copy independently."
  ),
  other: text("Другой", "Other"),
  planned: text("Запланирована", "Planned"),
  platform: text("Платформа", "Platform"),
  preview: text("· Предпросмотр", "· Preview"),
  project: text("· Проект #", "· Project #"),
  propertyFew: text("свойства", "properties"),
  propertyMany: text("свойств", "properties"),
  propertyOne: text("свойство", "property"),
  qa123OrUrl: text("QA-123 или URL", "QA-123 or URL"),
  regression: text("Регрессионный", "Regression"),
  remove: text("Убрать", "Remove"),
  renameGroupChangeStepsUpdate: text(
    "Группу можно переименовать. Для изменения шагов обновите их в TestRail и повторите импорт.",
    "You can rename the group. To change the steps, update them in TestRail and import them again."
  ),
  replaceContentsOpenTestCase: text(
    "Заменить содержимым открытого кейса",
    "Replace with the contents of the open test case"
  ),
  replacementContentReadySave: text(
    "Для сохранения подготовлена замена содержимого.",
    "The replacement content is ready to save."
  ),
  restore: text("Восстановить «", "Restore «"),
  restoreField: text("Вернуть поле", "Restore field"),
  restored: text("Восстановлено", "Restored"),
  saveAsTemplate: text("Сохранить как шаблон", "Save as template"),
  saveOpenTestCaseTemplate: text(
    "Сохраните открытый кейс как шаблон, чтобы использовать его в других проверках.",
    "Save the open test case as a template to reuse it in other tests."
  ),
  saveToLibrary: text("Сохранить в библиотеке", "Save to library"),
  savedToLibrary: text("Сохранено в библиотеке", "Saved to library"),
  scenarioTooLong: text("Сценарий слишком длинный", "Scenario too long"),
  searchByNameOrScenario: text("Поиск по названию и сценарию", "Search by name or scenario"),
  searchLibrary: text("Поиск в библиотеке", "Search library"),
  security: text("Безопасность", "Security"),
  selectOrEnterSection: text("Выберите или введите раздел", "Select or enter a section"),
  sharedStep: text("Общий шаг", "Shared step"),
  sharedStepsWillAppearHere: text(
    "Здесь будут общие шаги. Создайте шаг или сохраните его из сценария.",
    "Shared steps will appear here. Create a step or save one from a scenario."
  ),
  slotsRemaining: text(". Осталось мест —", ". Slots remaining —"),
  steps: text("Шагов", "Steps"),
  stepsNeededForInsertion: text("Для вставки нужно шагов —", "Steps needed for insertion —"),
  stepsWithExpectedResults: text("Шаги с ожиданиями", "Steps with expected results"),
  template: text("Шаблон", "Template"),
  templateFields: text("· Полей в шаблоне", "· Template fields"),
  templateWillAppendStepsFill: text(
    "Шаблон добавит шаги в конец, заполнит пустые тексты, добавит поля и теги. Тип, приоритет, оценка и свойства автоматизации обновятся.",
    "The template will append steps, fill in blank text fields, and add custom fields and tags. It will update the type, priority, estimate, and automation settings."
  ),
  templateWillIncludeDescriptionPreconditions: text(
    "В шаблон войдут описание, предусловия, сценарий, ожидания, теги и свойства. Папка, люди, ссылки, файлы и привязки АТ останутся только в кейсе.",
    "The template will include the description, preconditions, scenario, expected results, tags, and properties. The folder, people, links, files, and linked automated tests will stay with the test case."
  ),
  testCaseProperties: text("Свойства кейса", "Test case properties"),
  testCaseTemplate: text("Шаблон кейса", "Test case template"),
  testData: text("Тестовые данные", "Test data"),
  theArchiveIsEmpty: text("В архиве пока пусто", "The archive is empty"),
  timeEstimate: text("Оценка времени", "Time estimate"),
  underEvaluation: text("На оценке", "Under evaluation"),
  usability: text("Удобство использования", "Usability"),
  value30s15mOr1h30m: text("30с, 15м или 1ч 30м", "30s, 15m or 1h 30m"),
  youHaveReadOnlyAccess: text(
    "У вас есть доступ только к чтению библиотеки.",
    "You have read-only access to the library."
  )
} as const;
