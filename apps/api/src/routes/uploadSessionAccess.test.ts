import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createApiApp } from "../app.js";
import { createAppStore } from "../store.js";
import { hashApiTokenSecret } from "./project-auth.js";
import { getProjectAccessSettings } from "./projectSettings.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const read = "uploads:read launches:read";
const write = "uploads:write";
const all = read + " " + write;
const spec = { path: "private-result.json", totalChunks: 1 };
const content = JSON.stringify({ uuid: "private-result", name: "test", status: "passed" });
const actions = ["session", "status", "chunks/0", "complete", "abort"] as const;
type Action = (typeof actions)[number] | "process";

function scoped(project: string, scopes = all, actor = "project-owner") {
  return {
    "x-testhistory-project-scope": project,
    "x-testhistory-scopes": scopes,
    "x-testhistory-actor-id": actor
  };
}

function submit(app: FastifyInstance, id: string, action: Action, headers: Record<string, string>) {
  const url = `/api/v1/uploads/${id}/${action}`;
  if (action === "chunks/0")
    return app.inject({ method: "PUT", url, headers, payload: { content } });
  const method = action === "session" || action === "status" ? "GET" : "POST";
  return app.inject({ method, url, headers });
}

function expectRedacted(response: { statusCode: number; body: string }, label: string) {
  expect(response.statusCode, label).toBe(403);
  expect(JSON.parse(response.body), label).toMatchObject({
    error: "PermissionDeniedError",
    redacted: true
  });
  expect(response.body, label).not.toMatch(
    /private-result|"session"|"files"|"job"|"cleanup"|"missing"/
  );
}

