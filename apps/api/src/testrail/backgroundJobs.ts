import { randomUUID } from "node:crypto";
import type { RailJobRecord, RailJobGrant } from "@testhistory/domain";
import type { TestRailConnection, TestRailJob, TestRailJobStage } from "@testhistory/contracts";
import type { ServiceLogger } from "../serviceLogger.js";
import type { AppStore } from "../store.js";
import { hydrateTestCase } from "../postgresAppStore.js";
import { serializeWrites } from "../serializeWrites.js";
import { RailError } from "./client.js";
import { connectionFor, saveConnection, openConnection } from "./jobConnection.js";
import { validEncryptedConnection } from "../railMigrationStorage.js";
import { canRecover } from "./jobAuthorization.js";
import { projectStages } from "./importProject.js";
import { appendEvent, nextBatch, restorePreview } from "./jobBatch.js";

export const jobStages = [...projectStages, "extras"] as const;
export type StartJob = TestRailConnection &
  Pick<TestRailJob, "mode" | "sourceProjectId" | "estimates"> & {
    stages?: TestRailJobStage[];
    previousJobId?: string;
  };
type Work = { controller: AbortController; done: Promise<void> };
type Cached = {
  connection: TestRailConnection;
  actorId: string;
  expires: number;
  timer: NodeJS.Timeout;
};
const leaseMs = 240000;
const now = () => new Date().toISOString();
const conflict = (error: unknown) =>
  error instanceof Error && error.message === "Job version conflict";

export class BackgroundJobs {
  private work = new Map<string, Work>();
  private cache = new Map<string, Cached>();
  private closing = false;
  private timer: NodeJS.Timeout | undefined;
  private scanning: Promise<void> | undefined;
  constructor(
    private store: AppStore,
    private active: Set<string>,
    private logger: ServiceLogger
  ) {}
  private get repo() {
    return this.store.repositories.railMigration;
  }

  async startRecovery() {
    if (this.timer || this.closing) return;
    this.timer = setInterval(() => void this.scan(), 10000);
    this.timer.unref();
    await this.scan();
  }

  private scan() {
    if (this.closing || this.scanning) return this.scanning;
    this.scanning = this.reclaimExpired()
      .catch(() => this.logger.error("Could not check for interrupted TestRail imports"))
      .finally(() => {
        this.scanning = undefined;
      });
    return this.scanning;
  }

  private async reclaimExpired() {
    if (this.active.size >= 4) return;
    // A file store has a single process owner. All its non-local workers
    // died with the previous process, even if a lease is still in the future.
    const before = this.store.driver === "file" ? "9999-12-31T23:59:59.999Z" : now();
    for (const record of await this.repo.listExpiredJobs(before, 8)) {
      if (this.closing || this.active.size >= 4) return;
      const { job } = record;
      if (this.active.has(job.projectId)) continue;
      try {
        if (job.pauseRequested || !record.encryptedConnection) {
          await this.stop(record, job.pauseRequested ? "paused" : "interrupted", true);
          continue;
        }
        if (!(await canRecover(this.store, record))) {
          await this.stop(record, "access_revoked", true);
          continue;
        }
        const connection = openConnection(record);
        if (!connection) {
          await this.stop(record, "connection_unavailable", true);
          continue;
        }
        appendEvent(job, "recovered");
        // Compare and swap the *running* record. Never give up its project
        // slot or issue a source request until the new lease is committed.
        await this.launch(record, connection, true);
      } catch (error) {
        if (!conflict(error) && !(error instanceof RailError && error.reason === "migration_busy"))
          this.logger.error({ jobId: job.id }, "Could not recover TestRail import");
      }
    }
  }

  async close() {
    this.closing = true;
    clearInterval(this.timer);
    for (const entry of this.work.values()) entry.controller.abort("shutdown");
    await this.scanning;
    await Promise.all([...this.work.values()].map((w) => w.done));
    for (const key of this.cache.keys()) this.forget(key);
  }

  private forget(id: string) {
    clearTimeout(this.cache.get(id)?.timer);
    this.cache.delete(id);
  }

  private remember(record: RailJobRecord, connection: TestRailConnection) {
    const { job, actorId } = record;
    if (
      record.encryptedConnection ||
      this.closing ||
      job.status !== "paused" ||
      actorId === "system"
    )
      return;
    if (this.cache.size >= 16) this.forget(this.cache.keys().next().value!);
    const ttl = 600000;
    const timer = setTimeout(() => this.forget(job.id), ttl);
    timer.unref();
    this.cache.set(job.id, { connection, actorId, expires: Date.now() + ttl, timer });
  }

  private cached(id: string, actorId: string) {
    const item = this.cache.get(id);
    return item && item.actorId === actorId && item.expires > Date.now()
      ? item.connection
      : undefined;
  }

