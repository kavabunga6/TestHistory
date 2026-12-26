import { archiveText } from "./i18n/archiveText.js";
import { commonText } from "./i18n/commonText.js";
import type {
  ApiState,
  ArchiveDiagnosticReplayFixtureApiState,
  ArchiveDiagnosticReplayFixtureCard,
  ArchiveDiagnosticReplayFixtureContract,
  ArchiveDiagnosticReplayFixtureListRead,
  ArchiveDiagnosticReplayFixtureEvidence,
  ArchiveIntakeUiModel,
  ArchiveIntakeUiState,
  ArchiveJobReadCard,
  ArchiveReadMetadata,
  ArchiveUploadStatusApiState,
  ArchiveUploadStatusListRead,
  ArchiveUploadStatusRead,
  ArchiveWorkerDiagnostic,
  RuntimeUiState
} from "./apiTypes.js";
import { getUploadCapabilitySummary } from "./apiRuntime.js";
import { formatBytes, sanitizeArchiveText } from "./apiText.js";

export function getArchiveIntakeUiModel(apiState: ApiState): ArchiveIntakeUiModel {
  const summary = getUploadCapabilitySummary(apiState.capabilities);
  const archiveAdvertised = summary.archivePlanned;
  const apiReady =
    !apiState.loading && apiState.error === undefined && apiState.denied === undefined;
  const intakeState = getArchiveIntakeState(apiState, archiveAdvertised);
  const archiveStatus = apiState.archiveUploadStatus;
  const archiveStatusData =
    archiveStatus?.state === "ready" ||
    archiveStatus?.state === "empty" ||
    archiveStatus?.state === "partial"
      ? archiveStatus.data
      : undefined;
  const archiveValue = archiveAdvertised
    ? archiveText.archiveScheduled
    : commonText.unspecifiedLowercase;
  const readDiagnostics = archiveStatusData?.diagnostics.items ?? [];
  const readDiagnosticLimit = archiveStatusData?.diagnostics.page.limit ?? 0;

  return {
    state: intakeState,
    label: getArchiveIntakeLabel(intakeState),
    copy: getArchiveIntakeCopy(intakeState, apiState.error, archiveStatus),
    readMetadata: getArchiveReadMetadata(archiveStatus, apiState.denied !== undefined),
    diagnostics: [
      {
        id: "archive-mode",
        label: archiveText.archiveMode,
        value: archiveValue,
        detail: archiveAdvertised
          ? archiveText.apiListsArchiveIntakePlanned
          : archiveText.apiDoesntListArchiveIntake,
        state:
          archiveAdvertised && apiReady ? "ready" : intakeState === "error" ? "blocked" : "waiting"
      },
      {
        id: "compression-policy",
        label: archiveText.compressionThreshold,
        value: formatBytes(summary.compressionMinBytes),
        detail: archiveText.publicApiCapabilitiesContractSpecifies,
        state: summary.compressionMinBytes > 0 && apiReady ? "ready" : "waiting"
      },
      {
        id: "upload-concurrency",
        label: archiveText.concurrentUploads,
        value: summary.maxUploadConcurrency
          ? `${summary.maxUploadConcurrency} worker`
          : commonText.unspecifiedLowercase,
        detail: archiveText.ingestionPolicyMetadataSpecifiesUpload,
        state: summary.maxUploadConcurrency > 0 && apiReady ? "ready" : "waiting"
      },
      {
        id: "archive-status-read",
        label: archiveText.statusRead,
        value: archiveStatusData
          ? archiveText.jobs(archiveStatusData.summary.total)
          : archiveStatus?.state === "error" || archiveStatus?.state === "denied"
            ? archiveStatus.state
            : archiveText.pending,
        detail: archiveStatusData
          ? archiveText.restApiLimitsArchiveStatus
          : archiveText.waitingArchiveStatusViewFrom,
        state:
          archiveStatus?.state === "error" || archiveStatus?.state === "denied"
            ? "blocked"
            : archiveStatusData !== undefined
              ? "ready"
              : "waiting"
      },
      {
        id: "archive-diagnostic-page",
        label: archiveText.diagnosticsPage,
        value: archiveStatusData
          ? `${readDiagnostics.length}/${archiveStatusData.diagnostics.page.total}`
          : readDiagnosticLimit > 0
            ? archiveText.limit(readDiagnosticLimit)
            : archiveText.notLoaded,
        detail: archiveStatusData
          ? archiveText.workerDiagnosticsArePaginatedCapped
          : archiveText.workerDiagnosticsPageHasntLoaded,
        state:
          archiveStatusData !== undefined
            ? archiveStatusData.diagnostics.page.hasMore || archiveStatus?.state === "partial"
              ? "waiting"
              : "ready"
            : archiveStatus?.state === "error" || archiveStatus?.state === "denied"
              ? "blocked"
              : "waiting"
      }
    ],
    archiveJobs: getArchiveJobReadCards(archiveStatusData),
    workerDiagnostics: getArchiveWorkerDiagnostics(archiveStatusData, archiveAdvertised, apiReady),
    workerDiagnosticLimit: 3,
    fixtureEvidence: getArchiveDiagnosticReplayFixtureEvidence(apiState)
  };
}

