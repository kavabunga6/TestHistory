import { createHash } from "node:crypto";
import type { TestRailDetailsImportReport as Report } from "@testhistory/contracts";
import type { RailFile, ManualResult, TestHistoryRepositories } from "@testhistory/domain";
import { railFileId } from "../railInventory.js";
import type { WarningLogger } from "../serviceLogger.js";
import type { AppStore } from "../store.js";
import { railSourceId, railBase, RailError, type TestRailReader } from "./client.js";
import { recordIssue, recordSkip } from "./importIssues.js";
import { readRailUsers, readRailMilestones } from "./readDetails.js";
import { readResultAttachments } from "./resultAttachments.js";
import { saveDetails } from "./saveDetails.js";

export type DetailOptions = {
  sourceProjectId: number;
  mode: Report["mode"];
  offset?: number;
  limit?: number;
};
export type DetailFile = { file: RailFile; body: Buffer };
export type DetailBatch = {
  projectId: string;
  sourceId: string;
  sourceProjectId: number;
  users: Awaited<ReturnType<typeof readRailUsers>>;
  milestones: Awaited<ReturnType<typeof readRailMilestones>>;
  files: DetailFile[];
  report: Report;
  first: boolean;
};
type Issue = Report["issues"][number];
// The source can omit earlier files. Count the union so repeated incomplete
// manifests cannot bypass the limits or silently erase historical evidence.
function withinLimits(
  existing: Iterable<RailFile>,
  testId: number,
  changes: Omit<RailFile, "sha256">[]
) {
  const all = new Map<string, Omit<RailFile, "sha256">>();
  for (const file of existing) if (file.testId === testId) all.set(file.id, file);
  for (const file of changes) all.set(file.id, file);
  const sizes = new Map<number, { bytes: number; count: number }>();
  let total = 0;
  for (const file of all.values()) {
    const item = sizes.get(file.resultId) ?? { bytes: 0, count: 0 };
    item.bytes += file.size;
    total += file.size;
    item.count++;
    if (item.bytes > 2 * 1024 * 1024 || item.count > 10) return false;
    sizes.set(file.resultId, item);
  }
  return all.size <= 100 && total <= 16 * 1024 * 1024;
}
function failed(report: Report, error: unknown, where: Partial<Issue>, unsupported?: string) {
  if (
    !(error instanceof RailError) ||
    ["deadline", "http-401", "http-429", "row-limit", "request-limit"].includes(error.reason)
  )
    throw error;
  const reason =
    unsupported && ["http-400", "http-404"].includes(error.reason) ? unsupported : error.reason;
  recordIssue(report, { ...where, reason }, "failed");
}

async function sourceCatalog(reader: TestRailReader, batch: DetailBatch) {
  const { sourceProjectId, report } = batch;
  try {
    batch.milestones = await readRailMilestones(reader, sourceProjectId);
  } catch (error) {
    failed(report, error, {});
  }
  try {
    batch.users = await readRailUsers(reader, sourceProjectId);
  } catch (error) {
    failed(report, error, {}, "unsupported_users");
  }
}

