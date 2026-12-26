import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { TestRailProjectBatch, TestRailImportStage } from "@testhistory/contracts";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore, TestCaseRecord } from "../store.js";
import { recoverCaseReads } from "../testManagement/caseRecovery.js";
import { railBase, RailError, type TestRailReader } from "./client.js";
import { importCases, type ImportOptions } from "./importCases.js";
import { importAuthoring } from "./importAuthoring.js";
import { importRuns, type RunImportOptions } from "./importRuns.js";
import { importDetails } from "./importDetails.js";
import { ProjectPreview } from "./projectPreview.js";

export const projectStages = ["cases", "authoring", "runs", "details"] as const;
export type ProjectImportOptions = Pick<ImportOptions, "sourceProjectId" | "mode"> & {
  continuation?: string;
  stages?: TestRailImportStage[];
};
export type Position =
  | { stage: "cases" | "authoring"; offset: number; cursor?: NonNullable<ImportOptions["cursor"]> }
  | { stage: "runs"; offset: number; cursor?: NonNullable<RunImportOptions["cursor"]> }
  | { stage: "details"; offset: number };

// No writes during preview. Only source records that would change the target
// need to live past the current request. The regular repositories supply the rest.
export class Projection {
  private used = 0;
  private account = (value: unknown) => {
    this.used += Buffer.byteLength(JSON.stringify(value));
    if (this.used > 64 * 1024 * 1024) throw new RailError("projection_limit");
  };
  readonly data = new ProjectPreview(this.account);
  readonly addCase = (record: TestCaseRecord) => {
    this.account(record);
    this.data.cases.set(record.id, record);
  };
}

type Session = {
  binding: string;
  position: Position;
  projection?: Projection;
};
type Pending = {
  value: Session;
  token: string;
  expires: number;
  timer: NodeJS.Timeout;
};

export function advance(
  batch: TestRailProjectBatch,
  stages: TestRailImportStage[]
): Position | undefined {
  if (batch.report.nextOffset === undefined) {
    const stage = stages[stages.indexOf(batch.stage) + 1];
    return stage ? { stage, offset: 0 } : undefined;
  }
  const offset = batch.report.nextOffset;
  switch (batch.stage) {
    case "cases":
    case "authoring": {
      return {
        stage: batch.stage,
        offset,
        ...(batch.report.nextCursor ? { cursor: batch.report.nextCursor } : {})
      };
    }
    case "runs": {
      return {
        stage: "runs",
        offset,
        ...(batch.report.nextCursor ? { cursor: batch.report.nextCursor } : {})
      };
    }
    case "details":
      return { stage: "details", offset };
  }
}

export async function batchFor(
  app: AppStore,
  projectId: string,
  reader: TestRailReader,
  { mode, sourceProjectId, stages }: ProjectImportOptions,
  actorId: string,
  log: WarningLogger,
  { position, projection }: Omit<Session, "binding">
): Promise<TestRailProjectBatch> {
  const { stage, offset } = position;
  if (app.unconfirmedCaseProjects.size) await recoverCaseReads(app, projectId);
  const store = projection?.data.view(app) ?? app;
  const options = { sourceProjectId, mode, offset };
  switch (stage) {
    case "cases":
    case "authoring": {
      const window = { ...options, ...(position.cursor ? { cursor: position.cursor } : {}) };
      if (stage === "cases") {
        return {
          stage,
          report: await importCases(
            store,
            projectId,
            reader,
            window,
            actorId,
            log,
            projection?.addCase
          )
        };
      }
      return {
        stage,
        report: await importAuthoring(store, projectId, reader, window, actorId, log, true)
      };
    }
    case "runs": {
      const window = { ...options, ...(position.cursor ? { cursor: position.cursor } : {}) };
      return {
        stage,
        report: await importRuns(
          store,
          projectId,
          reader,
          window,
          actorId,
          !stages || stages.includes("details") ? projection?.data.accept : undefined
        )
      };
    }
    case "details":
      return {
        stage,
        report: await importDetails(store, projectId, reader, options, actorId, log)
      };
  }
}

// Continuations are one-use capabilities for a server-selected phase and cursor.
// Bind them to the authenticated actor and the same connection on every request.
// No API key, reader or request object is kept in the registry.
export class ProjectImports {
  private readonly pending = new Map<string, Pending>();
  private readonly key = randomBytes(32);
  private running = 0;

  private discard(owner: string) {
    const previous = this.pending.get(owner);
    if (previous) clearTimeout(previous.timer);
    this.pending.delete(owner);
  }
  close() {
    for (const owner of this.pending.keys()) this.discard(owner);
  }
  private park(owner: string, value: Session) {
    const token = randomUUID();
    const ttl = 10 * 60 * 1000;
    const timer = setTimeout(() => {
      if (this.pending.get(owner)?.token === token) this.discard(owner);
    }, ttl);
    timer.unref();
    this.pending.set(owner, { value, token, expires: Date.now() + ttl, timer });
    return token;
  }
  async run(
    store: AppStore,
    projectId: string,
    reader: TestRailReader,
    options: ProjectImportOptions,
    actorId: string,
    log: WarningLogger
  ): Promise<TestRailProjectBatch> {
    const { sourceProjectId, mode, continuation } = options;
    const stages = projectStages.filter(
      (stage) => !options.stages || options.stages.includes(stage)
    );
    if (!stages.length || (options.stages && stages.length !== options.stages.length))
      throw new RailError("invalid_stages");
    const owner = JSON.stringify([projectId, actorId]);
    const { deployment, email, apiKey } = reader.connection;
    const binding = createHmac("sha256", this.key)
      .update(
        JSON.stringify([
          railBase(reader.connection),
          deployment,
          email,
          apiKey,
          sourceProjectId,
          mode,
          stages
        ])
      )
      .digest("hex");
    let session: Session;
    if (continuation !== undefined) {
      const saved = this.pending.get(owner);
      if (
        !saved ||
        saved.expires <= Date.now() ||
        saved.token !== continuation ||
        saved.value.binding !== binding
      )
        throw new RailError("invalid_continuation");
      session = saved.value;
    } else {
      const dependencies =
        (stages.includes("cases") && (stages.includes("authoring") || stages.includes("runs"))) ||
        (stages.includes("runs") && stages.includes("details"));
      session = {
        binding,
        position: { stage: stages[0]!, offset: 0 },
        ...(mode === "preview" && dependencies ? { projection: new Projection() } : {})
      };
    }
    this.discard(owner);
    if (this.pending.size + this.running >= 4) throw new RailError("migration_busy");
    this.running++;
    try {
      const batch = await batchFor(store, projectId, reader, options, actorId, log, session);
      if (reader.signal.aborted) throw new RailError("deadline");
      const next = advance(batch, stages);
      if (!next) return batch;
      if (next.stage === batch.stage && next.offset <= session.position.offset)
        throw new RailError("pagination");
      if (next.stage === "details") session.projection?.data.cases.clear();
      session.position = next;
      batch.continuation = this.park(owner, session);
      return batch;
    } finally {
      this.running--;
    }
  }
}
