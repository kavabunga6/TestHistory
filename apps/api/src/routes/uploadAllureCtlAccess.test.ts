import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppStore, type AppStore } from "../store.js";
import { getProjectAccessSettings } from "./projectSettings.js";
import { hashApiTokenSecret } from "./project-auth.js";
import { createAllureCtlLaunch, ensureAllureCtlProject } from "./uploadAllureCtl.js";
import { uploadHarness } from "./uploadSessionTestHelpers.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const launchWrite = "launches:write";
const uploadWrite = "uploads:write";
const writes = launchWrite + " " + uploadWrite;
const read = "uploads:read launches:read";
const all = writes + " " + read;
const file = {
  path: "private-result.json",
  content: JSON.stringify({ uuid: "private-id", status: "passed", name: "private test" })
};

function scoped(project: string, scopes: string) {
  return {
    "x-testhistory-project-scope": project,
    "x-testhistory-scopes": scopes,
    "x-testhistory-actor-id": "project-owner"
  };
}

type Call = { url: string; body?: object };

function send(app: FastifyInstance, { url, body }: Call, headers: Record<string, string>) {
  return body
    ? app.inject({ method: "POST", url, headers, payload: body })
    : app.inject({ method: "GET", url, headers });
}

function snapshot(store: AppStore) {
  return structuredClone({
    projects: store.projects,
    launches: store.launches,
    sessions: store.uploadSessions,
    jobs: store.uploadJobs,
    cases: store.testCases,
    artifacts: store.artifacts,
    deliveries: store.integrationDeliveries
  });
}

function redacted(response: { statusCode: number; body: string }, label: string) {
  expect(response.statusCode, label).toBe(403);
  expect(JSON.parse(response.body), label).toMatchObject({
    error: "PermissionDeniedError",
    redacted: true
  });
  expect(response.body, label).not.toMatch(
    /private-|private test|"files"|"launchId"|"sessionId"|"closePipeline"|"counters"/
  );
}

