import type { BackupPage, ServerMetrics } from "@testhistory/contracts";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createLaunch } from "../appTestHelpers.js";
import { operationsFixture } from "../testSupport/operationsFixture.js";

const base = "/api/v1/operations/backups";
const auth = (token: string) => ({ authorization: "Bearer " + token });
const confirmed = (id: string) => ({ confirmed: true, confirmation: id });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function historyFixture() {
  const ops = await operationsFixture();
  const { app, admin, get, post, root } = ops;
  async function status(): Promise<ServerMetrics["backup"]> {
    return (await get(admin)).json().backup;
  }
  const idle = async () =>
    vi.waitFor(async () => expect((await status()).status).toBe("idle"), { timeout: 8000 });
  async function list(query = ""): Promise<BackupPage> {
    const response = await app.inject({ url: base + query, headers: auth(admin) });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    return response.json();
  }
  async function capture() {
    expect((await post("backups")).statusCode).toBe(202);
    await idle();
    return (await list()).items[0]!;
  }
  const remove = (id: string, payload: object = confirmed(id), token = admin) =>
    app.inject({ method: "DELETE", url: base + "/" + id, headers: auth(token), payload });
  const verify = (id: string, token = admin) => post("backups/" + id + "/verify", {}, token);
  const grant = (id: string, token = admin) => post("backups/" + id + "/download", {}, token);
  const download = (id: string, headers: Record<string, string>) =>
    app.inject({ url: base + "/" + id + "/download", headers });
  const volume = join(root, "volume");
  const folders = async () =>
    (await readdir(volume)).filter((name) => name.startsWith("th-")).sort();
  return { ...ops, status, idle, list, capture, remove, verify, grant, download, folders, volume };
}

it("isolates historical drills and invalidates only the selected entry when removed", async () => {
  const {
    list,
    capture,
    verify,
    remove,
    folders,
    volume,
    root,
    artifact,
    app,
    status,
    idle,
    post
  } = await historyFixture();
  expect(await list()).toMatchObject({ total: 0, items: [], unavailable: 0 });
  const first = await capture();
  await createLaunch(app);
  const latest = await capture();
  expect(latest.id).not.toBe(first.id);
  const page = await list("?limit=1&offset=1");
  expect(page).toEqual({ items: [first], offset: 1, limit: 1, total: 2, unavailable: 0 });
  expect((await list("?limit=1")).items).toEqual([latest]);
  expect((await list("?offset=2")).items).toEqual([]);
  const [folder, other] = await folders();
  for (const secret of [
    root,
    folder!,
    other!,
    artifact.storageKey,
    "private test data",
    "verified.thb"
  ])
    expect(JSON.stringify(page)).not.toContain(secret);
  const file = join(volume, folder!, "snapshot.thb");
  const original = await readFile(file);
  const modified = Buffer.from(original);
  modified[0] = modified[0]! ^ 1;
  await writeFile(file, modified);
  const started = await verify(first.id);
  expect(started.statusCode).toBe(202);
  expect(started.json()).toMatchObject({
    operation: "drill",
    checkingId: first.id,
    status: "verify"
  });
  await vi.waitFor(async () => expect((await status()).status).toBe("failed"), { timeout: 8000 });
  expect((await status()).lastId).toBe(latest.id);
  expect((await status()).drill).toBeUndefined();
  expect((await list()).items).toMatchObject([latest, { ...first, drill: { status: "failed" } }]);
  const foreign = join(volume, folder!, "private.txt");
  await writeFile(foreign, "foreign");
  expect((await remove(first.id)).statusCode).toBe(503);
  expect((await list()).items[1]?.drill?.status).toBe("failed");
  expect((await status()).checkingId).toBe(first.id);
  await rename(foreign, join(root, "private.txt"));
  await writeFile(file, original);
  expect((await verify(first.id)).statusCode).toBe(202);
  await idle();
  expect((await list()).items[1]?.drill?.status).toBe("passed");
  expect((await remove(latest.id)).json()).toEqual({ removed: latest.id });
  expect((await status()).lastId).toBe(first.id);
  expect((await status()).drill?.status).toBe("passed");
  expect((await verify(latest.id)).json().error).toBe("backup_missing");
  expect((await remove(latest.id)).statusCode).toBe(409);
  expect((await remove(first.id)).statusCode).toBe(200);
  expect((await status()).last).toBeUndefined();
  expect((await status()).drill).toBeUndefined();
  expect((await post("backups/verify")).json().error).toBe("backup_missing");
  expect((await list()).total).toBe(0);
  expect(await folders()).toEqual([]);
}, 30000);

