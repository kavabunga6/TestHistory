import { statusText } from "./i18n/statusText.js";
import { commonText } from "./i18n/commonText.js";
import { jobsText } from "./i18n/jobsText.js";
import type {
  ApiState,
  Capabilities,
  RuntimeUiModel,
  UploadCapabilitySummary
} from "./apiTypes.js";

export function getUploadCapabilitySummary(capabilities?: Capabilities): UploadCapabilitySummary {
  const modes = capabilities?.ingestion.modes ?? [];
  const policy = capabilities?.ingestion.policy;

  return {
    apiVersion: capabilities?.apiVersion ?? "unknown",
    batchJson: modes.includes("json-batch"),
    chunkedJson: modes.includes("chunked-json"),
    archivePlanned: modes.includes("archive-planned"),
    multipartS3Planned: modes.includes("multipart-s3-planned"),
    compressionMinBytes: policy?.compressionMinBytes ?? 0,
    retentionDays: policy?.retentionDays ?? 0,
    maxUploadConcurrency: policy?.maxUploadConcurrency ?? 0,
    chunkBytes: policy?.chunkBytes ?? 0,
    modules: capabilities?.modules ?? []
  };
}

export function getRuntimeUiModel(apiState: ApiState): RuntimeUiModel {
  const summary = getUploadCapabilitySummary(apiState.capabilities);
  const modules = new Set(summary.modules);
  const apiReady = !apiState.loading && !apiState.error;
  const ingestionReady = apiReady && (summary.batchJson || summary.chunkedJson);
  const processingReady = apiReady && modules.has("results") && modules.has("launches");
  const artifactsReady = apiReady && modules.has("artifacts");
  const cleanupReady = artifactsReady && summary.retentionDays > 0;
  const openLaunches = 1;
  const closedLaunches = 2;
  const artifacts = 0;

  return {
    lifecycle: [
      {
        id: "created",
        label: commonText.created,
        description: jobsText.launchBeenCreatedAcceptingResults,
        state: apiReady ? "ready" : "waiting",
        meta: jobsText.open(openLaunches)
      },
      {
        id: "ingesting",
        label: jobsText.upload,
        description: jobsText.jsonResultsAreAcceptedVia,
        state: ingestionReady ? "running" : "blocked",
        meta: summary.chunkedJson
          ? jobsText.batchAndChunked
          : summary.batchJson
            ? jobsText.batchOnly
            : commonText.unspecifiedLowercase
      },
      {
        id: "processing",
        label: jobsText.processing,
        description: jobsText.resultsAreNormalizedLaunchesTest,
        state: processingReady ? "running" : "waiting",
        meta: modules.has("test-cases") ? jobsText.testCaseSyncReady : jobsText.testCaseSyncPending
      },
      {
        id: "quality-gate",
        label: jobsText.qualityGate,
        description: jobsText.launchStatusDefectsAreReady,
        state: modules.has("quality-gates") && apiReady ? "ready" : "waiting",
        meta: modules.has("defects") ? jobsText.defectsLinked : jobsText.defectsPending
      },
      {
        id: "closed",
        label: statusText.closed.label,
        description: jobsText.closedLaunchesAreAvailableAnalytics,
        state: apiReady ? "ready" : "waiting",
        meta: jobsText.closed(closedLaunches)
      }
    ],
    pipeline: [
      {
        id: "upload",
        label: jobsText.uploadIntake,
        description: jobsText.acceptsAllureCompatibleJsonBatches,
        state: ingestionReady ? "running" : "blocked",
        meta: summary.maxUploadConcurrency
          ? jobsText.concurrentUploads(summary.maxUploadConcurrency)
          : jobsText.concurrencyUnspecified
      },
      {
        id: "parse",
        label: jobsText.resultParsing,
        description: jobsText.convertsRawLaunchDataInto,
        state: processingReady ? "running" : "waiting",
        meta: "ingestion.parse queue"
      },
      {
        id: "sync",
        label: jobsText.testCaseSync,
        description: jobsText.updatesTestCasesIncomingResults,
        state: modules.has("test-cases") && apiReady ? "ready" : "waiting",
        meta: jobsText.value50TestCases
      },
      {
        id: "history",
        label: jobsText.historyMaterialization,
        description: jobsText.updatesTestHistoryDataFuture,
        state: modules.has("test-cases") && apiReady ? "ready" : "waiting",
        meta: jobsText.historyDataReady
      },
      {
        id: "cleanup",
        label: jobsText.artifactCleanup,
        description: jobsText.preparesStoredFilesScheduledCleanup,
        state: cleanupReady ? "waiting" : "blocked",
        meta: cleanupReady
          ? jobsText.daysOfRetention(summary.retentionDays)
          : jobsText.retentionPolicyPending
      }
    ],
    cleanup: {
      label: cleanupReady ? jobsText.cleanupPolicyDefined : jobsText.cleanupRequiresRetentionPolicy,
      state: cleanupReady ? "ready" : "waiting",
      retention: summary.retentionDays
        ? jobsText.days(summary.retentionDays)
        : commonText.unspecifiedLowercase,
      storage: artifactsReady
        ? jobsText.indexedArtifacts(artifacts)
        : jobsText.artifactModulePending,
      queue: cleanupReady ? jobsText.policyReady : jobsText.policyUnspecified
    },
    queues: [
      {
        name: "ingestion.parse",
        scope: "ingestion",
        state: ingestionReady ? "running" : "blocked",
        detail: jobsText.capabilitiesLimitedStatusDataIndicate
      },
      {
        name: "launch.close",
        scope: "processing",
        state: processingReady ? "waiting" : "blocked",
        detail: jobsText.launchLifecycleStatusDeterminesClosing
      },
      {
        name: "testcase.sync",
        scope: "processing",
        state: modules.has("test-cases") && apiReady ? "ready" : "waiting",
        detail: jobsText.apiModulesReportTestCase
      },
      {
        name: "history.materialize",
        scope: "processing",
        state: modules.has("test-cases") && apiReady ? "ready" : "waiting",
        detail: jobsText.apiModulesReportTestHistory
      },
      {
        name: "artifact.cleanup",
        scope: "cleanup",
        state: cleanupReady ? "waiting" : "blocked",
        detail: jobsText.workerHandlesCleanupInterfaceDisplays
      }
    ],
    workers: [
      {
        id: "api",
        label: "API",
        value: apiState.loading
          ? jobsText.check
          : apiState.error
            ? jobsText.unavailable
            : jobsText.available,
        state: apiReady ? "ready" : apiState.loading ? "waiting" : "blocked",
        detail:
          summary.apiVersion === "unknown"
            ? jobsText.waitingForCapabilities
            : `capabilities ${summary.apiVersion}`
      },
      {
        id: "worker",
        label: jobsText.worker,
        value: commonText.readOnlyLowercase,
        state: apiReady ? "waiting" : "blocked",
        detail: jobsText.safeCapabilitiesStatusDataIndicate
      },
      {
        id: "queue",
        label: jobsText.queueTransport,
        value: commonText.readOnlyLowercase,
        state: ingestionReady ? "waiting" : "blocked",
        detail: jobsText.onlyLimitedQueueDiagnosticsAre
      }
    ]
  };
}