function getArchiveDiagnosticReplayFixtureEvidence(
  apiState: ApiState
): ArchiveDiagnosticReplayFixtureEvidence {
  const fixtureState = apiState.archiveDiagnosticReplayFixtures;
  const data =
    fixtureState?.state === "ready" ||
    fixtureState?.state === "empty" ||
    fixtureState?.state === "partial"
      ? fixtureState.data
      : undefined;
  const state = getArchiveFixtureEvidenceState(fixtureState, apiState);

  return {
    state,
    label: getArchiveFixtureEvidenceLabel(state),
    copy: getArchiveFixtureEvidenceCopy(state, fixtureState, apiState.error),
    summary: getArchiveFixtureEvidenceSummary(data, fixtureState),
    cards: getArchiveFixtureCards(data),
    cardLimit: 3
  };
}

function getArchiveFixtureEvidenceState(
  fixtureState: ArchiveDiagnosticReplayFixtureApiState | undefined,
  apiState: ApiState
): ArchiveIntakeUiState {
  if (apiState.denied !== undefined || fixtureState?.state === "denied") {
    return "denied";
  }
  if (apiState.loading || fixtureState?.state === "loading") {
    return "loading";
  }
  if (apiState.error !== undefined || fixtureState?.state === "error") {
    return "error";
  }
  if (fixtureState?.state === "partial") {
    return "partial";
  }
  if (fixtureState?.state === "ready") {
    return "ready";
  }
  if (fixtureState?.state === "empty") {
    return "empty";
  }

  return "loading";
}

function getArchiveFixtureEvidenceLabel(state: ArchiveIntakeUiState): string {
  if (state === "ready") {
    return archiveText.syntheticReplayFixturesReady;
  }
  if (state === "partial") {
    return archiveText.syntheticReplayFixturesPartiallyLoaded;
  }
  if (state === "empty") {
    return archiveText.noSyntheticReplayFixturesFound;
  }
  if (state === "denied") {
    return archiveText.accessSyntheticReplayFixturesDenied;
  }
  if (state === "error") {
    return archiveText.syntheticReplayFixturesUnavailable;
  }

  return archiveText.loadingSyntheticReplayFixtures;
}

function formatArchiveFixtureState(state: ArchiveIntakeUiState): string {
  const labels: Record<ArchiveIntakeUiState, string> = {
    denied: commonText.accessDenied,
    empty: commonText.empty,
    error: commonText.errorLowercase,
    loading: commonText.loading,
    partial: commonText.partial,
    ready: commonText.readyLowercase
  };

  return labels[state];
}

