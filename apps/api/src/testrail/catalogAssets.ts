import { createHash } from "node:crypto";
import type {
  TestRailAsset,
  TestRailExtrasReport,
  TestRailImportCounts
} from "@testhistory/contracts";
import type { ConfigurationGroup, SuiteBaseline, TestSuite } from "@testhistory/domain";
import type { AppStore } from "../store.js";
import { historyKey } from "../memoryInventory.js";
import { railBase, RailError, railSourceId, type Row, type TestRailReader } from "./client.js";
import { recordIssue } from "./importIssues.js";

type Issue = TestRailExtrasReport["issues"][number];
type Native = ConfigurationGroup | TestSuite | SuiteBaseline;
type Counts = TestRailImportCounts;

// JSONB may reorder object keys, but array order (including step order) is significant.
function digest(value: unknown) {
  const json = JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]])
        )
      : v
  );
  return createHash("sha256").update(json).digest("hex");
}

export function catalogAsset(
  projectId: string,
  sourceId: string,
  kind: string,
  sourceKey: string,
  data: Row,
  ownerId?: string
): TestRailAsset {
  return {
    id: sourceId + "-" + kind + "-" + sourceKey,
    projectId,
    sourceId,
    kind,
    sourceKey,
    ...(ownerId ? { ownerId } : {}),
    data,
    digest: digest(data)
  };
}

function snapshot<T>(map: Map<string, T>, key: string) {
  const previous = map.get(key);
  return () => {
    if (previous === undefined) map.delete(key);
    else map.set(key, previous);
  };
}

function nativeMembers(item: Native) {
  if ("values" in item) return item.values.map((v) => v.id);
  if ("cases" in item) return item.cases.map((v) => v.id);
  return item.caseIds;
}

export class Catalog {
  readonly sourceId: string;
  constructor(
    readonly store: AppStore,
    readonly projectId: string,
    readonly reader: TestRailReader,
    readonly sourceProjectId: number,
    readonly mode: TestRailExtrasReport["mode"],
    readonly report: TestRailExtrasReport
  ) {
    this.sourceId = railSourceId(projectId, railBase(reader.connection), sourceProjectId);
  }
  active() {
    if (this.reader.signal.aborted) throw new RailError("deadline");
  }
  problem(error: unknown, where: Partial<Issue> = {}) {
    if (
      !(error instanceof RailError) ||
      [
        "deadline",
        "http-401",
        "http-429",
        "row-limit",
        "request-limit",
        "timeout",
        "connection"
      ].includes(error.reason)
    )
      throw error;
    const counter = ["source_removed", "local_changes", "duplicate"].includes(error.reason)
      ? "conflicts"
      : error.reason === "missing_case"
        ? "skipped"
        : "failed";
    recordIssue(this.report, { ...where, reason: error.reason }, counter);
  }
  asset(kind: string, id: number, data: Row, ownerId?: string) {
    return catalogAsset(this.projectId, this.sourceId, kind, String(id), data, ownerId);
  }

  // An inventory entry and its source fingerprint form one write. For large
  // metadata tables compare a bounded page in one query, never one per case.
  async save(
    count: Counts,
    items: TestRailAsset[],
    inventory?: { item: Native; previous: Native | undefined }
  ) {
    if (!items.length) return;
    this.active();
    const { store, projectId, mode } = this;
    const tally = await store.transaction(async ({ railMigration: repo }) => {
      const existing = new Map(
        (
          await repo.findAssets(
            projectId,
            items.map((x) => x.id)
          )
        ).map((x) => [x.id, x])
      );
      const updates: TestRailAsset[] = [];
      const totals: Counts = { created: 0, updated: 0, unchanged: 0 };
      // The PostgreSQL adapter sanitizes thrown exceptions. Return expected
      // pre-write conflicts so the job can report them and keep processing.
      for (const row of items) {
        const previous = existing.get(row.id);
        if (
          previous &&
          (previous.sourceId !== row.sourceId ||
            previous.kind !== row.kind ||
            previous.ownerId !== row.ownerId ||
            previous.sourceKey !== row.sourceKey)
        )
          return new RailError("local_changes");
        if (inventory) {
          const native = inventory.previous;
          if (native ? previous?.data.inventoryDigest !== digest(native) : previous)
            return new RailError("local_changes");
          if (native) {
            const ids = new Set(nativeMembers(inventory.item));
            if (nativeMembers(native).some((id) => !ids.has(id)))
              return new RailError("source_removed");
          }
        }
        if (previous?.digest === row.digest) totals.unchanged++;
        else {
          totals[previous ? "updated" : "created"]++;
          updates.push(row);
        }
      }
      if (mode === "apply" && updates.length) {
        if (this.reader.signal.aborted) return new RailError("deadline");
        const undo: (() => void)[] = [];
        try {
          const item = inventory?.item;
          if (item && "values" in item) {
            undo.push(snapshot(store.configurationGroups, historyKey(projectId, item.id)));
            await repo.upsertGroup(item);
          } else if (item && "caseIds" in item) {
            undo.push(snapshot(store.testSuites, historyKey(projectId, item.id)));
            await repo.upsertSuite(item);
          } else if (item) {
            undo.push(snapshot(store.suiteBaselines, historyKey(projectId, item.id)));
            await repo.upsertBaseline(item);
          }
          if (store.driver !== "postgres")
            for (const entry of updates)
              undo.push(snapshot(store.railAssets, historyKey(projectId, entry.id)));
          await repo.saveAssets(updates);
          store.flushPersistence?.();
        } catch (error) {
          if (store.driver !== "postgres") for (const restore of undo) restore();
          throw error;
        }
      }
      return totals;
    });
    if (tally instanceof RailError) throw tally;
    this.report.processed += items.length;
    for (const key of ["created", "updated", "unchanged"] as const) count[key] += tally[key];
  }
  async inventory(
    count: Counts,
    kind: string,
    id: number,
    data: Row,
    item: Native,
    previous: Native | undefined
  ) {
    if (previous) item.createdAt = previous.createdAt;
    const row = this.asset(kind, id, { ...data, inventoryDigest: digest(item) }, item.id);
    await this.save(count, [row], { item, previous });
  }
}
