import type { TestRailConnection } from "@testhistory/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { TestRailReader, type Row } from "./client.js";
import { readRailMilestones, readRailUsers } from "./readDetails.js";

const cloud: TestRailConnection = {
  deployment: "cloud",
  baseUrl: "https://team.testrail.io",
  email: "tester@example.test",
  apiKey: "fictional-rail-key"
};
const server: TestRailConnection = {
  ...cloud,
  deployment: "server",
  baseUrl: "https://source.example.test/tools/testrail/index.php"
};
const item = { id: 2, name: "Release", project_id: 7 };

function fixture(users: Row[], milestones: Row[], connection = cloud, limit = 2) {
  vi.stubEnv("TESTHISTORY_OUTBOUND_HOST_ALLOWLIST", "source.example.test");
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const base = connection.deployment === "cloud" ? cloud.baseUrl + "/index.php" : server.baseUrl;
    expect(url.startsWith(base + "?/api/v2/")).toBe(true);
    expect(init).toMatchObject({ method: "GET", redirect: "manual" });
    const path = url.split("?/api/v2/")[1]!;
    calls.push(path);
    const [endpoint, bound] = path.split("&offset=");
    expect(["get_milestones/7", "get_users/7"]).toContain(endpoint);
    const key = endpoint === "get_milestones/7" ? "milestones" : "users";
    const source = key === "users" ? users : milestones;
    if (connection.deployment === "server") return Response.json(source);
    const offset = Number(bound ?? 0);
    const rows = source.slice(offset, offset + limit);
    const next = offset + rows.length;
    return Response.json({
      [key]: rows,
      offset,
      size: rows.length,
      limit,
      _links: { next: next < source.length ? "/api/v2/ignored/100&offset=" + next : null }
    });
  });
  return { reader: new TestRailReader(connection, new AbortController().signal), calls };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("keeps other users' email addresses out of public names", async () => {
  const { reader } = fixture(
    [{ id: 94, name: "Someone <other@example.test>", email: "other@example.test" }],
    []
  );
  expect(await readRailUsers(reader, 7)).toEqual([
    { userId: 94, name: "TestRail #94", email: "other@example.test", active: true }
  ]);
});

it.each([cloud, server])(
  "reads only the $deployment project members and retains original account IDs independently of login",
  async (connection) => {
    const first = {
      id: 42,
      name: "Ada",
      email: cloud.email,
      is_active: 1,
      is_admin: true,
      role: "Admin",
      group_ids: [1],
      project_id: 7
    };
    const { reader, calls } = fixture(
      [
        first,
        { id: 5, name: "Lee" },
        { ...first, is_active: true },
        { id: 8, name: "Former member", email: cloud.email, is_active: false }
      ],
      [],
      connection
    );
    expect(await readRailUsers(reader, 7)).toEqual([
      { userId: 5, name: "Lee", active: true },
      { userId: 8, name: "Former member", email: cloud.email, active: false },
      { userId: 42, name: "Ada", email: cloud.email, active: true }
    ]);
    expect(calls).toEqual(
      connection.deployment === "cloud" ? ["get_users/7", "get_users/7&offset=2"] : ["get_users/7"]
    );
  }
);

it.each([cloud, server])(
  "reads $deployment nested and flat milestones before their children, with optional creation dates",
  async (connection) => {
    const child = {
      id: 1,
      name: "Preview",
      is_completed: 1,
      started_on: 20,
      start_on: 10,
      completed_on: 100,
      description: "Notes",
      due_on: 86401
    };
    const { reader, calls } = fixture(
      [],
      [
        { ...child, parent_id: 2 },
        { ...item, created_on: 0, start_on: 12, milestones: [child] },
        { id: 3, name: "Backfill", parent_id: 99 }
      ],
      connection
    );
    expect(await readRailMilestones(reader, 7)).toEqual([
      {
        milestoneId: 2,
        name: item.name,
        status: "open",
        createdAt: "1970-01-01T00:00:00.000Z",
        startsAt: "1970-01-01T00:00:12.000Z"
      },
      { milestoneId: 3, name: "Backfill", status: "open", parentId: 99 },
      {
        milestoneId: 1,
        name: "Preview",
        parentId: 2,
        status: "closed",
        description: "Notes",
        startsAt: "1970-01-01T00:00:20.000Z",
        completedAt: "1970-01-01T00:01:40.000Z",
        dueDate: "1970-01-02"
      }
    ]);
    expect(calls).toEqual(
      connection.deployment === "cloud"
        ? ["get_milestones/7", "get_milestones/7&offset=2"]
        : ["get_milestones/7"]
    );
  }
);