  private savedConnection(record: RailJobRecord, actorId: string) {
    if (actorId === "system" || actorId !== record.actorId) return;
    return record.encryptedConnection
      ? openConnection(record)
      : this.cached(record.job.id, actorId);
  }

  public view(record: RailJobRecord, actorId: string, summary = false): TestRailJob {
    const { job } = record;
    return {
      ...job,
      log: summary ? [] : job.log,
      needsConnection:
        (job.status === "paused" || job.status === "failed") &&
        !this.savedConnection(record, actorId)
    };
  }

  private async commit(record: RailJobRecord, version: number | null, release = false) {
    const value = {
      ...record,
      version: (version ?? 0) + 1,
      job: { ...record.job, updatedAt: now() }
    };
    if (value.job.status === "running")
      value.leaseUntil = new Date(release ? 0 : Date.now() + leaseMs).toISOString();
    else {
      delete value.leaseUntil;
      delete value.job.pauseRequested;
      if (
        !validEncryptedConnection(value.encryptedConnection) ||
        value.job.reason === "access_revoked" ||
        value.job.status === "completed" ||
        value.job.status === "partial" ||
        value.job.reason === "http-401" ||
        value.job.reason === "http-403"
      )
        delete value.encryptedConnection;
    }
    await this.repo.saveJob(value, version);
    return value;
  }

  private async recover(record: RailJobRecord) {
    if (
      record.job.status !== "running" ||
      record.encryptedConnection ||
      this.work.has(record.job.id) ||
      (record.leaseUntil && record.leaseUntil > now())
    )
      return record;
    try {
      return await this.stop(record, "interrupted", true);
    } catch (error) {
      if (!conflict(error)) throw error;
      return this.find(record.job.projectId, record.job.id);
    }
  }

  private async find(projectId: string, id: string): Promise<RailJobRecord> {
    const item = await this.repo.findJob(projectId, id);
    if (!item) throw new RailError("job_not_found");
    return item;
  }

  async get(projectId: string, id: string) {
    return this.recover(await this.find(projectId, id));
  }

  async list(projectId: string) {
    const items = await this.repo.listJobs(projectId, 20);
    return Promise.all(items.slice(0, 20).map((item) => this.recover(item)));
  }

  private async stop(
    record: RailJobRecord,
    reason: string,
    paused: boolean
  ): Promise<RailJobRecord> {
    const job = { ...record.job, reason, log: [...record.job.log] };
    job.status = paused ? "paused" : "failed";
    appendEvent(job, reason);
    try {
      return await this.commit({ ...record, job }, record.version);
    } catch (error) {
      if (!conflict(error)) throw error;
      const current = await this.find(job.projectId, job.id);
      if (
        current.job.status === "running" &&
        current.job.pauseRequested &&
        !record.job.pauseRequested
      )
        return this.stop(current, "paused", true);
      throw error;
    }
  }

  async start(
    projectId: string,
    actorId: string,
    body: StartJob,
    grant: RailJobGrant = { kind: "session" }
  ) {
    const { sourceProjectId, mode, deployment, estimates } = body;
    const { sourceId, connection } = connectionFor(projectId, body, sourceProjectId);
    const stages = jobStages.filter((stage) => !body.stages || body.stages.includes(stage));
    if (body.previousJobId) {
      const previous = await this.find(projectId, body.previousJobId);
      if (
        previous.sourceId !== sourceId ||
        previous.job.deployment !== deployment ||
        stages.some((s) => !previous.job.stages.includes(s))
      )
        throw new RailError("source_mismatch");
    }
    const job: TestRailJob = {
      id: randomUUID(),
      projectId,
      sourceProjectId,
      mode,
      deployment,
      stages,
      stage: stages[0]!,
      status: "running",
      batches: 0,
      log: [],
      omitted: 0,
      reports: {},
      createdAt: now(),
      updatedAt: now(),
      ...(estimates ? { estimates } : {})
    };
    return this.launch(
      { job, version: 0, sourceId, actorId, grant, position: { stage: job.stage, offset: 0 } },
      connection
    );
  }

  async resume(
    projectId: string,
    id: string,
    actorId: string,
    body?: TestRailConnection,
    grant: RailJobGrant = { kind: "session" }
  ) {
    const record = await this.get(projectId, id);
    if (record.job.status !== "paused" && record.job.status !== "failed")
      throw new RailError("invalid_job_state");
    if (!record.job.stages.includes(record.job.stage)) throw new RailError("invalid_job_state");
    const input = body ?? this.savedConnection(record, actorId);
    if (!input) throw new RailError("connection_required");
    const { sourceId, connection } = connectionFor(projectId, input, record.job.sourceProjectId);
    if (sourceId !== record.sourceId || input.deployment !== record.job.deployment)
      throw new RailError("source_mismatch");
    delete record.job.reason;
    record.job.status = "running";
    return this.launch({ ...record, actorId, grant }, connection);
  }

