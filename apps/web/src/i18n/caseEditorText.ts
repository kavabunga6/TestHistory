import { message, text } from "./language.js";

export const caseEditorText = {
  add: text("Добавим", "Add"),
  addActionAttachment: text(
    "Добавьте действие для этого вложения.",
    "Add an action for this attachment."
  ),
  addActionExpectedResult: text(
    "Добавьте действие для этого результата.",
    "Add an action for this expected result."
  ),
  addStep: text("Добавить шаг", "Add step"),
  addStepEndScenario: text(
    "Добавить шаг в конец сценария",
    "Add a step to the end of the scenario"
  ),
  added: message("Добавлено {0} {1}.", "Added {0} {1}."),
  addedTheFile: message("Добавлен файл «{0}».", "Added the file “{0}”."),
  addingFileWouldExceedSize: message(
    "Файл «{0}» не помещается. Общий предел — 10 МиБ.",
    "Adding the file “{0}” would exceed the size limit. The total limit is 10 MiB."
  ),
  applyingTemplateWouldExceedLimit: text(
    "Вместе с шаблоном получится больше 100 полей.",
    "Applying the template would exceed the limit of 100 fields."
  ),
  attachFileOrScreenshotYou: text(
    "Прикрепить файл или снимок экрана. Можно перетащить или вставить в шаг",
    "Attach a file or screenshot. You can drag or paste it into the step"
  ),
  attachFiles: text("Прикрепить файлы", "Attach files"),
  attachFilesToStep: message("Прикрепить файлы к шагу {0}", "Attach files to step {0}"),
  attachUp10FilesTest: text(
    "К кейсу можно прикрепить до 10 файлов.",
    "You can attach up to 10 files to a test case."
  ),
  browserChangesSavedOn: text(
    "В этом браузере остались изменения от",
    "This browser has changes saved on"
  ),
  cannotReadSelectFileAgain: message(
    "Не удалось прочитать «{0}». Выберите файл ещё раз.",
    "Could not read “{0}”. Select the file again."
  ),
  cannotSaveDraftBrowser: text(
    "Не удалось сохранить черновик в браузере.",
    "Could not save the draft in this browser."
  ),
  check: text("Проверка", "Check"),
  checkFileNameUseUp: text(
    "Проверьте имя файла. Допустимо до 255 символов без путей, двоеточий и вертикальных черт.",
    "Check the file name. Use up to 255 characters without paths, colons, or vertical bars."
  ),
  checkSeparatorsList: text("Проверьте разделители в списке.", "Check the separators in the list."),
  closeImage: text("Закрыть изображение", "Close image"),
  confirmDiscard: text("Выйти без сохранения?", "Leave without saving?"),
  contentExceedsScenarioLimitRemove: text(
    "Не помещается в сценарий. Сократите число шагов или текст.",
    "This content exceeds the scenario limit. Remove some steps or shorten the text."
  ),
  continueEditing: text("Продолжить работу", "Continue editing"),
  copy: message("{0} (копия)", "{0} (copy)"),
  copyOfTestCase: text("Копия тест-кейса", "Copy of test case"),
  deleteDraft: text("Удалить черновик", "Delete draft"),
  deleteStep: text("Удалить шаг", "Delete step"),
  deleteStepNumber: message("Удалить шаг {0}", "Delete step {0}"),
  describeActionsChecksOwnWords: text(
    "Опишите действия и проверки в свободной форме",
    "Describe the actions and checks in your own words"
  ),
  download: message("Скачать {0}", "Download {0}"),
  draftSaved: text("Черновик сохранён", "Draft saved"),
  draftsAreUnavailableBrowser: text(
    "Черновики недоступны в этом браузере.",
    "Drafts are unavailable in this browser."
  ),
  dragByTheNumber: text("Тяните за номер", "Drag by the number"),
  dragFilesHereOrPaste: text(
    "Перетащите сюда или вставьте из буфера",
    "Drag files here or paste from the clipboard"
  ),
  dragStep: message("Перетащить шаг {0}", "Drag step {0}"),
  dragStepOrPressOr: text("Перетащите шаг или нажмите ↑ или ↓", "Drag the step or press ↑ or ↓"),
  dropFilesHere: text("Отпустите файлы", "Drop files here"),
  duplicateStep: message("Дублировать шаг {0}", "Duplicate step {0}"),
  duplicateStepText: text("Дублировать текст шага", "Duplicate step text"),
  editTestCase: text("Редактирование тест-кейса", "Edit test case"),
  editorSections: text("Разделы редактора", "Editor sections"),
  enterOneStepPerLine: text(
    "Одна строка — один шаг. Из таблицы скопируйте два столбца без заголовков, сначала действие, затем ожидаемый результат.",
    "Enter one step per line. When copying from a table, select two columns without headers, with the action first and the expected result second."
  ),
  enterTestCaseName: text("Укажите название тест-кейса.", "Enter a test case name."),
  expectedResultStep: message("Ожидаемый результат, шаг {0}", "Expected result, step {0}"),
  fileExceeds5Mib: message("Файл «{0}» больше 5 МиБ.", "The file “{0}” exceeds 5 MiB."),
  files: text("файла", "files"),
  filesLowercase: text("файлов", "files"),
  filesSkipped: message("Пропущено файлов — {0}. {1}", "Files skipped — {0}. {1}"),
  filesStayOriginalTestCase: text(
    "Файлы исходного кейса останутся в оригинале. Для копии прикрепите их заново.",
    "Files stay with the original test case. Attach them again to include them in the copy."
  ),
  freeUpSpaceDeletedSteps: text(
    "Освободите место для файлов удалённого шага",
    "Free up space for the deleted step’s files"
  ),
  fromLibrary: text("Из библиотеки", "From library"),
  goToCustomFields: text("Перейти к дополнительным полям", "Go to custom fields"),
  goToFiles: text("Перейти к файлам", "Go to files"),
  goToStep: message("Перейти к шагу {0} — {1}", "Go to step {0} — {1}"),
  goToSteps: text("Перейти к шагам", "Go to steps"),
  inThisScenario: text("сценария", "in this scenario"),
  insertStepAfterStep: message("Вставить шаг после шага {0}", "Insert a step after step {0}"),
  insertStepBelowCtrlEnter: text(
    "Вставить шаг ниже (Ctrl/⌘ + Enter)",
    "Insert step below (Ctrl/⌘ + Enter)"
  ),
  insertStepFromLibrary: text("Вставить шаг из библиотеки", "Insert a step from the library"),
  insertSteps: text("Вставить шаги", "Insert steps"),
  jumpToStep: text("Переход к шагу", "Jump to step"),
  keepDraft: text("Оставить черновик", "Keep draft"),
  keepingDraftSavesChangesFiles: text(
    "Черновик сохранит изменения и файлы в этом браузере. Если выйти без сохранения, черновик будет удалён.",
    "Keeping a draft saves your changes and files in this browser. Leaving without saving deletes the draft."
  ),
  kib: text("КиБ", "KiB"),
  leaveWithoutSaving: text("Выйти без сохранения", "Leave without saving"),
  library: text("Библиотека", "Library"),
  limitCombinedLengthAllActions: text(
    "Сократите действия до 50 000 символов на весь сценарий.",
    "Limit the combined length of all actions in the scenario to 50,000 characters."
  ),
  mib: text("МиБ", "MiB"),
  moveDownOneStep: text("На шаг ниже", "Move down one step"),
  moveStepDown: message("Переместить шаг {0} вниз", "Move step {0} down"),
  moveStepUp: message("Переместить шаг {0} вверх", "Move step {0} up"),
  moveUpOneStep: text("На шаг выше", "Move up one step"),
  new: text("· Новый", "· New"),
  newTestCase: text("Новый тест-кейс", "New test case"),
  noDescription: text("Без описания", "No description"),
  openImage: text("Открыть изображение", "Open image"),
  openNamedImage: message("Открыть изображение {0}", "Open image {0}"),
  orLabel: text("или подпись", "or label"),
  pasteList: text("Вставить список", "Paste list"),
  pasteListSteps: text("Вставить список шагов", "Paste a list of steps"),
  pasteListStepsFromText: text(
    "Вставить список шагов из текста или таблицы",
    "Paste a list of steps from text or a table"
  ),
  previewStepsWillAppearHere: text(
    "Здесь появится предпросмотр шагов.",
    "A preview of the steps will appear here."
  ),
  reading: text("· Чтение…", "· Reading…"),
  readingFiles: text("Читаем файлы…", "Reading files…"),
  removeFile: message("Убрать файл {0}", "Remove file {0}"),
  removeFromStep: text("Убрать из шага", "Remove from step"),
  removeFromTestCase: text("Убрать из кейса", "Remove from test case"),
  removedFile: text("Убран файл", "Removed file"),
  restoreDeletedStep: message("Вернуть удалённый шаг {0}", "Restore deleted step {0}"),
  restoreDraft: text("Восстановить черновик?", "Restore draft?"),
  restoreStep: message("Вернуть шаг {0}", "Restore step {0}"),
  rowMissingAction: message("В строке {0} пропущено действие.", "Row {0} is missing an action."),
  rowMoreThanTwoColumns: message(
    "В строке {0} больше двух столбцов. Выберите действие и ожидаемый результат.",
    "Row {0} has more than two columns. Select the action and expected result."
  ),
  saveCtrlSOrS: text("Сохранить (Ctrl + S или ⌘ + S)", "Save (Ctrl + S or ⌘ + S)"),
  saveStepToLibrary: text("Сохранить шаг в библиотеку", "Save step to library"),
  saveToLibraryStep: message("В библиотеку · шаг {0}", "Save to library · step {0}"),
  scenarioCanContainUp500: text(
    "В сценарии может быть до 500 шагов.",
    "A scenario can contain up to 500 steps."
  ),
  scenarioEachExpectedResultMust: text(
    "Сократите текст до 50 000 символов на сценарий и на каждое ожидание.",
    "The scenario and each expected result must be no more than 50,000 characters long."
  ),
  selectFilesTestCase: text("Выбрать файлы для тест-кейса", "Select files for this test case"),
  selectProductAddCartProceed: text(
    "Выбрать товар\nДобавить в корзину\nПерейти к оплате",
    "Select a product\nAdd it to the cart\nProceed to checkout"
  ),
  someDraftFilesCouldNot: text(
    "Не все файлы черновика удалось восстановить. Проверьте вложения.",
    "Some draft files could not be restored. Check the attachments."
  ),
  step: message("· Шаг {0}", "· Step {0}"),
  stepAttachments: message("Вложения шага {0}", "Step {0} attachments"),
  stepFew: text("шага", "steps"),
  stepLabel: message("{0}, шаг {1}", "{0}, step {1}"),
  stepMany: text("шагов", "steps"),
  stepOne: text("шаг", "step"),
  stepWithValue: message("Шаг {0} → {1}", "Step {0} → {1}"),
  stepsInThisScenario: text("Шаги сценария", "Steps in this scenario"),
  switchScenarioStepsAddActions: text(
    "Переключите сценарий на шаги, чтобы добавить действия к существующему тексту.",
    "Switch the scenario to steps to add actions to the existing text."
  ),
  testCaseAttachments: text("Вложения тест-кейса", "Test case attachments"),
  testCaseChangedSinceDraft: text(
    "После создания черновика кейс изменился. При восстановлении откроется старая копия. Сохранение заменит текущие поля кейса и список вложений. Проверьте их перед записью.",
    "The test case has changed since this draft was created. Restoring it will open an older copy. Saving it will replace the current test case fields and attachment list. Review them before saving."
  ),
  testCaseFiles: text("Файлы тест-кейса", "Test case files"),
  testObjective: text("Цель проверки", "Test objective"),
  textOrTableRows: text("Текст или строки таблицы", "Text or table rows"),
  theFileIsEmpty: message("Файл «{0}» пуст.", "The file “{0}” is empty."),
  theFileWasRestored: message("Файл «{0}» восстановлен.", "The file “{0}” was restored."),
  toTheEnd: text("в конец", "to the end"),
  tooManyRowsYouCan: message(
    "Слишком много строк. Можно добавить ещё {0}.",
    "Too many rows. You can add {0} more."
  ),
  undo: text("Отменить", "Undo"),
  undoFileRemoval: text("Отменить удаление файла", "Undo file removal"),
  untitled: text("Без названия", "Untitled"),
  up10Files5Mib: text(
    "До 10 файлов по 5 МиБ, всего до 10 МиБ",
    "Up to 10 files, 5 MiB each, 10 MiB total"
  ),
  waitAttachmentsLoad: text("Дождитесь загрузки вложений.", "Wait for the attachments to load."),
  whatPrepareBeforeYouStart: text("Что подготовить до начала", "What to prepare before you start"),
  whatShouldHappen: text("Что должно произойти", "What should happen"),
  whatToDo: text("Что сделать", "What to do"),
  whatToTest: text("Что проверяем", "What to test"),
  whatYouExpectHappenEnd: text(
    "Чем должна завершиться проверка",
    "What you expect to happen at the end of the test"
  ),
  youWillLoseAnyUnsaved: text(
    "Несохранённые изменения в тест-кейсе будут потеряны.",
    "You will lose any unsaved changes to this test case."
  )
} as const;