it("keeps every unique member and child once across generated page orders and tree shapes", async () => {
  for (let n = 0; n < 34; n++) {
    const rows = Array.from({ length: n }, (_, i) => ({
      id: i + 1,
      name: "Member " + i,
      ...(i ? { parent_id: 1 + ((n * 13) % i) } : {})
    }));
    const read = async (source: Row[], limit: number) => {
      const { reader } = fixture(source, source, cloud, limit);
      return {
        users: await readRailUsers(reader, 7),
        milestones: await readRailMilestones(reader, 7)
      };
    };
    const original = await read(rows, 8);
    const reversed = await read([...rows, ...rows.slice(2)].reverse(), 1 + (n % 7));
    expect(reversed).toEqual(original);
    expect(original.users.map((x) => x.userId)).toEqual(rows.map((x) => x.id));
    const seen = new Set<number>();
    for (const value of original.milestones) {
      expect(value.parentId).toBe(rows[value.milestoneId - 1]!.parent_id);
      if (value.parentId) expect(seen.has(value.parentId)).toBe(true);
      seen.add(value.milestoneId);
    }
    expect(seen.size).toBe(n);
    if (n) {
      const cycle = rows.map(({ id, name }) => ({ id, name, parent_id: (id % n) + 1 }));
      await expect(readRailMilestones(fixture([], cycle, server).reader, 7)).rejects.toHaveProperty(
        "reason",
        "invalid_milestone"
      );
    }
  }
});

it("rejects foreign owners, ambiguous duplicates, malformed values and leaked credentials", async () => {
  for (const rows of [
    [{ ...item, project_id: 5 }],
    [{ ...item, id: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...item, name: " " }],
    [item, { ...item, name: "Different" }],
    [{ ...item, name: "x".repeat(201) }],
    [{ ...item, name: cloud.apiKey }]
  ]) {
    const { reader } = fixture(rows, rows);
    await expect(readRailUsers(reader, 7)).rejects.toHaveProperty("reason");
    await expect(readRailMilestones(reader, 7)).rejects.toHaveProperty("reason");
  }
  for (const patch of [
    { email: "not an email" },
    { email: "a@b\nc@d" },
    { is_active: "0" },
    { email: cloud.apiKey + "@example.test" },
    { email: Buffer.from(cloud.email + ":" + cloud.apiKey).toString("base64") + "@example.test" }
  ]) {
    await expect(
      readRailUsers(fixture([{ ...item, ...patch }], []).reader, 7)
    ).rejects.toHaveProperty("reason", "invalid_user");
  }
  for (const patch of [
    { due_on: -1 },
    { started_on: 253402300800 },
    { created_on: "12" },
    { is_completed: "1" },
    { description: cloud.apiKey },
    { description: cloud.email },
    { description: "a".repeat(10001) },
    { milestones: {} },
    { milestones: [{ id: 3, name: "Child", parent_id: 1 }] }
  ])
    await expect(
      readRailMilestones(fixture([], [{ ...item, ...patch }]).reader, 7)
    ).rejects.toHaveProperty("reason", "invalid_milestone");
  await expect(
    readRailMilestones(
      fixture([], [{ ...item, milestones: [{ ...item, id: 1, project_id: 8 }] }]).reader,
      7
    )
  ).rejects.toHaveProperty("reason", "project_mismatch");
});

it("never falls back to the installation directory after a permission error", async () => {
  const { reader } = fixture([], []);
  const fetch = vi.fn().mockResolvedValueOnce(new Response(cloud.apiKey, { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  await expect(readRailUsers(reader, 7)).rejects.toHaveProperty("reason", "http-403");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]![0]).toBe(cloud.baseUrl + "/index.php?/api/v2/get_users/7");
});

it("bounds both catalog cardinality and cumulative normalized UTF-8 bytes", async () => {
  const entries = Array.from({ length: 10_000 }, (_, i) => ({ id: i + 1, name: "Release" }));
  const { reader } = fixture(entries, entries, server);
  expect(await readRailUsers(reader, 7)).toHaveLength(10_000);
  expect(await readRailMilestones(reader, 7)).toHaveLength(10_000);
  entries.push({ id: 10_001, name: "Too many" });
  await expect(readRailUsers(reader, 7)).rejects.toHaveProperty("reason", "import_limit");
  await expect(readRailMilestones(reader, 7)).rejects.toHaveProperty("reason", "import_limit");
  const description = "я".repeat(10_000);
  vi.spyOn(reader, "list").mockImplementation(async function* () {
    for (let id = 1; id <= 900; id++) yield { ...item, id, description };
  });
  await expect(readRailMilestones(reader, 7)).rejects.toHaveProperty("reason", "import_limit");
});
