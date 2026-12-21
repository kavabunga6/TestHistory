import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  createSecurityAuditEvent,
  type TestHistoryRepositories,
  type Milestone,
  type RailUser
} from "@testhistory/domain";
import { createMemoryInventory, railFileKey } from "../memoryInventory.js";
import { withRunLock } from "../routes/testPlanningAccess.js";
import type { AppStore } from "../store.js";
import { RailError } from "./client.js";
import type { DetailBatch } from "./importDetails.js";
import { recordIssue } from "./importIssues.js";
import { runDigest } from "./saveRuns.js";

type Report = DetailBatch["report"];
type Issue = Report["issues"][number];
function warn(report: Report, issue: Issue) {
  recordIssue(report, issue);
  if (issue.reason === "missing_milestone") report.unlinked++;
  else report.conflicts++;
}
function milestoneDigest(item: Milestone) {
  return createHash("sha256")
    .update(JSON.stringify([item.name, item.description, item.status, item.dueDate, item.parentId]))
    .digest("hex");
}
function checkHierarchy(records: Map<string, Milestone>) {
  const done = new Set<string>();
  for (const entry of records.values()) {
    const path = new Set<string>();
    let node: Milestone | undefined = entry;
    while (node && !done.has(node.id)) {
      if (path.has(node.id)) throw new RailError("invalid_milestone");
      path.add(node.id);
      node = node.parentId ? records.get(node.parentId) : undefined;
    }
    for (const id of path) done.add(id);
  }
}
async function catalog(repos: TestHistoryRepositories, batch: DetailBatch) {
  const { projectId, sourceId, sourceProjectId, report } = batch;
  const users: RailUser[] = [],
    milestones: Milestone[] = [],
    runs: { id: string; milestoneId: string; digest: string }[] = [];
  if (!batch.first) return { users, milestones, runs };
  if (batch.users.length) {
    const previous = new Map(
      (await repos.testInventory.listRailUsers(projectId)).map((u) => [u.id, u])
    );
    for (const row of batch.users) {
      const user = { ...row, projectId, sourceProjectId, id: sourceId + "-U" + row.userId };
      const current = previous.get(user.id);
      if (isDeepStrictEqual(user, current)) report.users.unchanged++;
      else {
        report.users[current ? "updated" : "created"]++;
        users.push(user);
      }
    }
  }
  const known = new Map(
    (await repos.milestones.listByProject(projectId))
      .filter(
        (m) =>
          m.testRail?.sourceProjectId === sourceProjectId &&
          m.id === sourceId + "-M" + m.testRail.milestoneId
      )
      .map((m) => [m.id, m])
  );
  const created = new Set<string>();
  for (const row of batch.milestones) {
    const { milestoneId, parentId, createdAt, startsAt, completedAt, ...fields } = row;
    const id = sourceId + "-M" + milestoneId;
    const old = known.get(id);
    const parent = parentId ? sourceId + "-M" + parentId : undefined;
    if (parent && !known.has(parent))
      warn(report, { milestoneId: parentId!, reason: "missing_milestone" });
    const item: Milestone = {
      ...fields,
      id,
      projectId,
      createdAt: old?.createdAt ?? createdAt ?? new Date().toISOString(),
      ...(parent && known.has(parent) ? { parentId: parent } : {}),
      testRail: {
        sourceProjectId,
        milestoneId,
        ...(parentId ? { parentId } : {}),
        ...(startsAt ? { startsAt } : {}),
        ...(completedAt ? { completedAt } : {}),
        digest: ""
      }
    };
    item.testRail!.digest = milestoneDigest(item);
    if (isDeepStrictEqual(old, item)) {
      report.milestones.unchanged++;
      continue;
    }
    if (old && old.testRail?.digest !== milestoneDigest(old)) {
      warn(report, { milestoneId, reason: "local_changes" });
      continue;
    }
    if (
      report.mode === "apply" &&
      !isDeepStrictEqual(old, await repos.milestones.findById(projectId, id, true))
    ) {
      throw new RailError("local_changes");
    }
    if (!old) created.add(id);
    report.milestones[old ? "updated" : "created"]++;
    known.set(id, item);
    milestones.push(item);
  }
  // Existing ancestors outside this export can also introduce a cycle.
  checkHierarchy(known);
  const links = await repos.testRuns.listRailMilestones(projectId, sourceId);
  for (const { planId, milestoneId } of links.plans) {
    const id = sourceId + "-M" + milestoneId;
    if (!known.has(id)) warn(report, { planId, milestoneId, reason: "missing_milestone" });
    else if (created.has(id)) report.linkedPlans++;
  }
  for (const { runId, milestoneId, currentId } of links.runs) {
    const id = sourceId + "-M" + milestoneId;
    if (!known.has(id)) {
      warn(report, { runId, milestoneId, reason: "missing_milestone" });
      continue;
    }
    if (currentId === id) continue;
    const current = await repos.testRuns.findById(
      projectId,
      sourceId + "-R" + runId,
      report.mode === "apply"
    );
    const ref = current?.context?.testRail;
    if (
      !current ||
      current.milestoneId ||
      !ref ||
      ref.sourceProjectId !== sourceProjectId ||
      ref.digest !== runDigest(current) ||
      (ref.milestoneId && ref.milestoneId !== milestoneId)
    ) {
      warn(report, { runId, milestoneId, reason: "local_changes" });
      continue;
    }
    if (report.mode === "apply")
      runs.push({
        id: current.id,
        milestoneId: id,
        digest: runDigest({ ...current, milestoneId: id })
      });
    report.linkedRuns++;
  }
  return { users, milestones, runs };
}

