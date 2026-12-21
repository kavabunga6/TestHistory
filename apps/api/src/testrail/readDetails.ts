import { isDeepStrictEqual } from "node:util";
import type { Milestone, RailUser } from "@testhistory/domain";
import { numeric, object, RailError, type Row, type TestRailReader } from "./client.js";
import { checkSource } from "./importBatch.js";
import { railClosed, railName, railText, railTime } from "./readRun.js";

type User = Pick<RailUser, "userId" | "active" | "name" | "email">;
type SourceMilestone = Pick<Milestone, "name" | "description" | "status" | "dueDate"> & {
  milestoneId: number;
  parentId?: number;
  createdAt?: string;
  startsAt?: string;
  completedAt?: string;
};

const maxRecords = 10_000;

function catalog<T>(reason: "invalid_user" | "invalid_milestone") {
  const byId = new Map<number, T>();
  let bytes = 0;
  function add(id: number, entry: T) {
    if (byId.has(id)) {
      if (!isDeepStrictEqual(byId.get(id), entry)) throw new RailError(reason);
      return;
    }
    bytes += Buffer.byteLength(JSON.stringify(entry));
    if (byId.size >= maxRecords || bytes > 16 * 1024 * 1024) throw new RailError("import_limit");
    byId.set(id, entry);
  }
  return { byId, add };
}

// A project user may sign in with their address. Keep that field in the
// restricted directory, and never echo the login in public display fields.
function hasLogin(reader: TestRailReader, text: string) {
  const login = reader.connection.email.trim();
  return text === login || (login.includes("@") && text.includes(login));
}

export async function readRailUsers(reader: TestRailReader, sourceProjectId: number) {
  const users = catalog<User>("invalid_user");
  // The unscoped endpoint would expose the entire installation's accounts.
  for await (const row of reader.list("get_users/" + numeric(sourceProjectId), "users")) {
    checkSource(row, sourceProjectId);
    const userId = numeric(row.id);
    const name = railName(reader, row.name, "invalid_user");
    const user: User = {
      userId,
      name: hasLogin(reader, name) || /[^\s@]+@[^\s@]+/u.test(name) ? "TestRail #" + userId : name,
      // Older project lists return just ID and name for active members.
      active: row.is_active === undefined || railClosed(row.is_active, "invalid_user")
    };
    if (row.email != null) {
      const email = railText(reader, row.email, 320, "invalid_user").trim();
      if (email) {
        if (!/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+$/u.test(email)) throw new RailError("invalid_user");
        user.email = email;
      }
    }
    users.add(userId, user);
  }
  return [...users.byId.values()].sort((a, b) => a.userId - b.userId);
}

function milestone(reader: TestRailReader, row: Row, nestedIn?: number) {
  const reason = "invalid_milestone";
  const item: SourceMilestone = {
    milestoneId: numeric(row.id),
    name: railName(reader, row.name, reason),
    status: railClosed(row.is_completed, reason) ? "closed" : "open"
  };
  if (row.parent_id != null) item.parentId = numeric(row.parent_id);
  if (nestedIn !== undefined) {
    if (item.parentId !== undefined && item.parentId !== nestedIn) throw new RailError(reason);
    item.parentId = nestedIn;
  }
  if (row.description != null) item.description = railText(reader, row.description, 10000, reason);
  if (hasLogin(reader, item.name) || hasLogin(reader, item.description ?? ""))
    throw new RailError(reason);
  if (row.created_on != null) item.createdAt = railTime(row.created_on, reason);
  if (row.completed_on != null) item.completedAt = railTime(row.completed_on, reason);
  if (row.due_on != null) item.dueDate = railTime(row.due_on, reason).slice(0, 10);
  const start = row.started_on ?? row.start_on;
  if (start != null) item.startsAt = railTime(start, reason);
  return item;
}

function parentFirst(items: Map<number, SourceMilestone>) {
  const result: SourceMilestone[] = [];
  const children = new Map<number, SourceMilestone[]>();
  for (const item of [...items.values()].sort((a, b) => a.milestoneId - b.milestoneId)) {
    const parent = item.parentId;
    if (parent === undefined || !items.has(parent)) {
      // Retain unavailable ancestors by external ID for a later backfill.
      result.push(item);
    } else {
      const siblings = children.get(parent) ?? [];
      siblings.push(item);
      children.set(parent, siblings);
    }
  }
  for (const item of result)
    for (const child of children.get(item.milestoneId) ?? []) result.push(child);
  if (result.length !== items.size) throw new RailError("invalid_milestone");
  return result;
}

export async function readRailMilestones(reader: TestRailReader, sourceProjectId: number) {
  const items = catalog<SourceMilestone>("invalid_milestone");
  const path = "get_milestones/" + numeric(sourceProjectId);
  for await (const root of reader.list(path, "milestones")) {
    const pending: { row: Row; parent?: number }[] = [{ row: root }];
    while (pending.length) {
      const { row, parent } = pending.pop()!;
      checkSource(row, sourceProjectId);
      const item = milestone(reader, row, parent);
      items.add(item.milestoneId, item);
      if (row.milestones == null) continue;
      if (!Array.isArray(row.milestones)) throw new RailError("invalid_milestone");
      if (row.milestones.length + pending.length > maxRecords) throw new RailError("import_limit");
      for (const child of row.milestones)
        pending.push({ row: object(child), parent: item.milestoneId });
    }
  }
  return parentFirst(items.byId);
}
