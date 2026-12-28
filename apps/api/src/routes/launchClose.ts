import {
  getTestCaseIdentity,
  type Launch as DomainLaunch,
  type PersistentLaunch,
  type SecurityAuditActor,
  type TestHistoryRepositories
} from "@testhistory/domain";
import {
  planLaunchNotifications,
  saveNotificationQueue,
  stageLocalNotifications
} from "../notificationPlan.js";
import { serializeWrites } from "../serializeWrites.js";
import {
  syncTestCasesFromLaunch,
  type AppStore,
  type Launch,
  type TestCaseRecord,
  type UploadSession
} from "../store.js";
import { hydrateLaunch, hydrateTestCase, toUploadJob, toUploadSession } from "../storeMappers.js";
import { persistClosedLaunch, readLaunchCases } from "../storeTestCaseSync.js";
import { currentCaseForWrite } from "../testManagement/caseRecovery.js";
import {
  buildProcessingSummary,
  collectUploadErrors,
  reconcilePendingUploads
} from "./launchHelpers.js";
import { loadCommittedData } from "./uploadRefresh.js";
import { hasExpired, sweepUploadSessions } from "./uploadSessionLifecycle.js";
import { isAllureCtlSession, rememberPendingJob } from "./uploadSessionStore.js";

type CloseDraft = {
  launch: Launch;
  cases: Map<string, TestCaseRecord>;
  session?: UploadSession;
  changed: boolean;
  message?: string;
};

type CloseResult =
  { closed: true; changed: boolean } | { closed: false; changed: false; message: string };

function missingLaunch() {
  return Object.assign(new Error("Launch not found"), { statusCode: 404 });
}

function prepareClose(
  store: AppStore,
  current: Launch,
  sessionId?: string,
  unavailable?: ReadonlySet<string>
): CloseDraft {
  const launch = { ...current };
  const cases = new Map<string, TestCaseRecord>();
  const draft: CloseDraft = { launch, cases, changed: false };
  if (launch.status === "archived") {
    return { ...draft, message: "Archived launch cannot be closed" };
  }
  const now = new Date().toISOString();
  if (sessionId) {
    const session = store.uploadSessions.get(sessionId);
    if (
      !session ||
      session.launchId !== launch.id ||
      !isAllureCtlSession(session) ||
      hasExpired(session) ||
      (session.status !== "open" && session.status !== "completed")
    ) {
      return { ...draft, message: "Upload session is no longer open" };
    }
    if (session.status === "open") {
      draft.session = { ...session, status: "completed", closedAt: now, updatedAt: now };
    }
  }
  if (launch.status === "closed" || launch.status === "failed") return draft;

  const pendingUploads = reconcilePendingUploads(store, launch.id).filter(
    (item) => item.kind !== "session" || item.id !== sessionId
  );
  draft.changed = true;
  launch.closePipeline = {
    status: pendingUploads.length ? "pending_uploads" : "processing",
    requestedAt: current.closePipeline?.requestedAt ?? now,
    updatedAt: now,
    pendingUploads,
    summary: buildProcessingSummary(store, launch, 0),
    processedTestCases: 0,
    errors: collectUploadErrors(store, launch.id)
  };
  if (pendingUploads.length) {
    draft.message = "Launch has pending uploads";
    return draft;
  }

  // The synchronizer replaces records and copies their history. Stage only
  // the affected identities so unrelated edits remain visible and untouched.
  for (const result of launch.results) {
    const id = getTestCaseIdentity(result);
    const existing = store.testCases.get(id);
    if (existing) cases.set(id, existing);
  }
  launch.closePipeline.startedAt = now;
  try {
    const count = syncTestCasesFromLaunch(
      { ...store, testCases: cases },
      launch,
      undefined,
      unavailable
    );
    for (const [id, record] of cases) {
      if (record === store.testCases.get(id)) cases.delete(id);
    }
    launch.status = "closed";
    launch.closedAt = new Date().toISOString();
    launch.closePipeline.processedTestCases = count;
    launch.closePipeline.summary.processedTestCases = count;
  } catch (error) {
    cases.clear();
    launch.status = "failed";
    launch.failedAt = new Date().toISOString();
    launch.closePipeline.errors.push({
      scope: "close",
      message: error instanceof Error ? error.message : String(error)
    });
  }
  launch.closePipeline.status = launch.status;
  launch.closePipeline.updatedAt = launch.closedAt ?? launch.failedAt!;
  launch.closePipeline.finishedAt = launch.closePipeline.updatedAt;
  return draft;
}