function getArchiveFixtureEvidenceCopy(
  state: ArchiveIntakeUiState,
  fixtureState: ArchiveDiagnosticReplayFixtureApiState | undefined,
  apiError?: string
): string {
  if (state === "ready" || state === "partial") {
    return archiveText.materializedFixtureSummariesConfirmArchive;
  }
  if (state === "empty") {
    return archiveText.materializedReadModelReturnedNo;
  }
  if (state === "denied") {
    const deniedMessage =
      fixtureState?.state === "denied"
        ? sanitizeArchiveText(fixtureState.message, commonText.fixtureAccessDenied)
        : undefined;
    return archiveText.projectActorScopesRemainRedacted(
      deniedMessage ?? commonText.fixtureAccessDenied
    );
  }
  if (state === "error") {
    const message =
      fixtureState?.state === "error"
        ? sanitizeArchiveText(fixtureState.message, archiveText.couldntReadTheFixture)
        : undefined;
    return (
      message ??
      (apiError?.toLowerCase().includes("fetch")
        ? archiveText.networkErrorPreventedFixtureFrom
        : archiveText.couldntReadTheFixtureLabel)
    );
  }

  return archiveText.archiveReplayEvidenceWillAppear;
}

function getArchiveFixtureEvidenceSummary(
  data: ArchiveDiagnosticReplayFixtureListRead | undefined,
  fixtureState: ArchiveDiagnosticReplayFixtureApiState | undefined
): ArchiveDiagnosticReplayFixtureEvidence["summary"] {
  if (data === undefined) {
    return {
      fixtures:
        fixtureState?.state === "error" || fixtureState?.state === "denied"
          ? formatArchiveFixtureState(fixtureState.state)
          : archiveText.pending,
      digests: archiveText.digestPending,
      entries: archiveText.pending,
      attempts: archiveText.pending,
      readOnly: archiveText.readModePending,
      payload: archiveText.hidden,
      bounds: archiveText.fixturesPending
    };
  }

  return {
    fixtures: archiveText.fixtures(data.summary.materializedRecordCount),
    digests: archiveText.digests(getArchiveFixtureDigestCount(data)),
    entries: archiveText.supportedIgnored(data.summary.supportedFiles, data.summary.ignoredFiles),
    attempts: archiveText.attemptGroups(data.summary.attemptGroups),
    readOnly:
      data.summary.readOnly && !data.summary.mutation
        ? commonText.readOnlyLowercase
        : archiveText.changesUnavailable,
    payload:
      data.summary.rawArchivePayloadsIncluded ||
      data.summary.manifestEntriesIncluded ||
      data.summary.resultFilesIncluded ||
      data.summary.localPathsIncluded ||
      data.summary.storageRefsIncluded ||
      data.summary.signedUrlsIncluded ||
      data.summary.tokensIncluded
        ? archiveText.redacted
        : archiveText.notIncluded,
    bounds: archiveText.ofLimit(data.page.returned, data.page.total, data.page.limit)
  };
}

function getArchiveFixtureCards(
  data: ArchiveDiagnosticReplayFixtureListRead | undefined
): ArchiveDiagnosticReplayFixtureCard[] {
  if (data === undefined) {
    return [];
  }

  return data.items
    .slice(0, Math.max(0, Math.min(data.page.limit, data.page.returned)))
    .map((fixture) => ({
      id: sanitizeArchiveText(fixture.materializedRef, archiveText.fixtureRedacted),
      name: sanitizeArchiveText(fixture.name, archiveText.fixtureRedacted),
      scenario: sanitizeArchiveText(fixture.scenario, archiveText.scenarioRedacted),
      digest: sanitizeArchiveText(fixture.recordDigest, archiveText.digestRedacted),
      expected: archiveText.supportedAttachmentsParsingErrors(
        fixture.evidence.supportedFiles,
        fixture.evidence.attachmentFiles,
        fixture.evidence.parseErrors
      ),
      replay: [
        fixture.evidence.deterministic ? archiveText.deterministic : archiveText.nondeterministic,
        fixture.evidence.retryAware ? archiveText.accountsForRetries : undefined,
        fixture.evidence.duplicateAware ? archiveText.accountsForDuplicates : undefined,
        fixture.evidence.deniedFixture ? archiveText.handlesAccessDenialSafely : undefined,
        fixture.status === "denied" ? archiveText.materializationDenied : undefined
      ]
        .filter((part): part is string => part !== undefined)
        .join(" / "),
      payload:
        fixture.evidence.redactionPassed &&
        !fixture.materialization.rawArchivePayloadsIncluded &&
        !fixture.materialization.manifestEntriesIncluded &&
        !fixture.materialization.resultFilesIncluded &&
        !fixture.materialization.localPathsIncluded &&
        !fixture.materialization.storageRefsIncluded &&
        !fixture.materialization.signedUrlsIncluded &&
        !fixture.materialization.tokensIncluded
          ? archiveText.materializedSummaryRedacted
          : archiveText.rawDataRedacted,
      state: archiveFixtureCardState(fixture)
    }));
}