describe("chunked session project permissions", () => {
  it("checks each generated role, project and scope combination throughout the session", async () => {
    const { app, store, launch, state } = await uploadHarness();
    const project = store.projects.get(launch.projectId)!;
    const settings = getProjectAccessSettings(project, project.createdAt);
    project.accessSettings = settings;
    const member = settings.memberships[0]!;
    const createUrl = `/api/v1/launches/${launch.id}/uploads/chunked`;
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    let trial = 0;
    for (const role of ["owner", "maintainer", "editor", "ci", "viewer"] as const) {
      for (const scope of [project.id, project.key.toLowerCase(), "*", "another-project"]) {
        for (const scopes of [read, write, all, "uploads:read", "launches:read"]) {
          const label = [role, scope, scopes].join(" / ");
          const headers = scoped(scope, scopes);
          const own = scope !== "another-project";
          const canRead = own && (scopes === read || scopes === all);
          const canWrite = own && role !== "viewer" && (scopes === write || scopes === all);
          member.role = "owner";
          const created = await app.inject({
            method: "POST",
            url: createUrl,
            headers: scoped(project.id, write),
            payload: spec
          });
          expect(created.statusCode, label).toBe(201);
          const id = created.json<{ id: string }>().id;
          member.role = role;
          const terminal =
            trial++ % 2 ? (["abort", "complete"] as const) : (["complete", "abort"] as const);
          let status = "open";
          let chunks = 0;
          const jobs = store.uploadJobs.size;
          for (const action of [
            "chunks/0",
            "session",
            ...terminal,
            "status",
            "chunks/0"
          ] as const) {
            const reading = action === "session" || action === "status";
            const before = structuredClone(state(id));
            const response = await submit(app, id, action, headers);
            if (!(reading ? canRead : canWrite)) {
              expectRedacted(response, label);
              expect(state(id), label).toEqual(before);
            } else if (reading) {
              expect(response.statusCode, label).toBe(200);
              expect(response.json().status, label).toBe(status);
            } else if (status !== "open") {
              expect(response.statusCode, label).toBe(409);
            } else {
              expect(response.statusCode, label).toBe(action === "complete" ? 202 : 200);
              if (action === "chunks/0") chunks++;
              else status = action === "abort" ? "aborted" : "completed";
            }
            expect(state(id), label).toMatchObject({ status, receivedChunks: chunks });
            expect(store.uploadJobs.size, label).toBe(jobs + Number(status === "completed"));
          }
        }
      }
    }
  });

  it("authorizes the persisted launch before reading, expiring or cleaning a cold or stale session", async () => {
    const first = await uploadHarness();
    const id = await first.open(spec);
    expect((await first.put(id, 0, content)).statusCode).toBe(200);
    const otherId = "another-project";
    ensureAllureCtlProject(first.store, otherId);
    const other = createAllureCtlLaunch(first.store, otherId, {});
    const cold = await uploadHarness({ ...first.store, uploadSessions: new Map() });
    const stale = { ...structuredClone(first.state(id)), launchId: other.id };
    first.state(id).expiresAt = new Date(0).toISOString();
    const before = structuredClone(first.state(id));
    const saves = vi.spyOn(first.store.repositories.uploadSessions, "save");
    const remove = vi.spyOn(first.store.artifactObjects, "deleteObjects");
    const writeObject = vi.spyOn(first.store.artifactObjects, "putObject");
    const probe = vi.spyOn(first.store.artifactObjects, "headObject");
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    for (const cache of [undefined, stale]) {
      if (cache) cold.store.uploadSessions.set(id, cache);
      for (const headers of [{}, scoped(otherId), { authorization: "Bearer invalid" }]) {
        for (const action of actions) {
          const denied = await submit(cold.app, id, action, headers);
          expectRedacted(denied, action);
          expect(first.state(id)).toEqual(before);
          expect(cold.store.uploadSessions.get(id)).toBe(cache);
        }
      }
    }
    expect(saves).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(writeObject).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
    cold.store.uploadSessions.clear();
    const allowed = await submit(cold.app, id, "status", scoped(first.launch.projectId, read));
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().status).toBe("expired");
    expect(remove).toHaveBeenCalledOnce();
  });

  it("uses the current scope and role before a workerless development import", async () => {
    const { app, store, launch, open, put, post, state } = await uploadHarness();
    const id = await open(spec);
    await put(id, 0, content);
    const jobId = (await post(id, "complete")).json().job.id as string;
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    const before = structuredClone(state(id));
    const get = vi.spyOn(store.artifactObjects, "getObject");
    const remove = vi.spyOn(store.artifactObjects, "deleteObjects");
    for (const headers of [
      {},
      scoped("foreign"),
      scoped(launch.projectId, read),
      scoped("*", write, "outsider")
    ]) {
      expectRedacted(await submit(app, jobId, "process", headers), "process");
      expect(state(id)).toEqual(before);
      expect(store.uploadJobs.get(jobId)?.status).toBe("queued");
    }
    expect(get).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect((await submit(app, jobId, "process", scoped(launch.projectId, write))).statusCode).toBe(
      200
    );
  });

  it("keeps verified user sessions, project tokens and the worker credential separate", async () => {
    vi.stubEnv("TESTHISTORY_SEED_DEMO_USERS", "true");
    const store = createAppStore();
    const projectId = "client-project";
    ensureAllureCtlProject(store, projectId);
    const project = store.projects.get(projectId)!;
    const launch = createAllureCtlLaunch(store, projectId, {});
    const settings = getProjectAccessSettings(project, project.createdAt);
    project.accessSettings = settings;
    const member = settings.memberships[0]!;
    member.subject = "default-user";
    member.role = "editor";
    const secret = "local-ci-token";
    settings.apiTokens.push({
      id: "client",
      name: "CI",
      prefix: "local",
      fingerprint: "test",
      secretHash: hashApiTokenSecret(secret),
      createdBy: "owner",
      ownerSubject: "ci",
      scopes: ["uploads:write", "uploads:read", "launches:read"],
      status: "active",
      createdAt: project.createdAt,
      updatedAt: project.createdAt
    });
    const token = settings.apiTokens[0]!;
    const app = await createApiApp(store);
    onTestFinished(async () => app.close());
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TESTHISTORY_TRUSTED_HEADER_AUTH", "false");
    vi.stubEnv("TESTHISTORY_WORKER_TOKEN", "worker-only");
    const ci = { authorization: `Bearer ${secret}` };
    const worker = { authorization: "Bearer worker-only" };
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "user", password: "user" }
    });
    expect(login.statusCode).toBe(200);
    const user = { authorization: `Bearer ${login.json().session.token}` };
    const created = await app.inject({
      method: "POST",
      url: `/api/v1/launches/${launch.id}/uploads/chunked`,
      headers: ci,
      payload: spec
    });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;
    expect((await submit(app, id, "chunks/0", ci)).statusCode).toBe(200);
    expect((await submit(app, id, "session", ci)).json().receivedChunks).toBe(1);
    expect((await submit(app, id, "status", user)).statusCode).toBe(200);
    member.role = "viewer";
    expectRedacted(await submit(app, id, "complete", user), "demoted editor");
    member.status = "disabled";
    expectRedacted(await submit(app, id, "session", user), "disabled member");
    token.status = "revoked";
    for (const headers of [ci, worker, scoped(projectId)]) {
      for (const action of actions) {
        expectRedacted(await submit(app, id, action, headers), action);
      }
    }
    token.status = "active";
    const complete = await submit(app, id, "complete", ci);
    expect(complete.statusCode).toBe(202);
    const jobId = complete.json().job.id as string;
    expect((await submit(app, jobId, "process", ci)).statusCode).toBe(401);
    const claim = await app.inject({
      method: "POST",
      url: "/api/v1/uploads/jobs/claim",
      headers: worker,
      payload: { workerId: "worker", source: "chunked-session", limit: 1 }
    });
    expect(claim.statusCode).toBe(200);
    const item = claim.json().items[0];
    expect(item.job.id).toBe(jobId);
    const processed = await app.inject({
      method: "POST",
      url: item.links.process,
      headers: worker,
      payload: { claimToken: item.claim.token }
    });
    expect(processed.statusCode).toBe(200);
    for (const uploadId of [id, jobId]) {
      const status = await submit(app, uploadId, "status", ci);
      expect(status.statusCode).toBe(200);
      expect(status.json().job.importedResults).toBe(1);
    }
  });

  it("serves only AllureCtl sessions through the compatibility reader", async () => {
    const { app, launch, open, put, post } = await uploadHarness();
    const created = await app.inject({
      method: "POST",
      url: "/api/rs/session",
      payload: { launchId: launch.id }
    });
    const readSession = (id: string) => app.inject({ url: `/api/rs/session/${id}` });
    expect((await readSession(created.json().sessionId)).statusCode).toBe(200);
    for (const path of [spec.path, "__allurectl__"]) {
      const id = await open({ path, totalChunks: 1 });
      expect((await readSession(id)).statusCode).toBe(404);
      expect((await put(id, 0, content)).statusCode).toBe(200);
      expect((await readSession(id)).statusCode).toBe(404);
      expect((await post(id, "abort")).statusCode).toBe(200);
      expect((await readSession(id)).statusCode).toBe(404);
    }
  });
});