function publish(store: AppStore, original: Launch, draft: CloseDraft, actor?: SecurityAuditActor) {
  const { launch, session, cases } = draft;
  const previous = session && store.uploadSessions.get(session.id);
  const oldCases = store.flushPersistence
    ? [...cases.keys()].map((id) => [id, store.testCases.get(id)] as const)
    : [];
  store.launches.set(launch.id, launch as DomainLaunch);
  if (session) store.uploadSessions.set(session.id, session);
  for (const [id, record] of cases) store.testCases.set(id, record);
  let undo: (() => void) | undefined;
  try {
    if (actor && draft.changed && store.driver !== "postgres") {
      const planned = planLaunchNotifications(
        store,
        launch,
        cases,
        store.projects.get(launch.projectId)
      );
      undo = stageLocalNotifications(store, planned, actor);
    }
    store.flushPersistence?.();
  } catch (error) {
    undo?.();
    store.launches.set(original.id, original as DomainLaunch);
    if (previous) store.uploadSessions.set(previous.id, previous);
    for (const [id, record] of oldCases) {
      if (record) store.testCases.set(id, record);
      else store.testCases.delete(id);
    }
    throw new Error("Could not save launch close", { cause: error });
  }
  Object.assign(original, launch);
  store.launches.set(original.id, original as DomainLaunch);
}

// A committed close may first become readable on a later request. Restore
// the actual cases instead of replaying the sync over subsequent user edits.
async function recoverClose(
  repositories: TestHistoryRepositories,
  store: AppStore,
  current: Launch,
  saved: PersistentLaunch
) {
  const launch = { ...current, ...hydrateLaunch(saved), results: current.results };
  const cases = new Map<string, TestCaseRecord>();
  if (launch.closePipeline) {
    launch.closePipeline.summary = buildProcessingSummary(
      store,
      launch,
      launch.closePipeline.processedTestCases
    );
  }
  if (saved.status === "closed") {
    const currentCases = await readLaunchCases(repositories, store, launch, false);
    if (currentCases) {
      for (const [id, record] of currentCases.cases) if (!record.manual) cases.set(id, record);
      return { launch, cases, changed: false } satisfies CloseDraft;
    }
    for (const id of new Set(launch.results.map(getTestCaseIdentity))) {
      const record = await repositories.testCases.findById(launch.projectId, id);
      if (!record || record.manual) continue;
      const history = await repositories.testCaseHistory.listByTestCase(id);
      cases.set(id, hydrateTestCase(record, history.items));
    }
  }
  return { launch, cases, changed: false } satisfies CloseDraft;
}

async function confirmClose(store: AppStore, draft: CloseDraft) {
  const { launch, session } = draft;
  const saved = await store.repositories.launches.findById(launch.id);
  if (
    saved?.status !== launch.status ||
    saved.closePipeline?.updatedAt !== launch.closePipeline?.updatedAt
  )
    return false;
  if (session) {
    const row = await store.repositories.uploadSessions.findById(session.id);
    if (row?.status !== session.status || row.closedAt !== session.closedAt) return false;
  }
  return true;
}

async function closeInPostgres(
  store: AppStore,
  launch: Launch,
  actor: SecurityAuditActor,
  sessionId?: string
) {
  let written: CloseDraft | undefined;
  let snapshot: AppStore | undefined;
  let concurrentInsert = false;
  const before = new Map(
    [...store.uploadSessions].filter(([, session]) => session.launchId === launch.id)
  );
  const outcome = await store
    .transaction(async (repositories) => {
      // Same database lock order as an AllureCtl import. Read sessions before
      // jobs so a concurrent native completion cannot fall between both lists.
      if (sessionId) await repositories.uploadSessions.findById(sessionId, { forUpdate: true });
      const saved = await repositories.launches.findById(launch.id, { forUpdate: true });
      if (!saved || saved.projectId !== launch.projectId) throw missingLaunch();
      if (saved.resultCount !== launch.results.length) {
        return { refresh: await loadCommittedData(repositories, launch.id) };
      }
      const sessions = (await repositories.uploadSessions.listByLaunch(launch.id)).items;
      const jobs = (await repositories.uploadJobs.listByLaunch(launch.id)).items;
      snapshot = {
        ...store,
        uploadSessions: new Map(sessions.map((s) => [s.id, toUploadSession(s)])),
        uploadJobs: new Map(jobs.map((j) => [j.id, toUploadJob(j)]))
      };
      if (saved.status === "closed" || saved.status === "failed" || saved.status === "archived") {
        return { draft: await recoverClose(repositories, snapshot, launch, saved) };
      }
      const locked = await readLaunchCases(repositories, snapshot, launch, true);
      const draft = prepareClose(
        locked ? { ...snapshot, testCases: locked.cases } : snapshot,
        launch,
        sessionId,
        locked?.unavailable
      );
      if (draft.changed || draft.session) {
        const savedCases = await persistClosedLaunch(
          repositories,
          draft.launch,
          draft.cases,
          draft.session,
          locked?.cases
        );
        if (!savedCases) {
          // The database boundary redacts transaction errors. Keep the retry
          // decision local and roll back every earlier statement in this attempt.
          concurrentInsert = true;
          throw new Error("Case created during launch close");
        }
        if (
          draft.changed &&
          (draft.launch.status === "closed" || draft.launch.status === "failed")
        ) {
          const project = await repositories.projects.findById(launch.projectId);
          const planned = planLaunchNotifications(snapshot, draft.launch, draft.cases, project);
          await saveNotificationQueue(repositories, planned, actor);
        }
        written = draft;
      }
      return { draft };
    })
    .catch(async (error: unknown) => {
      if (concurrentInsert) return { retryCases: true };
      if (written && (await confirmClose(store, written))) return { draft: written };
      throw error;
    });
  if ("retryCases" in outcome) return outcome;
  if (snapshot) {
    // Reconcile missing queue entries without overwriting a concurrent PUT,
    // expiration or claim that published after the database snapshot.
    for (const [id, session] of snapshot.uploadSessions) {
      if (store.uploadSessions.get(id) === before.get(id)) store.uploadSessions.set(id, session);
    }
    for (const job of snapshot.uploadJobs.values()) {
      if (job.status === "queued" || job.status === "processing") rememberPendingJob(store, job);
      else store.uploadJobs.set(job.id, job);
    }
  }
  return outcome;
}