  async pause(projectId: string, id: string) {
    const record = await this.get(projectId, id);
    if (record.job.status !== "running") return record;
    const local = this.work.get(id);
    if (local) {
      local.controller.abort("pause");
      await local.done;
      return this.get(projectId, id);
    }
    // A worker on another API instance checks the version on each checkpoint.
    // Keep the unique running slot until that worker acknowledges the pause.
    if (record.job.pauseRequested) return record;
    if (!record.leaseUntil || record.leaseUntil <= now()) return this.stop(record, "paused", true);
    record.job.pauseRequested = true;
    return this.commit(record, record.version);
  }

  private async launch(initial: RailJobRecord, connection: TestRailConnection, reclaim = false) {
    const { projectId, id } = initial.job;
    if (this.closing || this.active.has(projectId) || this.active.size >= 4)
      throw new RailError("migration_busy");
    this.active.add(projectId);
    try {
      if (!reclaim) {
        saveConnection(initial, connection, this.store.driver !== "memory");
        if ((await this.list(projectId)).some((item) => item.job.status === "running"))
          throw new RailError("migration_busy");
      }
      const record = await this.commit(initial, initial.version || null);
      this.forget(id);
      const controller = new AbortController();
      if (this.closing) controller.abort("shutdown");
      const done = new Promise<void>((resolve) => setImmediate(resolve))
        .then(() => this.run(record, connection, controller.signal))
        .catch(() => this.logger.error({ jobId: id }, "Could not persist TestRail checkpoint"))
        .finally(() => {
          this.work.delete(id);
          this.active.delete(projectId);
        });
      this.work.set(id, { controller, done });
      return record;
    } catch (error) {
      this.active.delete(projectId);
      if (conflict(error)) throw new RailError("migration_busy");
      throw error;
    }
  }

  // Another API process can own the previous checkpoint. Refresh its imported
  // cases before resolving dependencies against this process's read cache.
  private async refreshCases(
    record: RailJobRecord,
    signal: AbortSignal,
    renew: () => Promise<void>
  ) {
    if (this.store.driver !== "postgres") return;
    const { testCases, repositories } = this.store;
    const projectId = record.job.projectId;
    let cursor: string | undefined;
    do {
      if (signal.aborted) throw new RailError("deadline");
      const page = await repositories.testCases.listByProject(projectId, {
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      const imported = page.items.filter(
        (item) => item.id.startsWith(record.sourceId + "-C") && item.testRailImport
      );
      await serializeWrites(
        testCases,
        imported.map((item) => item.id),
        async () => {
          for (const row of imported) {
            const current = testCases.get(row.id);
            if (current && current.updatedAt >= row.updatedAt) continue;
            const value = hydrateTestCase(row, []);
            if (current) value.historyVersions = current.historyVersions;
            testCases.set(row.id, value);
          }
        }
      );
      cursor = page.nextCursor;
      await renew();
    } while (cursor);
  }

  private async run(initial: RailJobRecord, connection: TestRailConnection, signal: AbortSignal) {
    let record = initial;
    const { id, projectId } = initial.job;
    const ctx = { connection, signal, store: this.store, log: this.logger };
    let renewedAt = Date.now();
    try {
      const renew = async () => {
        if (Date.now() - renewedAt > 30000) {
          record = await this.commit(record, record.version);
          renewedAt = Date.now();
        }
      };
      await this.refreshCases(record, signal, renew);
      await restorePreview(ctx, record, renew);
      while (!signal.aborted) {
        const next = await nextBatch(ctx, record);
        if (signal.aborted) break;
        // File-backed data must reach disk before its checkpoint advances.
        if (record.job.mode === "apply") this.store.flushPersistence?.();
        record = await this.commit(next, record.version);
        if (record.job.status !== "running") return;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    } catch (error) {
      if (conflict(error)) {
        const current = await this.find(projectId, id);
        if (current.job.status !== "running" || !current.job.pauseRequested) return;
        record = current;
      } else if (!signal.aborted) {
        await this.stop(record, error instanceof RailError ? error.reason : "save_failed", false);
        return;
      }
    }
    if (signal.reason === "shutdown" && record.encryptedConnection && !record.job.pauseRequested) {
      try {
        await this.commit(record, record.version, true);
        return;
      } catch (error) {
        if (!conflict(error)) throw error;
        record = await this.find(projectId, id);
        if (record.job.status !== "running" || !record.job.pauseRequested) return;
      }
    }
    const interrupted = signal.reason === "shutdown" && !record.job.pauseRequested;
    const paused = await this.stop(record, interrupted ? "interrupted" : "paused", true);
    this.remember(paused, connection);
  }
}