it("keeps all list and copy operations admin-only, rejects forged IDs and binds confirmation", async () => {
  const { app, admin, user, post, capture, list, verify, grant, download, remove } =
    await historyFixture();
  const { id } = await capture();
  expect((await app.inject({ url: base, headers: auth(user) })).statusCode).toBe(403);
  expect(
    (await app.inject({ url: base, headers: { "x-testhistory-actor-id": "admin" } })).statusCode
  ).toBe(403);
  expect((await verify(id, user)).statusCode).toBe(403);
  expect((await grant(id, user)).statusCode).toBe(403);
  expect((await download(id, auth(user))).statusCode).toBe(403);
  expect((await remove(id, confirmed(id), user)).statusCode).toBe(403);
  for (const q of ["limit=0", "limit=101", "offset=-1", "limit=x", "offset=0.5"])
    expect((await app.inject({ url: base + "?" + q, headers: auth(admin) })).statusCode).toBe(400);
  for (const invalid of ["..%2Fkey", "bad", id + "%2fother", id.slice(0, -1), "%5c" + id]) {
    expect((await verify(invalid)).statusCode).toBe(400);
    expect((await download(invalid, auth(admin))).statusCode).toBe(400);
    expect((await remove(invalid)).statusCode).toBe(400);
  }
  for (const payload of [
    {},
    { confirmed: true },
    { ...confirmed(id), confirmed: false },
    confirmed("other"),
    { ...confirmed(id), path: "other" }
  ])
    expect((await remove(id, payload)).statusCode).toBe(400);
  expect((await post("backups/" + id + "/verify", { path: "other" })).statusCode).toBe(400);
  expect((await list()).total).toBe(1);
});

it("streams a scoped encrypted tar with a single-use native download grant and revocation", async () => {
  const { app, admin, user, grant, download, capture, root, store, remove } =
    await historyFixture();
  const { id } = await capture();
  const second = await capture();
  const issue = async () => {
    const r = await grant(id);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ expiresInSeconds: 60 });
    const header = String(r.headers["set-cookie"]);
    expect(header).toContain(
      "Path=" + base + "/" + id + "/download; HttpOnly; SameSite=Strict; Max-Age=60"
    );
    return header.split(";")[0]!;
  };
  const cookie = await issue();
  expect((await remove(id)).json()).toMatchObject({ error: "operation_busy" });
  expect((await download(second.id, { cookie })).statusCode).toBe(403);
  expect((await download(id, { cookie, ...auth(user) })).statusCode).toBe(403);
  expect((await download(id, { cookie, "sec-fetch-site": "cross-site" })).statusCode).toBe(403);
  expect((await app.inject({ url: base, headers: { cookie } })).statusCode).toBe(403);
  const r = await download(id, { cookie });
  expect(r.statusCode).toBe(200);
  expect(r.headers["content-disposition"]).toMatch(/^attachment; filename="testhistory-.*\.tar"$/);
  expect(r.headers["cache-control"]).toContain("no-store");
  expect(r.headers["content-type"]).toBe("application/x-tar");
  expect(Number(r.headers["content-length"])).toBe(r.rawPayload.length);
  expect(r.rawPayload.length % 512).toBe(0);
  expect(r.rawPayload.includes("private test data")).toBe(false);
  expect(r.rawPayload.includes((await readFile(join(root, "key"), "utf8")).trim())).toBe(false);
  expect((await download(id, { cookie })).statusCode).toBe(403);
  expect((await download(id, auth(admin))).rawPayload.equals(r.rawPayload)).toBe(true);
  const expired = await issue();
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61000);
  expect((await download(id, { cookie: expired })).statusCode).toBe(403);
  now.mockRestore();
  const revoked = await issue();
  store.userSessions.clear();
  expect((await download(id, { cookie: revoked })).statusCode).toBe(403);
});

it("skips incomplete and out-of-scope archives and refuses an archive replaced after selection", async () => {
  const { capture, verify, grant, remove, volume, folders, list } = await historyFixture();
  const { id } = await capture();
  const next = await capture();
  const [name, other] = await folders();
  const path = join(volume, name!);
  await mkdir(join(volume, name!.replace(/^th-[a-f0-9]{16}/, "th-0000000000000000")));
  await mkdir(join(volume, name!.slice(0, -12) + "eeeeeeeeeeee"));
  await rename(path, join(volume, "old"));
  await rename(join(volume, other!), path);
  for (const r of [await grant(id), await verify(id), await remove(id), await remove(next.id)])
    expect(r.json().error).toBe("backup_missing");
  const page = await list();
  expect(page).toMatchObject({ total: 2, unavailable: 1 });
  expect(page.items).toHaveLength(1);
  expect(
    (await list("?limit=1&offset=0")).items.length + (await list("?limit=1&offset=1")).items.length
  ).toBe(1);
  expect(page.items[0]?.id).not.toBe(id);
  await writeFile(join(path, "private.txt"), "foreign");
  expect((await grant(page.items[0]!.id)).statusCode).toBe(409);
  expect((await remove(page.items[0]!.id)).statusCode).toBe(503);
  expect(await readFile(join(path, "private.txt"), "utf8")).toBe("foreign");
});