export async function closeLaunch(
  store: AppStore,
  launch: Launch,
  actor: SecurityAuditActor,
  session?: UploadSession
) {
  return serializeWrites<CloseResult>(store.launches, [launch.id], async () => {
    if (store.launches.get(launch.id) !== launch) throw missingLaunch();
    await sweepUploadSessions(store, launch.id);
    if (launch.status === "archived" || launch.status === "closed" || launch.status === "failed") {
      if (store.driver === "postgres") {
        const saved = await store.repositories.launches.findById(launch.id);
        if (saved?.projectId !== launch.projectId) throw missingLaunch();
        if (saved.status === "archived") {
          launch.status = "archived";
          if (saved.archivedAt) launch.archivedAt = saved.archivedAt;
        }
      }
      if (launch.status === "archived")
        return { closed: false, changed: false, message: "Archived launch cannot be closed" };
      return { closed: true, changed: false };
    }

    const run = async (): Promise<CloseResult> => {
      // Another process may have committed an import. Refresh the result set
      // and reserve the new case identities before trying again.
      for (let attempt = 0; attempt < 3; attempt++) {
        const caseIds = launch.results.map(getTestCaseIdentity);
        const result = await serializeWrites<CloseResult | undefined>(
          store.testCases,
          caseIds,
          async () => {
            // A lost reply to a case edit can leave its identity unknown until
            // the database returns. Recover under the locks held by this close.
            if (store.unconfirmedCaseProjects.size) {
              for (const id of caseIds) {
                if (store.unconfirmedCaseProjects.has(id)) await currentCaseForWrite(store, id);
              }
            }
            const outcome =
              store.driver === "postgres"
                ? await closeInPostgres(store, launch, actor, session?.id)
                : { draft: prepareClose(store, launch, session?.id) };
            if ("retryCases" in outcome) return;
            if ("refresh" in outcome && outcome.refresh) {
              launch.results = outcome.refresh.results;
              for (const artifact of outcome.refresh.artifacts)
                store.artifacts.set(artifact.id, artifact);
              return;
            }
            const draft: CloseDraft = outcome.draft!;
            if (draft.changed || draft.session || launch.status !== draft.launch.status) {
              publish(store, launch, draft, actor);
            }
            if (draft.launch.status === "closed" || draft.launch.status === "failed") {
              return { closed: true, changed: draft.changed };
            }
            return {
              closed: false,
              changed: false,
              message: draft.message ?? "Archived launch cannot be closed"
            };
          }
        );
        if (result) return result;
      }
      return { closed: false, changed: false, message: "Launch uploads changed during close" };
    };
    return session ? serializeWrites(store.uploadSessions, [session.id], run) : run();
  });
}

async function archiveInPostgres(store: AppStore, launch: Launch) {
  let submitted = false;
  try {
    return await store.transaction(async (repositories) => {
      // save is an upsert. Never let a stale request recreate a deleted launch.
      const current = await repositories.launches.findById(launch.id, { forUpdate: true });
      if (current?.projectId !== launch.projectId) throw missingLaunch();
      if (current.status === "open" || current.status === "processing") return;
      if (current.status === "archived") return current;
      const now = new Date().toISOString();
      const archived = { ...current, status: "archived" as const, archivedAt: now, updatedAt: now };
      await repositories.launches.save(archived);
      submitted = true;
      return archived;
    });
  } catch (error) {
    if (submitted) {
      const saved = await store.repositories.launches.findById(launch.id);
      if (saved?.projectId === launch.projectId && saved.status === "archived") return saved;
    }
    throw error;
  }
}

export function archiveLaunch(store: AppStore, launch: Launch) {
  return serializeWrites(store.launches, [launch.id], async () => {
    if (store.launches.get(launch.id) !== launch) throw missingLaunch();
    if (launch.status === "open" || launch.status === "processing") return false;
    const saved = store.driver === "postgres" ? await archiveInPostgres(store, launch) : launch;
    if (!saved) return false;
    if (launch.status !== "archived") {
      const archived: Launch = {
        ...launch,
        status: "archived",
        archivedAt: saved.archivedAt ?? new Date().toISOString()
      };
      publish(store, launch, { launch: archived, cases: new Map(), changed: true });
    }
    return true;
  });
}