async function collectFiles(
  repos: TestHistoryRepositories,
  reader: TestRailReader,
  batch: DetailBatch,
  offset: number,
  limit: number
) {
  const { report, projectId, sourceId, sourceProjectId } = batch;
  const targets = await repos.testRuns.listRailTargets(projectId, sourceId, offset, limit + 1);
  const window = targets.slice(0, limit);
  let bytes = 0;
  let index = offset;
  // Fetch only events for tests in this window. A single run can have 50,000 results.
  for (const runId of new Set(window.map((t) => t.runId))) {
    const id = sourceId + "-R" + runId;
    const tests = window.filter((t) => t.runId === runId);
    const history = await repos.testRuns.listHistory(
      projectId,
      id,
      tests.map((t) => t.testId)
    );
    const byTest = new Map<number, ManualResult[]>();
    for (const result of history) {
      if (!result.testRail) continue;
      const key = result.testRail.testId;
      const items = byTest.get(key) ?? [];
      items.push(result);
      byTest.set(key, items);
    }
    const resultIds = history.flatMap((r) => (r.testRail ? [r.testRail.resultId] : []));
    const existing = new Map(
      (await repos.testInventory.listRailFiles(projectId, id, resultIds)).map((file) => [
        file.id,
        file
      ])
    );
    const owners = new Set<string>();
    for (const { testId, caseId } of tests) {
      const results = byTest.get(testId) ?? [];
      try {
        const { files, unlinked } = await readResultAttachments(reader, {
          sourceProjectId,
          runId,
          caseId,
          testId,
          results
        });
        const changed: Omit<RailFile, "sha256">[] = [];
        const conflicts: Issue[] = [];
        let unchanged = 0;
        // A manifest can reuse an attachment from another test outside the
        // current window. Report that conflict before fetching the body.
        const ids = files
          .map((f) => railFileId(id, f.attachmentId))
          .filter((key) => !existing.has(key));
        if (ids.length) {
          const other = await repos.testInventory.listRailFiles(projectId, id, { ids });
          for (const file of other) existing.set(file.id, file);
        }
        for (const row of files) {
          const file = {
            ...row,
            projectId,
            runId: id,
            testId,
            id: railFileId(id, row.attachmentId)
          };
          const last = existing.get(file.id);
          if (
            owners.has(file.id) ||
            (last && (last.testId !== testId || last.resultId !== file.resultId))
          ) {
            conflicts.push({
              reason: "attachment-conflict",
              runId,
              testId,
              resultId: row.resultId
            });
            continue;
          }
          owners.add(file.id);
          if (last && last.size === file.size && last.name === file.name) unchanged++;
          else changed.push(file);
        }
        const within = withinLimits(existing.values(), testId, changed);
        // Split at a test boundary. Never hold the binary contents of an entire project.
        const size = changed.reduce((sum, file) => sum + file.size, 0);
        if (
          within &&
          (bytes + size > 32 * 1024 * 1024 ||
            (index > offset && reader.requests + changed.length + 1 >= reader.maxRequests))
        ) {
          report.nextOffset = index;
          return;
        }
        // Deferred tests are read again. Count conflicts only in their own batch.
        for (const conflict of conflicts) recordIssue(report, conflict, "conflicts");
        if (!within) throw new RailError("attachment-limit");
        bytes += size;
        report.files.unchanged += unchanged;
        if (unlinked) {
          report.unlinked += unlinked;
          report.skipped += unlinked;
          recordIssue(report, { reason: "missing_result", runId, testId });
        }
        const downloaded: DetailFile[] = [];
        for (const meta of changed) {
          if (report.mode === "apply") {
            try {
              const body = Buffer.alloc(meta.size);
              await reader.readAttachmentInto(meta.attachmentId, body);
              const sha256 = createHash("sha256").update(body).digest("hex");
              downloaded.push({ file: { ...meta, sha256 }, body });
            } catch (error) {
              failed(report, error, { runId, testId, resultId: meta.resultId });
              break;
            }
          }
        }
        // A smaller replacement may make room for a new file. If that
        // download fails, keep the old set intact for this entire test.
        if (report.mode === "preview" || downloaded.length === changed.length) {
          for (const meta of changed) report.files[existing.has(meta.id) ? "updated" : "created"]++;
          batch.files.push(...downloaded);
        } else if (changed.length > 1) {
          recordSkip(report, { reason: "attachments_skipped", runId, testId }, changed.length - 1);
        }
      } catch (error) {
        failed(report, error, { runId, testId }, "unsupported_attachments");
      }
      index++;
      report.processed++;
    }
  }
  if (targets.length > limit) report.nextOffset = index;
}

export async function importDetails(
  store: AppStore,
  projectId: string,
  reader: TestRailReader,
  options: DetailOptions,
  actorId: string,
  log?: WarningLogger
): Promise<Report> {
  const { sourceProjectId, mode, offset = 0, limit = 25 } = options;
  await reader.single("get_project", sourceProjectId);
  const sourceId = railSourceId(projectId, railBase(reader.connection), sourceProjectId);
  const counts = () => ({ created: 0, updated: 0, unchanged: 0 });
  const report: Report = {
    mode,
    status: "complete",
    processed: 0,
    users: counts(),
    milestones: counts(),
    files: counts(),
    linkedRuns: 0,
    linkedPlans: 0,
    unlinked: 0,
    conflicts: 0,
    skipped: 0,
    failed: 0,
    issues: []
  };
  const batch: DetailBatch = {
    projectId,
    sourceId,
    sourceProjectId,
    report,
    first: offset === 0,
    users: [],
    milestones: [],
    files: []
  };
  if (batch.first) await sourceCatalog(reader, batch);
  await collectFiles(store.repositories, reader, batch, offset, limit);
  if (batch.first || batch.files.length)
    await saveDetails(store, batch, actorId, reader.signal, log);
  return report;
}
