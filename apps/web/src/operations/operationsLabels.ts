import { operationsText } from "../i18n/operationsText.js";

import { serverText } from "../i18n/serverText.js";

export const progressUnits = {
  chunks: operationsText.unitChunks,
  files: operationsText.unitFiles,
  stages: operationsText.unitStages
};

export const jobKinds = {
  upload: operationsText.kindsUpload,
  testrail: operationsText.kindsTestrail,
  ci: operationsText.kindsCi,
  delivery: operationsText.kindsDelivery
};

export const jobStates = {
  queued: operationsText.statesQueued,
  running: operationsText.statesRunning,
  paused: operationsText.statesPaused,
  completed: operationsText.statesCompleted,
  partial: operationsText.statesPartial,
  failed: operationsText.statesFailed,
  canceled: operationsText.statesCanceled
};

export const jobStages = {
  receive: operationsText.stagesReceive,
  parse: operationsText.stagesParse,
  automation: operationsText.stagesAutomation,
  notification: operationsText.stagesNotification,
  issue: operationsText.stagesIssue,
  cases: operationsText.stagesCases,
  authoring: operationsText.stagesAuthoring,
  runs: operationsText.stagesRuns,
  details: operationsText.stagesDetails,
  extras: operationsText.stagesExtras
};

export const jobReasons = {
  access: operationsText.reasonsAccess,
  connection: operationsText.reasonsConnection,
  limit: operationsText.reasonsLimit,
  storage: operationsText.reasonsStorage,
  data: operationsText.reasonsData,
  checksum: operationsText.reasonsChecksum,
  ci: operationsText.reasonsCi,
  delivery: operationsText.reasonsDelivery,
  expired: operationsText.reasonsExpired,
  paused: operationsText.reasonsPaused,
  canceled: operationsText.reasonsCanceled,
  worker: operationsText.reasonsWorker,
  notice: operationsText.reasonsNotice,
  recovered: operationsText.reasonsRecovered,
  failure: operationsText.reasonsFailure
};

export const backupStates = {
  disabled: serverText.backupStateDisabled,
  idle: serverText.backupStateIdle,
  capture: serverText.backupStateCapture,
  verify: serverText.backupStateVerify,
  failed: serverText.backupStateFailed
};

export const backupErrors = {
  configuration: serverText.backupErrorConfiguration,
  storage: serverText.backupErrorStorage,
  verification: serverText.backupErrorVerification,
  cancelled: serverText.backupErrorCancelled
};

export const attachmentTypesText = {
  image: serverText.typesImage,
  video: serverText.typesVideo,
  text: serverText.typesText,
  archive: serverText.typesArchive,
  other: serverText.typesOther
};

export const exclusionReasons = {
  active: serverText.excludedActive,
  unlinked: serverText.excludedUnlinked,
  shared: serverText.excludedShared,
  diagnostic: serverText.excludedDiagnostic,
  retained: serverText.excludedRetained
};

export const jobModes = { apply: operationsText.apply, preview: operationsText.preview };
export const jobActions = {
  pause: operationsText.pause,
  resume: operationsText.resume,
  retry: operationsText.retry
};
export const requestStages = {
  receive: serverText.receive,
  commit: serverText.commit,
  process: serverText.process,
  download: serverText.download
};
