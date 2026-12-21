import type {
  TestRailAsset,
  TestRailCaseCursor,
  TestRailExtrasCursor,
  TestRailJob,
  TestRailJobStage,
  TestRailRunImportReport
} from "@testhistory/contracts";
import type { ConfigurationGroup, RunContext, SuiteBaseline, TestSuite } from "./testInventory.js";

export type RailJobGrant =
  { kind: "session" | "trusted" } | { kind: "project-token" | "personal-token"; tokenId: string };

export type RailJobRecord = {
  grant?: RailJobGrant;
  job: TestRailJob;
  version: number;
  actorId: string;
  sourceId: string;
  leaseUntil?: string;
  encryptedConnection?: string;
  position: {
    stage: TestRailJobStage;
    offset: number;
    cursor?: TestRailCaseCursor | NonNullable<TestRailRunImportReport["nextCursor"]>;
    extras?: TestRailExtrasCursor;
  };
};

export type RailMigrationRepository = {
  listJobs(projectId: string, limit?: number): Promise<RailJobRecord[]>;
  listExpiredJobs(before: string, limit: number): Promise<RailJobRecord[]>;
  findJob(projectId: string, id: string): Promise<RailJobRecord | undefined>;
  saveJob(value: RailJobRecord, expectedVersion: number | null): Promise<void>;
  listAssets(
    projectId: string,
    filter: { sourceId?: string; kind?: string; ownerId?: string },
    offset: number,
    limit: number
  ): Promise<TestRailAsset[]>;
  findAsset(projectId: string, id: string): Promise<TestRailAsset | undefined>;
  findAssets(projectId: string, ids: string[]): Promise<TestRailAsset[]>;
  saveAssets(items: TestRailAsset[]): Promise<void>;
  saveBlob(item: TestRailAsset, body: Uint8Array): Promise<void>;
  readBlob(projectId: string, id: string): Promise<Uint8Array | undefined>;
  upsertSuite(item: TestSuite): Promise<void>;
  upsertGroup(item: ConfigurationGroup): Promise<void>;
  upsertBaseline(item: SuiteBaseline): Promise<void>;
  linkRun(projectId: string, runId: string, context: RunContext): Promise<void>;
};
