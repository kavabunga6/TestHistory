import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromiumWithFallback } from "./playwright-browser.mjs";
import { startPreviewServer, stopPreviewServer } from "./preview-server.mjs";
import { storedScreenshotArtifactId, storedScreenshotImage } from "./ui-api-fixture-evidence.mjs";
import { createEmptyUiApiResponse, createUiFixtureSession } from "./ui-api-fixtures.mjs";

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const adminStorage = [
  { name: "testhistory.sessionToken", value: "ts_session_overflow_guard" },
  { name: "testhistory.actorId", value: "admin" },
  { name: "testhistory.userRole", value: "admin" }
];

// Each viewport gets its own storage and fixture session, sharing a single preview and browser.
export async function withUiGuardPage(
  port,
  callback,
  { viewports = [{ width: 1440, height: 1000 }], existingServerUrl, authenticated = true } = {}
) {
  const baseUrl = existingServerUrl ?? `http://127.0.0.1:${port}`;
  const server =
    existingServerUrl === undefined ? startPreviewServer({ port, workspace }) : undefined;
  let browser;
  try {
    await waitForEndpoint(baseUrl, server);
    browser = await launchChromiumWithFallback();
    for (const viewport of viewports) {
      const page = await browser.newPage({
        deviceScaleFactor: 1,
        viewport: { width: viewport.width, height: viewport.height },
        storageState: {
          cookies: [],
          origins: authenticated
            ? [{ origin: new URL(baseUrl).origin, localStorage: adminStorage }]
            : []
        }
      });
      page.setDefaultTimeout(5_000);
      page.setDefaultNavigationTimeout(15_000);
      await installApiMocks(page);
      await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await callback(page, baseUrl, viewport);
      await page.close();
    }
  } finally {
    await browser?.close().catch(() => undefined);
    if (server !== undefined) stopPreviewServer(server);
  }
}

// Set the next navigation's session without an init script that would overwrite later changes.
export async function resetUiGuardSession(page, authenticated = true) {
  await page.evaluate(
    (entries) => {
      localStorage.clear();
      for (const { name, value } of entries) localStorage.setItem(name, value);
    },
    authenticated ? adminStorage : []
  );
}

async function installApiMocks(page) {
  const createUiFixtureApiResponse = createUiFixtureSession();
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const pathname = url.pathname;
    const screenName =
      new URL(request.headers().referer ?? page.url()).searchParams.get("screen") ?? "";
    if (process.env.WEB_UI_GUARD_DEBUG === "1") {
      console.log(`[ui-guard] ${method} ${pathname}`);
    }

    if (
      screenName === "launch-result-attachment" &&
      pathname === `/api/v1/artifacts/${storedScreenshotArtifactId}/content`
    ) {
      return route.fulfill({ contentType: "image/png", body: storedScreenshotImage });
    }

    if (pathname === "/api/v1/auth/me") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          auth: { method: "session" },
          user: { email: "admin", id: "admin", name: "Admin", role: "admin", status: "active" }
        })
      });
    }

    if (pathname === "/api/v1/auth/tokens" && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ items: [] })
      });
    }

    if (pathname === "/api/v1/capabilities") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          apiVersion: "v1",
          ingestion: { modes: ["json-batch"], policy: { retentionDays: 14 } },
          modules: ["launches", "results", "test-cases", "artifacts", "defects"],
          openapiJson: "/docs/json",
          swagger: "/docs"
        })
      });
    }

    if (pathname === "/api/v1/projects" && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify([{ id: "project-1", key: "WS", name: "Web Sandbox" }])
      });
    }

    if (pathname.endsWith("/settings/access") && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(createAccessSettings())
      });
    }

    if (pathname.endsWith("/settings/artifacts") && method === "GET") {
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(createArtifactSettings())
      });
    }

    const fixtureResponse = createUiFixtureApiResponse(
      pathname,
      method,
      request.postData(),
      url.search,
      screenName
    );
    return route.fulfill({
      contentType: "application/json",
      status: fixtureResponse?.statusCode ?? 200,
      body: JSON.stringify(fixtureResponse ?? createEmptyUiApiResponse(pathname))
    });
  });
}

function createAccessSettings() {
  return {
    apiTokens: [],
    customFieldMappings: [],
    integrationProviders: [
      {
        baseUrl: "https://www.jira.ru/browse/",
        enabled: true,
        encodeSuffix: true,
        id: "provider-jira",
        name: "Jira",
        preset: "jira",
        source: { kind: "label", matchMode: "first", name: "JIRA_ISSUE" },
        suffixTemplate: "{value}"
      }
    ],
    kind: "project-access-settings",
    memberships: [
      {
        displayName: "Project owner",
        email: "admin",
        id: "member-owner",
        lastActiveAt: "сегодня, 12:10",
        role: "owner",
        source: "manual",
        status: "active",
        subject: "admin"
      }
    ],
    project: { id: "project-1", key: "WS", name: "Web Sandbox", visibility: "private" },
    visibilityPolicies: []
  };
}

function createArtifactSettings() {
  const retentionPolicies = [
    {
      artifact: "Скриншоты",
      failedDays: 90,
      id: "screenshots",
      maxSizeMb: 25,
      passedDays: 14,
      quarantinedDays: 120
    },
    {
      artifact: "Видео и trace",
      failedDays: 60,
      id: "video-trace",
      maxSizeMb: 250,
      passedDays: 7,
      quarantinedDays: 120
    },
    {
      artifact: "Логи и JSON",
      failedDays: 60,
      id: "logs-json",
      maxSizeMb: 50,
      passedDays: 30,
      quarantinedDays: 120
    }
  ];

  return {
    kind: "project-artifact-settings",
    projectId: "project-1",
    retention: {
      attachmentRetentionDays: 14,
      cleanupGraceDays: 7,
      compressRetainedTextArtifacts: true,
      deleteBinaryArtifactsAfterRetention: true,
      retentionPolicies,
      updatedAt: "2026-06-03T10:00:00.000Z"
    },
    retentionPolicies
  };
}

async function waitForEndpoint(url, server) {
  let serverOutput = "";
  const recordOutput = (chunk) => {
    serverOutput = (serverOutput + chunk.toString()).slice(-16_384);
  };
  server?.stdout.on("data", recordOutput);
  server?.stderr.on("data", recordOutput);
  const deadline = Date.now() + 30_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      await response.body?.cancel();
      if (response.ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${url}\n${serverOutput}\n${lastError?.message ?? ""}`);
}