export async function saveDetails(
  store: AppStore,
  batch: DetailBatch,
  actorId: string,
  signal: AbortSignal,
  log?: Pick<import("fastify").FastifyBaseLogger, "warn">
) {
  const { projectId, report, files } = batch;
  const check = () => {
    if (signal.aborted) throw new RailError("deadline");
  };
  const rollback: (() => void)[] = [];
  const oldKeys: ReturnType<typeof railFileKey>[] = [],
    newKeys: ReturnType<typeof railFileKey>[] = [];
  async function cleanup(keys: typeof oldKeys) {
    if (!keys.length) return;
    try {
      await store.artifactObjects.deleteObjects(keys);
    } catch {
      log?.warn(
        { projectId, count: keys.length },
        "Could not remove obsolete TestRail result objects"
      );
    }
  }
  function capture<T>(map: Map<string, T>, id: string) {
    if (store.driver === "postgres") return;
    const old = map.get(id);
    rollback.push(() => {
      if (old === undefined) map.delete(id);
      else map.set(id, old);
    });
  }
  await withRunLock(store, async () => {
    try {
      check();
      const saved = await store.transaction(async (repos) => {
        const { users, milestones, runs } = await catalog(repos, batch);
        check();
        if (
          report.mode === "preview" ||
          !(users.length + milestones.length + runs.length + files.length)
        )
          return;
        const event = createSecurityAuditEvent({
          projectId,
          type: "testrail.imported",
          outcome: "allowed",
          occurredAt: new Date().toISOString(),
          actor: { type: "actor", actorId },
          resource: { type: "project", id: projectId },
          metadata: {
            sourceProjectId: batch.sourceProjectId,
            users: users.length,
            milestones: milestones.length,
            linkedRuns: runs.length,
            files: files.length
          }
        });
        // Disk I/O can yield to the snapshot timer. Publish no in-memory data
        // until every blob has been staged and verified.
        if (store.driver !== "postgres" && files.length) {
          const pending = new Map<string, (typeof files)[number]["file"]>();
          const staging = createMemoryInventory({ ...store, railFiles: pending });
          for (const { file, body } of files) {
            check();
            const previous = store.railFiles.get(file.id);
            if (previous) pending.set(file.id, previous);
            if (!previous || previous.sha256 !== file.sha256) {
              newKeys.push(railFileKey(file));
              if (previous) oldKeys.push(railFileKey(previous));
            }
            await staging.saveRailFile(file, body);
          }
          check();
          for (const [id, file] of pending) {
            capture(store.railFiles, id);
            store.railFiles.set(id, file);
          }
        }
        for (const user of users) capture(store.railUsers, user.id);
        if (users.length) await repos.testInventory.saveRailUsers(users);
        for (const item of milestones) {
          check();
          capture(store.milestones, item.id);
          await repos.milestones.save(item);
        }
        for (const run of runs) {
          check();
          capture(store.testRuns, run.id);
          await repos.testRuns.linkRailMilestone(projectId, run.id, run.milestoneId, run.digest);
        }
        if (store.driver === "postgres")
          for (const { file, body } of files) {
            check();
            await repos.testInventory.saveRailFile(file, body);
          }
        check();
        rollback.push(() => {
          const i = store.securityAuditEvents.findIndex((e) => e.id === event.id);
          if (i !== -1) store.securityAuditEvents.splice(i, 1);
        });
        await repos.securityAudit.append({
          ...event,
          createdAt: event.occurredAt,
          updatedAt: event.occurredAt,
          version: 1
        });
        store.flushPersistence?.();
        return event;
      });
      if (saved && store.driver === "postgres") store.securityAuditEvents.push(saved);
    } catch (error) {
      for (const restore of rollback.reverse()) restore();
      await cleanup(newKeys);
      throw error instanceof RailError ? error : new RailError("save_failed");
    }
    await cleanup(oldKeys);
  });
}
