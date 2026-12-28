import { prepareArtifact } from "@testhistory/artifacts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { createApiApp } from "../app.js";
import { createFileArtifactObjectStore } from "../artifactObjectStore.js";
import { createLaunch } from "../appTestHelpers.js";
import { createAppStore } from "../store.js";
import { maxBrowserTextPreviewBytes } from "./uploadAttachmentPreviews.js";

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

describe("artifact content", () => {
  it("binds browser playback to the exact file and rechecks a live session on every byte range", async () => {
    const store = createAppStore();
    const api = (app = await createApiApp(store));
    const launch = await createLaunch(api);
    const bytes = Buffer.from("synthetic video bytes");
    const { payload, ...file } = prepareArtifact({
      launchId: launch.id,
      projectId: launch.projectId,
      path: "clip.mp4",
      content: bytes
    });
    store.artifacts.set(file.id, file);
    await store.artifactObjects.putObject({
      key: file.storageKey,
      body: payload,
      sha256: file.sha256,
      compression: file.compression,
      storedBytes: payload.length,
      originalBytes: bytes.length
    });
    const response = await api.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "admin", password: "admin" }
    });
    const token = response.json().session.token;
    const url = "/api/v1/artifacts/" + file.id + "/playback";
    const headers = { authorization: "Bearer " + token };
    expect((await api.inject({ method: "POST", url })).statusCode).toBe(403);
    const grant = await api.inject({ method: "POST", url, headers });
    expect(grant.statusCode).toBe(200);
    expect(grant.body).not.toContain(token);
    const value = String(grant.headers["set-cookie"]);
    expect(value).toContain("Path=" + url + ";");
    expect(value).toContain("HttpOnly; SameSite=Strict");
    expect(value).not.toContain(token);
    const cookie = value.split(";")[0]!;
    const get = async (target = url, credential = cookie, site = "same-origin") =>
      api.inject({
        url: target,
        headers: { cookie: credential, range: "bytes=2-8", "sec-fetch-site": site }
      });
    const part = await get();
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-type"]).toContain("video/mp4");
    expect(part.rawPayload.equals(bytes.subarray(2, 9))).toBe(true);
    expect((await get(url.replace(file.id, "b".repeat(64)))).statusCode).toBe(403);
    expect((await get(url, cookie, "cross-site")).statusCode).toBe(403);
    for (let i = 0; i < cookie.length; i += 3) {
      expect((await get(url, cookie.slice(0, i) + "!" + cookie.slice(i + 1))).statusCode).toBe(403);
    }
    const session = [...store.userSessions.values()][0]!;
    const user = store.users.get(session.userId)!;
    const project = store.projects.get(launch.projectId)!;
    store.projects.delete(project.id);
    expect((await get()).statusCode).toBe(403);
    store.projects.set(project.id, project);
    user.status = "disabled";
    expect((await get()).statusCode).toBe(403);
    user.status = "active";
    expect((await get()).statusCode).toBe(206);
    store.userSessions.delete(session.id);
    expect((await get()).statusCode).toBe(403);
  });

  it("streams large local files only after authorization and closes the stream on cancellation", async () => {
    const root = await mkdtemp(join(tmpdir(), "th-download-"));
    onTestFinished(() => rm(root, { force: true, recursive: true }));
    const store = createAppStore();
    const objects = createFileArtifactObjectStore(root);
    store.artifactObjects = objects;
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const bytes = Buffer.alloc(1024 * 1024 + 57, 19);
    const { payload, ...descriptor } = prepareArtifact({
      launchId: launch.id,
      projectId: launch.projectId,
      path: "capture.mp4",
      content: bytes
    });
    store.artifacts.set(descriptor.id, descriptor);
    await objects.putObject({
      key: descriptor.storageKey,
      body: payload,
      sha256: descriptor.sha256,
      compression: descriptor.compression,
      storedBytes: payload.length,
      originalBytes: bytes.length
    });
    const buffered = vi.spyOn(objects, "getObject");
    const open = objects.openObjectStream!;
    const streamed = vi.spyOn(objects, "openObjectStream");
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");
    const url = "/api/v1/artifacts/" + descriptor.id + "/content";
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(403);
    expect(streamed).not.toHaveBeenCalled();
    const headers = {
      "x-testhistory-actor-id": "project-owner",
      "x-testhistory-project-scope": launch.projectId,
      "x-testhistory-scopes": "artifacts:read"
    };
    const head = await app.inject({ method: "HEAD", url, headers });
    expect(head.statusCode).toBe(200);
    expect(head.body).toBe("");
    expect(head.headers["content-length"]).toBe(String(bytes.length));
    expect(streamed).not.toHaveBeenCalled();
    expect(buffered).not.toHaveBeenCalled();
    const response = await app.inject({ method: "GET", url, headers });
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload.equals(bytes)).toBe(true);
    expect(response.headers["content-length"]).toBe(String(bytes.length));
    expect(streamed).toHaveBeenCalledTimes(1);
    expect(buffered).not.toHaveBeenCalled();
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const controller = new AbortController();
    const server = app.server;
    const disconnected = new Promise<void>((resolve) => {
      server.once("request", (_request, response) => response.once("close", resolve));
    });
    let stream: Readable | undefined;
    streamed.mockImplementationOnce(async (key) => {
      controller.abort();
      await disconnected;
      const object = await open(key);
      stream = object?.body;
      return object;
    });
    await expect(
      fetch(address + url, {
        headers,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)])
      })
    ).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(stream?.closed).toBe(true), { timeout: 3000 });
    expect(stream?.readableDidRead).toBe(false);
    streamed.mockImplementationOnce(async (key) => {
      const object = await open(key);
      stream = object?.body;
      return object;
    });
    const partial = await fetch(address + url, { headers, signal: AbortSignal.timeout(3000) });
    const reader = partial.body!.getReader();
    const first = await reader.read();
    expect(first.value?.length).toBeLessThan(bytes.length);
    await reader.cancel();
    await vi.waitFor(() => expect(stream?.closed).toBe(true), { timeout: 3000 });
    expect(stream?.readableDidRead).toBe(true);
    await objects.deleteObjects([descriptor.storageKey]);
    expect((await app.inject({ method: "GET", url, headers })).statusCode).toBe(404);
  }, 15000);

  it("serves stored bytes only to an authorized project reader", async () => {
    const store = createAppStore();
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const prepared = prepareArtifact({
      content: "stored evidence",
      contentType: "text/plain",
      launchId: launch.id,
      path: "evidence.txt",
      projectId: launch.projectId
    });
    const { payload, ...descriptor } = prepared;
    store.artifacts.set(descriptor.id, descriptor);
    await store.artifactObjects.putObject({
      body: payload,
      compression: descriptor.compression,
      ...(descriptor.contentType !== undefined ? { contentType: descriptor.contentType } : {}),
      key: descriptor.storageKey,
      originalBytes: descriptor.originalBytes,
      sha256: descriptor.sha256,
      storedBytes: descriptor.storedBytes
    });
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");

    const denied = await app.inject({
      method: "GET",
      url: `/api/v1/artifacts/${descriptor.id}/content`
    });
    const allowed = await app.inject({
      method: "GET",
      url: `/api/v1/artifacts/${descriptor.id}/content`,
      headers: {
        "x-testhistory-actor-id": "project-owner",
        "x-testhistory-project-scope": launch.projectId,
        "x-testhistory-scopes": "artifacts:read"
      }
    });

    expect(denied.statusCode).toBe(403);
    expect(allowed.statusCode).toBe(200);
    expect(allowed.body).toBe("stored evidence");
    expect(allowed.headers["cache-control"]).toBe("private, no-store");
    expect(allowed.headers["content-type"]).toContain("text/plain");
    expect(allowed.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("keeps image bytes behind the same project authorization boundary", async () => {
    const store = createAppStore();
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const imageBytes = Buffer.from("89504e470d0a1a0a", "hex");
    const prepared = prepareArtifact({
      content: imageBytes,
      launchId: launch.id,
      path: "screens/evidence.png",
      projectId: launch.projectId
    });
    const { payload, ...descriptor } = prepared;
    store.artifacts.set(descriptor.id, descriptor);
    await store.artifactObjects.putObject({
      body: payload,
      compression: descriptor.compression,
      ...(descriptor.contentType !== undefined ? { contentType: descriptor.contentType } : {}),
      key: descriptor.storageKey,
      originalBytes: descriptor.originalBytes,
      sha256: descriptor.sha256,
      storedBytes: descriptor.storedBytes
    });
    vi.stubEnv("TESTHISTORY_REQUIRE_PROJECT_AUTH", "true");

    const url = `/api/v1/artifacts/${descriptor.id}/content`;
    const denied = await app.inject({ method: "GET", url });
    const allowed = await app.inject({
      method: "GET",
      url,
      headers: {
        "x-testhistory-actor-id": "project-owner",
        "x-testhistory-project-scope": launch.projectId,
        "x-testhistory-scopes": "artifacts:read"
      }
    });

    expect(denied.statusCode).toBe(403);
    expect(denied.body).not.toContain(descriptor.storageKey);
    expect(allowed.statusCode).toBe(200);
    expect(allowed.rawPayload).toEqual(imageBytes);
    expect(allowed.headers["content-type"]).toContain("image/png");
    expect(allowed.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("does not leak storage keys when physical content is missing", async () => {
    const store = createAppStore();
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const prepared = prepareArtifact({
      content: "missing evidence",
      launchId: launch.id,
      path: "missing.log",
      projectId: launch.projectId
    });
    const { payload: _payload, ...descriptor } = prepared;
    store.artifacts.set(descriptor.id, descriptor);

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/artifacts/${descriptor.id}/content`
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ message: "Artifact content not found", redacted: true });
    expect(response.body).not.toContain(descriptor.storageKey);
  });

  it("returns a complete redacted text preview within the browser limit", async () => {
    const store = createAppStore();
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const prepared = prepareArtifact({
      content: `token=do-not-expose\n${"x".repeat(32 * 1024)}`,
      contentType: "text/plain",
      launchId: launch.id,
      path: "large.log",
      projectId: launch.projectId
    });
    const { payload, ...descriptor } = prepared;
    store.artifacts.set(descriptor.id, descriptor);
    await store.artifactObjects.putObject({
      body: payload,
      compression: descriptor.compression,
      ...(descriptor.contentType !== undefined ? { contentType: descriptor.contentType } : {}),
      key: descriptor.storageKey,
      originalBytes: descriptor.originalBytes,
      sha256: descriptor.sha256,
      storedBytes: descriptor.storedBytes
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/artifacts/${descriptor.id}/preview`
    });
    const preview = response.json<{
      previewBytes: number;
      body: { type: string; value: string; redacted: boolean; truncated: boolean };
    }>();

    expect(response.statusCode).toBe(200);
    expect(preview.previewBytes).toBeLessThanOrEqual(maxBrowserTextPreviewBytes);
    expect(preview.body).toMatchObject({
      redacted: true,
      truncated: false,
      type: "redacted-text"
    });
    expect(preview.body.value).not.toContain("do-not-expose");
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
  });

  it("rejects oversized previews before reading artifact storage", async () => {
    const store = createAppStore();
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const prepared = prepareArtifact({
      content: Buffer.alloc(maxBrowserTextPreviewBytes + 1, "x"),
      contentType: "text/plain",
      launchId: launch.id,
      path: "oversized.log",
      projectId: launch.projectId
    });
    const { payload: _payload, ...descriptor } = prepared;
    store.artifacts.set(descriptor.id, descriptor);

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/artifacts/${descriptor.id}/preview`
    });

    expect(response.statusCode).toBe(413);
    expect(response.json()).toEqual({
      code: "ARTIFACT_PREVIEW_TOO_LARGE",
      maxPreviewBytes: maxBrowserTextPreviewBytes,
      message: "Artifact is too large for browser preview",
      redacted: true
    });
  });

  it("rejects executable text previews", async () => {
    const store = createAppStore();
    app = await createApiApp(store);
    const launch = await createLaunch(app);
    const prepared = prepareArtifact({
      content: "<script>alert(1)</script>",
      contentType: "text/html",
      launchId: launch.id,
      path: "report.html",
      projectId: launch.projectId
    });
    const { payload, ...descriptor } = prepared;
    store.artifacts.set(descriptor.id, descriptor);
    await store.artifactObjects.putObject({
      body: payload,
      compression: descriptor.compression,
      ...(descriptor.contentType !== undefined ? { contentType: descriptor.contentType } : {}),
      key: descriptor.storageKey,
      originalBytes: descriptor.originalBytes,
      sha256: descriptor.sha256,
      storedBytes: descriptor.storedBytes
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/artifacts/${descriptor.id}/preview`
    });

    expect(response.statusCode).toBe(415);
    expect(response.body).not.toContain("script");
  });
});