function getArchiveFixtureDigestCount(data: ArchiveDiagnosticReplayFixtureListRead): number {
  return data.items.filter((fixture) => fixture.recordDigest.length > 0).length;
}

function archiveFixtureCardState(fixture: ArchiveDiagnosticReplayFixtureContract): RuntimeUiState {
  if (
    fixture.evidence.parseErrors > 0 ||
    fixture.evidence.deniedFixture ||
    fixture.status === "denied"
  ) {
    return "blocked";
  }
  if (
    fixture.evidence.warningCount > 0 ||
    fixture.evidence.retryAware ||
    fixture.evidence.duplicateAware
  ) {
    return "waiting";
  }

  return "ready";
}

function getArchiveWorkerDiagnostics(
  archiveStatusData: ArchiveUploadStatusListRead | undefined,
  archiveAdvertised: boolean,
  apiReady: boolean
): ArchiveWorkerDiagnostic[] {
  if (archiveStatusData !== undefined && archiveStatusData.diagnostics.items.length > 0) {
    return archiveStatusData.diagnostics.items.map((diagnostic, index) => ({
      id: `archive-read-diagnostic-${index}`,
      label: sanitizeArchiveText(diagnostic.code, "archive.diagnostic"),
      value: sanitizeArchiveText(diagnostic.severity, archiveText.redactedLowercase),
      detail: sanitizeArchiveText(diagnostic.message, archiveText.diagnosticDetailsRedacted),
      state: archiveDiagnosticState(diagnostic.severity),
      wip: false
    }));
  }

  if (archiveStatusData !== undefined) {
    return [
      {
        id: "archive-status-read-empty",
        label: "archive.status.read",
        value: archiveText.jobs(archiveStatusData.summary.total),
        detail:
          archiveStatusData.summary.total === 0
            ? archiveText.archiveStatusRequestSucceededReturned
            : archiveText.archiveStatusRequestSucceededPage,
        state: archiveStatusData.page.hasMore ? "waiting" : "ready",
        wip: false
      },
      {
        id: "archive-diagnostics-empty",
        label: "archive.diagnostics.read",
        value: archiveText.diagnosticEntries(archiveStatusData.diagnostics.page.total),
        detail: archiveText.workerDiagnosticsPageEmptyArchive,
        state: archiveStatusData.diagnostics.page.hasMore ? "waiting" : "ready",
        wip: false
      },
      {
        id: "archive-status-safety",
        label: "archive.safety",
        value: commonText.readOnlyLowercase,
        detail: archiveText.archiveStatusViewHidesRaw,
        state: "ready",
        wip: false
      }
    ];
  }

  return [
    {
      id: "archive-receive",
      label: "archive.receive",
      value: archiveAdvertised ? archiveText.apiEndpoint : archiveText.unavailableLowercase,
      detail: archiveText.documentedApiEndpointAcceptsArchive,
      state: archiveAdvertised && apiReady ? "waiting" : "blocked",
      wip: false
    },
    {
      id: "archive-unpack",
      label: "archive.unpack",
      value: commonText.readOnlyLowercase,
      detail: archiveText.archiveStatusViewShowsLimited,
      state: apiReady ? "waiting" : "blocked",
      wip: false
    },
    {
      id: "archive-validate",
      label: "archive.validate",
      value: archiveText.limited,
      detail: archiveText.validationDiagnosticsAreLimitedExclude,
      state: apiReady ? "waiting" : "blocked",
      wip: false
    },
    {
      id: "archive-persist",
      label: "archive.persist",
      value: archiveText.redactedLowercase,
      detail: archiveText.storageDiagnosticsShowOnlySafe,
      state: apiReady ? "waiting" : "blocked",
      wip: false
    }
  ];
}