describe("AllureCtl project permissions", () => {
  it("checks generated project, role and scope denials before state inspection or writes", async () => {
    const { app, store, launch, open, put, state } = await uploadHarness();
    const { projectId, id: launchId } = launch;
    const project = store.projects.get(projectId)!;
    project.accessSettings = getProjectAccessSettings(project, project.createdAt);
    const member = project.accessSettings.memberships[0]!;
    const opened = await send(app, { url: "/api/rs/session", body: { launchId } }, {});
    expect(opened.statusCode).toBe(201);
    const session = "/api/rs/session/" + opened.json().id;
    expect((await send(app, { url: session + "/file", body: file }, {})).statusCode).toBe(200);
    const pending = await open({ path: "private-artifact", totalChunks: 2 });
    await put(pending, 0, "data");
    state(pending).expiresAt = new Date(0).toISOString();
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    const storage = vi.spyOn(store.artifactObjects, "putObject");
    const remove = vi.spyOn(store.artifactObjects, "deleteObjects");
    const transaction = vi.spyOn(store, "transaction");

    const calls: Array<Call & { grants: string }> = [
      { url: "/api/rs/launch", body: { projectId }, grants: launchWrite },
      { url: `/api/rs/launch/${launchId}/close`, body: {}, grants: launchWrite },
      { url: "/api/rs/session", body: { launchId }, grants: uploadWrite },
      { url: "/api/rs/session", body: { projectId }, grants: writes },
      { url: session, grants: read },
      { url: session + "/file", body: file, grants: uploadWrite },
      { url: session + "/close", body: {}, grants: writes },
      { url: `/api/rs/import/${projectId}`, body: { ...file, launchId }, grants: uploadWrite },
      { url: `/api/rs/import/${projectId}`, body: file, grants: writes },
      { url: "/api/allurectl/upload", body: { ...file, launchId }, grants: uploadWrite },
      {
        url: "/api/allurectl/upload",
        body: { ...file, launchId, closeLaunch: true },
        grants: writes
      },
      {
        url: `/api/allurectl/upload?launchId=${launchId}&closeLaunch=true`,
        body: file,
        grants: writes
      }
    ];
    for (const role of ["owner", "maintainer", "editor", "ci", "viewer"] as const) {
      member.role = role;
      const before = snapshot(store);
      for (const projectScope of [projectId, "another-project"]) {
        for (const scopes of [
          "",
          read,
          "launches:read",
          "uploads:read",
          launchWrite,
          uploadWrite,
          all
        ]) {
          for (const call of calls) {
            const permitted =
              projectScope === projectId &&
              (call.grants === read || role !== "viewer") &&
              call.grants.split(" ").every((grant) => scopes.split(" ").includes(grant));
            if (permitted) continue;
            const label = [role, projectScope, scopes, call.url].join(" / ");
            redacted(await send(app, call, scoped(projectScope, scopes)), label);
            expect(snapshot(store), label).toEqual(before);
          }
        }
      }
    }
    for (const call of calls) redacted(await send(app, call, {}), call.url);
    expect(transaction).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(state(pending).status).toBe("open");
  });

  it("uses the stored launch for stale and cold sessions and conflicting route, query and body IDs", async () => {
    const first = await uploadHarness();
    const { projectId, id: launchId } = first.launch;
    const created = await send(first.app, { url: "/api/rs/session", body: { launchId } }, {});
    const id = created.json().sessionId as string;
    const session = "/api/rs/session/" + id;
    const foreign = "other-project";
    ensureAllureCtlProject(first.store, foreign);
    const otherLaunch = createAllureCtlLaunch(first.store, foreign, {});
    const cold = await uploadHarness({ ...first.store, uploadSessions: new Map() });
    const stale = { ...structuredClone(first.state(id)), launchId: otherLaunch.id };
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    const before = snapshot(first.store);
    for (const cache of [undefined, stale]) {
      if (cache) cold.store.uploadSessions.set(id, cache);
      for (const call of [
        { url: session + "?projectId=" + foreign },
        { url: session + "/file", body: { ...file, projectId: foreign, launchId: otherLaunch.id } },
        { url: session + "/close?launchId=" + otherLaunch.id, body: {} },
        { url: "/api/rs/launch/" + launchId + "/close?projectId=" + foreign, body: {} },
        { url: "/api/rs/session", body: { launchId, projectId: foreign } },
        { url: "/api/rs/import/" + foreign, body: { ...file, launchId, projectId } },
        {
          url: "/api/allurectl/upload?launchId=" + launchId,
          body: { ...file, projectId: foreign }
        },
        { url: "/api/allurectl/upload?launchId=" + otherLaunch.id, body: { ...file, launchId } }
      ]) {
        redacted(await send(cold.app, call, scoped(foreign, all)), call.url);
        const conflict = await send(cold.app, call, scoped(projectId, all));
        expect(conflict.statusCode, call.url).toBe(400);
        expect(conflict.json().code).toBe("allurectl.target.conflict");
        expect(cold.store.uploadSessions.get(id)).toBe(cache);
        expect(snapshot(first.store)).toEqual(before);
      }
      const allowed = await send(cold.app, { url: session }, scoped(projectId, read));
      expect(allowed.json()).toMatchObject({ launchId, projectId, sessionId: id });
    }
    for (const call of [
      { url: "/api/rs/launch", body: { projectId: "unknown" } },
      { url: "/api/rs/session", body: { projectId: "unknown" } },
      { url: "/api/rs/import/unknown", body: file },
      { url: "/api/allurectl/upload?projectId=unknown", body: file }
    ]) {
      expect((await send(first.app, call, scoped("*", all))).statusCode).toBe(404);
      expect(snapshot(first.store)).toEqual(before);
    }
  });

  it("honours each project's live CI token grants across sessions and both batch clients", async () => {
    const { app, store, launch } = await uploadHarness(createAppStore());
    const { projectId } = launch;
    const project = store.projects.get(projectId)!;
    project.accessSettings = getProjectAccessSettings(project, project.createdAt);
    const secret = "local-ci-fixture";
    project.accessSettings.apiTokens.push({
      id: "client",
      name: "CI",
      prefix: "local",
      fingerprint: "test",
      secretHash: hashApiTokenSecret(secret),
      createdBy: "owner",
      ownerSubject: "ci",
      scopes: ["launches:write"],
      status: "active",
      createdAt: project.createdAt,
      updatedAt: project.createdAt
    });
    const token = project.accessSettings.apiTokens[0]!;
    const headers = { authorization: `Bearer ${secret}` };
    const request = (url: string, body?: object) =>
      send(app, body ? { url, body } : { url }, headers);
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    const created = await request("/api/rs/launch", { projectId });
    expect(created.statusCode).toBe(201);
    const { launchId } = created.json();
    expect((await request("/api/rs/session", { launchId })).statusCode).toBe(403);
    token.scopes = ["uploads:write"];
    const opened = await request("/api/rs/session", { launchId });
    expect(opened.statusCode).toBe(201);
    const session = "/api/rs/session/" + opened.json().id;
    expect((await request(session + "/file", file)).statusCode).toBe(200);
    token.lastUsedAt = token.updatedAt = project.createdAt;
    const before = snapshot(store);
    for (const [url, body] of [
      [session + "/close", {}],
      ["/api/rs/import/" + projectId, file],
      ["/api/allurectl/upload", { launchId, ...file, closeLaunch: true }],
      ["/api/rs/session", { projectId }]
    ] as const) {
      redacted(await request(url, body), url);
      expect(snapshot(store)).toEqual(before);
    }
    token.scopes = ["uploads:read"];
    const missingRead = snapshot(store);
    redacted(await request(session), session);
    expect(snapshot(store)).toEqual(missingRead);
    token.scopes.push("launches:read");
    expect((await request(session)).json().files).toMatchObject([{ path: file.path }]);
    token.status = "revoked";
    redacted(await request(session), session);
    token.status = "active";
    token.scopes = ["uploads:write", "launches:write"];
    expect((await request(session + "/close", {})).json().status).toBe("completed");
    expect(store.launches.get(launchId)?.status).toBe("closed");
    for (const url of [
      "/api/rs/import/" + projectId,
      "/api/allurectl/upload?projectId=" + projectId
    ]) {
      const result = await request(url, { files: [file], closeLaunch: true });
      expect(result.statusCode).toBe(200);
      expect(result.json().launch).toMatchObject({ projectId, status: "closed" });
      expect(result.body).not.toContain(secret);
    }
    token.scopes = ["uploads:write"];
    expect(
      (await request("/api/allurectl/upload", { launchId: launch.id, ...file })).statusCode
    ).toBe(200);
    token.scopes = ["launches:write"];
    expect((await request("/api/rs/launch/" + launch.id + "/close", {})).statusCode).toBe(200);
  });
});
