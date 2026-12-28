import { message, text } from "./language.js";

export const attachmentsText = {
  playVideo: text("Воспроизвести видео", "Play video"),
  sizeUnknown: text("размер неизвестен", "size unknown"),
  gb: message("{0} ГБ", "{0} GB"),
  accessDryRunScheduleDenied: text(
    "Расписание dry-run запрещено",
    "Access to dry-run schedule denied"
  ),
  accessRetentionPreviewDenied: text(
    "Превью хранения запрещено",
    "Access to retention preview denied"
  ),
  allFilesAttachedResultSteps: text(
    "Все файлы результата и его шагов, включая свёрнутые шаги.",
    "All files attached to the result and its steps, including collapsed steps."
  ),
  allResultStepAttachments: text(
    "Все вложения результата и шагов",
    "All result and step attachments"
  ),
  attachmentNamesObjectReferencesProvider: message(
    "{0}. Имена вложений, object references и детали провайдера остаются скрытыми.",
    "{0}. Attachment names, object references, and provider details remain hidden."
  ),
  attachmentPreviewRetention: text("Хранение превью вложений", "Attachment preview retention"),
  attachmentPreviewRetentionCounts: text(
    "Счетчики хранения превью вложений",
    "Attachment preview retention counts"
  ),
  attachmentPreviewRetentionFor: message(
    "{0}: хранение превью вложений",
    "{0}: attachment preview retention"
  ),
  attachmentPreviewRetentionReadiness: text(
    "Готовность превью вложений к хранению",
    "Attachment preview retention readiness"
  ),
  attachmentsFromLatestAutomatedTest: text(
    "Вложения последнего запуска АТ",
    "Attachments from the latest automated test launch"
  ),
  batch: text("Батч", "Batch"),
  batches: text("Батчи", "Batches"),
  blocked: text("заблокирован", "blocked"),
  blockedLowercase: text("заблокированы", "blocked"),
  cannotLoadImage: text("Не удалось загрузить изображение", "Could not load the image"),
  capped: text("ограничен", "capped"),
  changes: text("Мутации", "Changes"),
  cleanup: text("; очистка", "; cleanup"),
  cleanupStarted: text("Очистка запущена", "Cleanup started"),
  closeAttachmentViewer: text("Закрыть просмотр вложения", "Close attachment viewer"),
  closeViewerTryAgainCheck: text(
    "Закройте просмотр и попробуйте снова. Проверьте, что у вас есть доступ к вложению.",
    "Close the viewer and try again. Check that you have access to the attachment."
  ),
  couldntDisplayImageTryOpening: text(
    "Не удалось показать изображение. Попробуйте открыть его ещё раз.",
    "Couldn’t display the image. Try opening it again."
  ),
  couldntLoadAttachmentCleanupSchedule: text(
    "Не удалось загрузить расписание очистки вложений.",
    "Couldn’t load the attachment cleanup schedule."
  ),
  couldntLoadAttachmentRetentionRules: text(
    "Не удалось загрузить правила хранения вложений.",
    "Couldn’t load attachment retention rules."
  ),
  couldntLoadThePreview: text("Не удалось загрузить предпросмотр", "Couldn’t load the preview"),
  deletion: text("Выполнение удаления", "Deletion"),
  descriptorBatchMetadataWillAppear: text(
    "Ожидаем доказательства расписания worker в режиме чтения перед показом метаданных батчей дескрипторов.",
    "Descriptor batch metadata will appear once the worker’s read-only schedule evidence loads."
  ),
  descriptorOnlyDryRunSchedule: text(
    "В расписание dry-run по дескрипторам для этого закрытого запуска не попали подходящие preview descriptors.",
    "The descriptor-only dry-run schedule contains no eligible preview descriptors for this closed launch."
  ),
  descriptorReadinessCountsWillAppear: text(
    "Ожидаем модель чтения закрытого запуска перед показом счетчиков готовности дескрипторов.",
    "Descriptor readiness counts will appear once the read model for the closed launch loads."
  ),
  descriptors: text("Дескрипторы", "Descriptors"),
  descriptorsDelay: text("дескрипторов / задержка", "descriptors / delay"),
  diagnosticDetailsRedacted: text("диагностика отредактирована", "diagnostic details redacted"),
  disabled: text("выключены", "disabled"),
  dismissErrorMessage: text("Закрыть сообщение об ошибке", "Dismiss error message"),
  downloadAttachment: message("Скачать вложение «{0}»", "Download attachment “{0}”"),
  dryRunDescriptorSteps: text("Шаги дескрипторов dry-run", "Dry-run descriptor steps"),
  dryRunMetadataCoversOnly: text(
    "Метаданные dry-run только по дескрипторам ограничены дескрипторами превью вложений закрытого запуска. Разрушительные мутации, runtime execution, доступ к object storage, исходные данные, пути, подписанные ссылки и учетные данные не попадают в эту модель чтения.",
    "Dry-run metadata covers only attachment preview descriptors for the closed launch. This read model excludes destructive changes, runtime execution, object storage access, raw data, paths, signed URLs, and credentials."
  ),
  dryRunScheduleBatches: text("Батчи расписания dry-run", "Dry-run schedule batches"),
  dryRunScheduleContract: text("Контракт расписания dry-run", "Dry-run schedule contract"),
  dryRunScheduleDiagnostics: text("Диагностика расписания dry-run", "Dry-run schedule diagnostics"),
  dryRunScheduleEvidence: text("Доказательства расписания dry-run", "Dry-run schedule evidence"),
  dryRunScheduleEvidenceAttachment: text(
    "Доказательства расписания dry-run для превью вложений",
    "Dry-run schedule evidence for attachment previews"
  ),
  dryRunSchedulePartiallyAvailable: text(
    "Расписание dry-run частично доступно",
    "Dry-run schedule partially available"
  ),
  dryRunScheduleReady: text("Расписание dry-run готово", "Dry-run schedule ready"),
  dryRunScheduleUnavailable: text("Расписание dry-run недоступно", "Dry-run schedule unavailable"),
  dueTo: text("по причине", "due to"),
  eligibleForRemoval: text("К очистке", "Eligible for cleanup"),
  eligible: text("подходит", "eligible"),
  eligibleForCleanup: text("Подходят для очистки", "Eligible for cleanup"),
  enabled: text("включены", "enabled"),
  evidencePreserved: text("Доказательства сохранены", "Evidence preserved"),
  existingLaunchDataAttachmentsRemain: message(
    "{0}. Существующий контент запуска и вложений остается видимым без выполнения очистки.",
    "{0}. Existing launch data and attachments remain visible. No cleanup will run."
  ),
  filePreviewUnavailable: text("Предпросмотр файла недоступен", "File preview unavailable"),
  fileTooLargePreviewBrowser: text(
    "Файл слишком большой для просмотра в браузере",
    "File too large to preview in the browser"
  ),
  hidden: text("скрыт", "hidden"),
  imagePreviewUnavailable: text("Предпросмотр изображения недоступен", "Image preview unavailable"),
  imageWillAppearWhenFinishes: text(
    "Изображение появится после загрузки.",
    "The image will appear when it finishes loading."
  ),
  invalidDescriptors: text("Невалидные дескрипторы", "Invalid descriptors"),
  kb: message("{0} КБ", "{0} KB"),
  launchStatus: text("Статус запуска", "Launch status"),
  loadingDryRunSchedule: text("Загрузка расписания dry-run", "Loading dry-run schedule"),
  loadingImage: text("Загружаем изображение…", "Loading image…"),
  loadingPreview: text("Загружаем предпросмотр…", "Loading preview…"),
  loadingRetention: text("Загрузка retention preview", "Loading retention preview"),
  loadingRetentionPreview: text("Загрузка превью хранения", "Loading retention preview"),
  loadingSchedule: text("Загрузка dry-run schedule", "Loading dry-run schedule"),
  mb: message("{0} МБ", "{0} MB"),
  minLimit: text("мин. / лимит", "min / limit"),
  noAttachments: text("Вложений нет.", "No attachments."),
  noBatchesDryRunSchedule: text(
    "Нет батчей расписания dry-run",
    "No batches in the dry-run schedule"
  ),
  noRetentionCandidates: text("Нет кандидатов хранения", "No retention candidates"),
  notSaved: text("не сохранено", "not saved"),
  notScheduled: text("не запланирована", "not scheduled"),
  of: message("{0} из {1}", "{0} of {1}"),
  onlySafeMetadataShownFile: text(
    "Для этого типа файла показываем только безопасные метаданные.",
    "Only safe metadata is shown for this file type."
  ),
  onlyShortSafeExcerptWill: text(
    "Будет загружен только ограниченный безопасный фрагмент.",
    "Only a short, safe excerpt will load."
  ),
  openAttachment: text("Открыть вложение", "Open attachment"),
  openAttachmentPreview: text("Открыть предпросмотр вложения", "Open attachment preview"),
  openAttachmentWithValue: message("Открыть вложение «{0}»", "Open attachment “{0}”"),
  original: text("оригинал", "original"),
  originalFileUnavailable: text("Исходный файл недоступен", "Original file unavailable"),
  preview: text("Превью", "Preview"),
  previewClosedLaunchReturnedNo: text(
    "Для preview закрытого запуска не вернулись дескрипторы вложений.",
    "The preview for this closed launch returned no attachment descriptors."
  ),
  previewImage: message("Предпросмотр изображения «{0}»", "Preview image “{0}”"),
  previewPrefix: text("предпросмотр /", "preview /"),
  previewUnavailable: text("Просмотр недоступен", "Preview unavailable"),
  previewsAreAvailableFilesUp: message(
    "Предпросмотр доступен для файлов размером до {0}.",
    "Previews are available for files up to {0}."
  ),
  protected: text("Защищено", "Protected"),
  protectedStatus: text("Защищен", "Protected"),
  providerActions: text("Действия провайдера", "Provider actions"),
  providerChanges: text("Мутации провайдера", "Provider changes"),
  readAccess: text("Доступ чтения", "Read access"),
  readOnlyDryRun: text("dry-run только для чтения", "read-only dry run"),
  referencesHidden: message("{0} ссылок скрыто", "{0} references hidden"),
  reportDataAlreadyRedacted: text(
    "Данные отчета уже отредактированы",
    "Report data is already redacted"
  ),
  resultIncludedNoAttachments: text(
    "Вложения не переданы в результате.",
    "The result included no attachments."
  ),
  retained: text("Сохранено", "Retained"),
  retainedLowercase: text("сохранен", "retained"),
  retainedStatus: text("Сохранен", "Retained"),
  retentionPreviewActions: message(
    "{0}: действия превью хранения",
    "{0}: retention preview actions"
  ),
  retentionPreviewClosedLaunchesShows: text(
    "Превью хранения для закрытых запусков показывает ограниченные счетчики дескрипторов и готовность к очистке; выполнение очистки, действия провайдера, исходные данные, пути и подписанные ссылки не отображаются.",
    "The retention preview for closed launches shows limited descriptor counts and cleanup readiness. It hides cleanup execution details, provider actions, raw data, paths, and signed URLs."
  ),
  retentionPreviewFromApi: text("Превью хранения из API", "Retention preview from the API"),
  retentionPreviewReadContract: text(
    "Контракт чтения превью хранения",
    "Retention preview read contract"
  ),
  retentionPreviewReady: text("Превью хранения готово", "Retention preview ready"),
  retentionPreviewUnavailable: text("Превью хранения недоступно", "Retention preview unavailable"),
  retentionSettingsRemainDisabledDeletion: message(
    "{0}. Настройки хранения остаются выключенными, путь выполнения удаления не отображается.",
    "{0}. Retention settings remain disabled. The deletion workflow is hidden."
  ),
  retryable: text("повторяемо", "retryable"),
  saved: text("сохранено", "saved"),
  scheduleScopeDescriptorReferencesRemain: message(
    "{0}. Скоуп расписания и ссылки дескрипторов остаются скрытыми.",
    "{0}. The schedule scope and descriptor references remain hidden."
  ),
  scheduled: text("Запланировано", "Scheduled"),
  scope: text("Скоуп", "Scope"),
  secretsHidden: text("Секреты скрыты", "Secrets hidden"),
  showOrHidePreviewAttachment: message(
    "Показать или скрыть превью вложения «{0}»",
    "Show or hide the preview for attachment “{0}”"
  ),
  stable: text("стабильно", "stable"),
  stepAttachments: text("Вложения шага", "Step attachments"),
  tryOpeningPreviewAgain: text(
    "Попробуйте открыть предпросмотр ещё раз.",
    "Try opening the preview again."
  ),
  videoPreviewUnavailable: text("Предпросмотр видео недоступен", "Video preview unavailable"),
  videoSavedWithoutInlinePreview: text(
    "Видео сохранено без inline-превью",
    "Video saved without an inline preview"
  ),
  videoWasSavedAttachmentBut: text(
    "Видео сохранено как вложение, но безопасное превью не было материализовано.",
    "The video was saved as an attachment, but no safe preview was generated."
  ),
  waitFileLoad: text("Подождите, пока файл загрузится.", "Wait for the file to load."),
  workerEnforcesPolicy: text("Политику выполняет worker", "The worker enforces the policy")
} as const;