function getArchiveIntakeState(
  apiState: ApiState,
  archiveAdvertised: boolean
): ArchiveIntakeUiState {
  if (apiState.denied !== undefined || apiState.archiveUploadStatus?.state === "denied") {
    return "denied";
  }
  if (apiState.loading || apiState.archiveUploadStatus?.state === "loading") {
    return "loading";
  }
  if (apiState.error !== undefined || apiState.archiveUploadStatus?.state === "error") {
    return "error";
  }
  if (apiState.archiveUploadStatus?.state === "partial") {
    return "partial";
  }
  if (apiState.archiveUploadStatus?.state === "ready") {
    return "ready";
  }
  if (apiState.archiveUploadStatus?.state === "empty") {
    return "empty";
  }
  if (!archiveAdvertised) {
    return "empty";
  }

  return "ready";
}

function getArchiveIntakeLabel(state: ArchiveIntakeUiState): string {
  if (state === "ready") {
    return archiveText.archiveIntakePlanned;
  }
  if (state === "partial") {
    return archiveText.archiveIntakePartiallyAvailable;
  }
  if (state === "loading") {
    return archiveText.loadingArchiveIntakeStatus;
  }
  if (state === "error") {
    return archiveText.archiveIntakeUnavailable;
  }
  if (state === "denied") {
    return archiveText.accessArchiveIntakeDenied;
  }

  return archiveText.archiveIntakeNotAdvertised;
}

function getArchiveIntakeCopy(
  state: ArchiveIntakeUiState,
  error?: string,
  archiveStatus?: ArchiveUploadStatusApiState
): string {
  if (state === "ready") {
    return archiveText.archiveDiagnosticsComeFromLimited;
  }
  if (state === "partial") {
    return archiveText.onlySomeArchiveDiagnosticsAre;
  }
  if (state === "loading") {
    return archiveText.archiveIntakeReadinessWillAppear;
  }
  if (state === "error") {
    const statusMessage =
      archiveStatus?.state === "error"
        ? sanitizeArchiveText(archiveStatus.message, archiveText.couldntReadArchiveStatus)
        : undefined;
    if (statusMessage !== undefined) {
      return archiveText.localArchiveCapabilityDetailsRemain(statusMessage);
    }
    return error?.toLowerCase().includes("fetch")
      ? archiveText.archiveIntakeDiagnosticsAreOffline
      : archiveText.archiveIntakeDiagnosticsAreUnavailable;
  }
  if (state === "denied") {
    const deniedMessage =
      archiveStatus?.state === "denied"
        ? sanitizeArchiveText(archiveStatus.message, archiveText.accessArchiveStatusDenied)
        : undefined;
    if (deniedMessage !== undefined) {
      return archiveText.actorProjectDetailsRemainRedacted(deniedMessage);
    }
    return archiveText.permissiondeniederrorContractHidesArchiveIntake;
  }

  if (archiveStatus?.state === "empty") {
    return archiveText.archiveStatusRequestReturnedNo;
  }

  return archiveText.archiveJobsAreHiddenBecause;
}

