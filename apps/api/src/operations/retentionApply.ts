import type { ArtifactDescriptor } from "@testhistory/artifacts";
import type { Launch, TestHistoryRepositories } from "@testhistory/domain";
import { randomUUID } from "node:crypto";
import {
  retentionLimits,
  type RetentionFailure,
  type RetentionApplied,
  type RetentionStatus
} from "@testhistory/contracts";
import { serializeWrites } from "../serializeWrites.js";
import { cleanupLaunchArtifacts } from "../routes/launchDeletionCleanup.js";
import { loadCommittedData } from "../routes/uploadRefresh.js";
import type { AppStore } from "../store.js";
import { hydrateLaunch } from "../storeMappers.js";
import type { BackupService } from "./backupService.js";
import {
  dataForRetention,
  planRetention,
  type PlanningData,
  type RetentionConfirmation
} from "./retentionPlan.js";

const conflict = { ok: false, error: "plan_changed" } as const;
const unavailable = { ok: false, error: "backup_required" } as const;
const denied = { ok: false, error: "permission_denied" } as const;
const failed = { ok: false, error: "write_failed" } as const;

async function lockedRecords(
  repositories: TestHistoryRepositories,
  launchIds: string[]
): Promise<PlanningData | undefined> {
  const projects: AppStore["projects"] = new Map();
  const defectMuteAuditEvents: AppStore["defectMuteAuditEvents"] = [];
  const launches = new Map<string, Launch>();
  const artifacts = new Map<string, ArtifactDescriptor>();
  const sessions: Array<{ launchId: string; status: string }> = [];
  const jobs: Array<{ launchId: string; status: string }> = [];
  for (const id of launchIds) {
    const held = await repositories.uploadSessions.listByLaunch(id, { forUpdate: true });
    const launch = await repositories.launches.findById(id, { forUpdate: true });
    if (!launch || launch.status !== "closed") return;
    if (!projects.has(launch.projectId)) {
      const project = await repositories.projects.findById(launch.projectId, true);
      if (!project) return;
      projects.set(launch.projectId, project);
      for (const event of (await repositories.defectMuteAudit.listByProject(launch.projectId))
        .items)
        defectMuteAuditEvents.push(event);
    }
    const saved = await loadCommittedData(repositories, id);
    launches.set(id, { ...hydrateLaunch(launch), results: saved.results } as Launch);
    for (const artifact of saved.artifacts) artifacts.set(artifact.id, artifact);
    for (const item of held.items) sessions.push(item);
    for (const item of (await repositories.uploadJobs.listByLaunch(id)).items) jobs.push(item);
  }
  return { launches, artifacts, sessions, jobs, projects, defectMuteAuditEvents };
}

// Commit metadata and cleanup intent together. Physical deletion uses the existing recovery
// queue, so failed/partial object deletes never turn a retry into a second metadata change.
async function detach(
  store: AppStore,
  id: string,
  launchIds: string[],
  files: ArtifactDescriptor[],
  matches: (records: PlanningData) => boolean,
  authorized: () => boolean
) {
  const keys = files.map((file) => file.storageKey);
  if (store.driver === "postgres") {
    const committed = await store.transaction(async (repositories) => {
      const records = await lockedRecords(repositories, launchIds);
      const queue = repositories.launches.artifactCleanup;
      if (!queue?.enqueue || !records || !matches(records) || !authorized()) return false;
      await queue.enqueue(id, keys);
      for (const file of files) await repositories.artifacts.deleteById(file.id);
      return true;
    });
    if (!committed) return false;
    for (const file of files) store.artifacts.delete(file.id);
    return true;
  }
  if (store.driver !== "file" || !store.flushPersistence || !authorized()) return false;
  store.pendingLaunchArtifactCleanup.set(id, keys);
  for (const file of files) store.artifacts.delete(file.id);
  try {
    store.flushPersistence();
  } catch (error) {
    store.pendingLaunchArtifactCleanup.delete(id);
    for (const file of files) store.artifacts.set(file.id, file);
    throw error;
  }
  return true;
}

function prepareRetention(
  store: AppStore,
  backups: BackupService,
  filter: RetentionConfirmation,
  actor: string,
  secret: Buffer,
  authorized: () => boolean
) {
  const fresh = () => {
    const elapsed = Date.now() - Date.parse(filter.asOf);
    return elapsed >= 0 && elapsed <= retentionLimits.planMinutes * 60000;
  };
  if (!authorized()) return denied;
  if (filter.confirmed !== true || !fresh()) return conflict;
  const reviewed = (data: PlanningData) => planRetention(data, filter, filter.asOf, actor, secret);
  const plan = reviewed(dataForRetention(store));
  if (!plan.selected.length || plan.preview.confirmation !== filter.confirmation) return conflict;
  const verification = backups.verifyForCleanup();
  if (!verification) return unavailable;
  const id = randomUUID();
  const status = {
    id,
    selected: plan.preview.selected,
    selectedBytes: plan.preview.selectedBytes,
    startedAt: new Date().toISOString()
  };
  return { ok: true as const, status, run: () => run().finally(verification.release) };

  async function run(): Promise<RetentionApplied | RetentionFailure> {
    const refs = await verification?.ready.catch(() => undefined);
    if (
      !refs ||
      !plan.selected.every((file) => {
        const ref = refs.get(file.storageKey);
        return (
          ref &&
          ref.sha256 === file.sha256 &&
          ref.originalBytes === file.originalBytes &&
          ref.storedBytes === file.storedBytes &&
          ref.compression === file.compression
        );
      })
    )
      return unavailable;
    const launchIds = [...new Set(plan.selected.map((file) => file.launchId))].sort();
    const matches = (records: PlanningData) =>
      reviewed(records).preview.confirmation === filter.confirmation;
    try {
      const committed = await serializeWrites(store.launches, launchIds, async () => {
        // The confirmation had to be fresh when accepted. A full restore drill
        // may take longer. Revalidate current authority and exact file identities.
        if (!authorized() || !matches(dataForRetention(store))) return false;
        return detach(store, id, launchIds, plan.selected, matches, authorized);
      });
      if (!committed) return authorized() ? conflict : denied;
    } catch {
      return failed;
    }
    const complete = await cleanupLaunchArtifacts(store, id);
    return {
      ok: true,
      id,
      removed: plan.selected.length,
      bytes: plan.preview.selectedBytes,
      pending: !complete
    };
  }
}

export function retentionService(store: AppStore, backups: BackupService, secret: Buffer) {
  let latest: RetentionStatus = { status: "idle" };
  let current: Promise<RetentionApplied | RetentionFailure> | undefined;
  function start(filter: RetentionConfirmation, actor: string, authorized: () => boolean) {
    if (current) return conflict;
    const work = prepareRetention(store, backups, filter, actor, secret, authorized);
    if (!work.ok) return work;
    latest = { status: "running", ...work.status };
    current = work
      .run()
      .catch(() => failed)
      .then((result) => {
        latest = {
          ...work.status,
          status: "finished",
          finishedAt: new Date().toISOString(),
          result
        };
        current = undefined;
        return result;
      });
    return { ok: true as const, ready: current, accepted: latest };
  }
  function status(): RetentionStatus {
    const progress = backups.status().progress;
    return latest.status === "running" && progress ? { ...latest, progress } : latest;
  }
  return { start, status, settled: () => current };
}