function getArchiveReadMetadata(
  archiveStatus: ArchiveUploadStatusApiState | undefined,
  globallyDenied: boolean
): ArchiveReadMetadata {
  if (globallyDenied) {
    return {
      project: commonText.hiddenByPermissions,
      actor: commonText.hiddenByPermissions,
      access: archiveText.deniedRedacted,
      launch: commonText.hiddenByPermissions,
      readOnly: archiveText.readRequestBlocked,
      bounded: archiveText.diagnosticsHidden
    };
  }

  if (
    archiveStatus?.state === "ready" ||
    archiveStatus?.state === "empty" ||
    archiveStatus?.state === "partial"
  ) {
    const data = archiveStatus.data;
    const scopes = data.access.requiredScopes.map((scope) => sanitizeArchiveText(scope, "scope"));
    return {
      project: sanitizeArchiveText(data.launch.projectId, archiveText.projectRedacted),
      actor: data.access.actorScoped ? "archive-status-ui" : archiveText.allActors,
      access: archiveText.projectScopeRedacted(scopes.join(" + ")),
      launch: `${sanitizeArchiveText(data.launch.id, archiveText.launchRedacted)} (${sanitizeArchiveText(
        data.launch.status,
        archiveText.statusRedacted
      )})`,
      readOnly:
        data.access.mutation ||
        data.processing.payloadsAcceptedOnThisEndpoint ||
        data.processing.storesArchivePayload
          ? archiveText.changesUnavailable
          : archiveText.readOnlyExcludesRawArchive,
      bounded: archiveText.ofDiagnosticEntriesLimit(
        data.diagnostics.page.returned,
        data.diagnostics.page.total,
        data.diagnostics.page.limit
      )
    };
  }

  if (archiveStatus?.state === "denied") {
    return {
      project: commonText.hiddenByPermissions,
      actor: commonText.hiddenByPermissions,
      access: archiveText.deniedRedacted,
      launch: commonText.hiddenByPermissions,
      readOnly: archiveText.readRequestBlocked,
      bounded: archiveText.diagnosticsHidden
    };
  }

  if (archiveStatus?.state === "error") {
    return {
      project: archiveText.unavailable,
      actor: "archive-status-ui",
      access: archiveText.readFailedRedacted,
      launch: archiveText.unavailable,
      readOnly: archiveText.readRequestFailed,
      bounded: archiveText.diagnosticsUnavailable
    };
  }

  return {
    project: commonText.currentProject,
    actor: "archive-status-ui",
    access: archiveText.uploadsReadLaunchesReadRead,
    launch: commonText.selectedLaunch,
    readOnly: archiveText.readOnlyDiagnosticsChangesGo,
    bounded: archiveText.diagnosticsPending
  };
}

function getArchiveJobReadCards(
  archiveStatusData: ArchiveUploadStatusListRead | undefined
): ArchiveJobReadCard[] {
  if (archiveStatusData === undefined) {
    return [];
  }

  const visibleItems = archiveStatusData.items.slice(
    0,
    Math.max(0, Math.min(archiveStatusData.page.limit, archiveStatusData.page.returned))
  );

  return visibleItems.map((item) => ({
    id: sanitizeArchiveText(item.id, archiveText.uploadRedacted),
    status: sanitizeArchiveText(item.status, "status redacted"),
    phase: sanitizeArchiveText(item.phase, "phase redacted"),
    archiveName: sanitizeArchiveText(
      item.archive.name ?? "archive metadata",
      archiveText.archiveRedacted
    ),
    entries: `${item.archive.supportedFiles}/${item.archive.totalEntries} accepted, ${item.archive.ignoredFiles} ignored`,
    progress: `${Math.round(item.progress)}%`,
    worker: `${sanitizeArchiveText(item.worker.queue, "queue redacted")} / ${sanitizeArchiveText(
      item.worker.boundary,
      "boundary redacted"
    )}`,
    diagnostics: `${item.diagnostics.page.returned} of ${item.diagnostics.page.total}`,
    state: archiveJobState(item)
  }));
}

function archiveJobState(item: ArchiveUploadStatusRead): RuntimeUiState {
  if (item.phase === "failed") {
    return "blocked";
  }
  if (item.phase === "queued" || item.phase === "processing" || item.phase === "partial_success") {
    return "waiting";
  }

  return "ready";
}

function archiveDiagnosticState(severity: string): RuntimeUiState {
  if (severity === "error") {
    return "blocked";
  }
  if (severity === "warning") {
    return "waiting";
  }

  return "ready";
}
