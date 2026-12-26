import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectSettingsApiToken,
  formatMemberActivity,
  getProjectSettingsAccess,
  loadProjectSettingsFromApi,
  revokeProjectSettingsApiToken,
  saveProjectAccessSettings,
  saveProjectArtifactSettings
} from "./projectSettings.js";
import { demoProjectSettings } from "./testSupport/projectSettingsDemo.js";

const project = { id: "project-1", key: "PRJ", name: "Project" };

it("formats API membership timestamps without changing human activity labels", () => {
  expect(formatMemberActivity("2026-06-03T09:41:00.000Z")).toMatch(/^\d{2}\.\d{2}\.2026,/);
  expect(formatMemberActivity("сегодня, 12:10")).toBe("сегодня, 12:10");
  expect(formatMemberActivity(undefined)).toBe("нет данных");
});
const artifactSettings = {
  kind: "project-artifact-settings",
  projectId: "project-1",
  retention: {
    attachmentRetentionDays: 14,
    cleanupGraceDays: 3,
    compressRetainedTextArtifacts: true,
    deleteBinaryArtifactsAfterRetention: true,
    retentionPolicies: [
      {
        artifact: "Скриншоты",
        failedDays: 90,
        id: "screenshots",
        maxSizeMb: 25,
        passedDays: 14,
        quarantinedDays: 120
      }
    ],
    updatedAt: "2026-06-03T00:00:00.000Z"
  }
};
const accessSettings = {
  apiTokens: [],
  customFieldMappings: [],
  integrationProviders: [],
  kind: "project-access-settings",
  memberships: [
    {
      createdAt: "2026-06-03T00:00:00.000Z",
      displayName: "Project Owner",
      id: "owner",
      role: "owner",
      source: "manual",
      status: "active",
      subject: "project-owner",
      updatedAt: "2026-06-03T00:00:00.000Z"
    },
    {
      createdAt: "2026-06-03T00:00:00.000Z",
      displayName: "Release Maintainer",
      id: "maintainer",
      role: "maintainer",
      source: "manual",
      status: "active",
      subject: "release-maintainer",
      updatedAt: "2026-06-03T00:00:00.000Z"
    },
    {
      createdAt: "2026-06-03T00:00:00.000Z",
      displayName: "Audit Viewer",
      id: "viewer",
      role: "viewer",
      source: "manual",
      status: "active",
      subject: "audit-viewer",
      updatedAt: "2026-06-03T00:00:00.000Z"
    }
  ],
  project: { ...project, visibility: "private" },
  schemaVersion: 1,
  updatedAt: "2026-06-03T00:00:00.000Z",
  visibilityPolicies: []
};

describe("project settings API helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("matches the principal by subject, never by display name or membership row id", () => {
    vi.stubGlobal("localStorage", fakeLocalStorage({ "testhistory.userRole": "admin" }));
    const user = {
      id: "USER-ID",
      email: "owner@example.test",
      name: "Person",
      role: "user" as const,
      status: "active" as const
    };
    for (const subject of [
      user.email,
      user.email.toUpperCase(),
      user.id,
      user.id.toLowerCase(),
      user.name,
      "someone-else",
      ""
    ]) {
      for (const status of ["active", "disabled", "invited"] as const) {
        const member = {
          ...demoProjectSettings.members[0]!,
          id: user.id,
          email: user.email,
          name: user.name,
          status,
          subject
        };
        const settings = { ...demoProjectSettings, members: [member] };
        const matches = subject === user.id || subject.toLowerCase() === user.email;
        const access = getProjectSettingsAccess(settings, user);
        expect(access.canWriteSettings).toBe(matches && status === "active");
        expect(access.canManageTokens).toBe(access.canWriteSettings);
        expect(
          getProjectSettingsAccess(settings, { ...user, role: "admin", status: "disabled" }).state
        ).toBe("denied");
      }
    }
  });

  it("keeps ISO expiration dates intact and sends exact day intervals from translated drafts", async () => {
    const start = Date.UTC(2028, 1, 29, 23, 59, 59);
    vi.spyOn(Date, "now").mockReturnValue(start);
    const post = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () =>
        jsonResponse({
          token: { ...demoProjectSettings.apiTokens[0], ownerSubject: "actor" },
          secret: "once"
        })
      );
    const send = async (expiresAt: string) => {
      await createProjectSettingsApiToken({
        expiresAt,
        name: "test",
        ownerSubject: "actor",
        projectId: "p",
        scopes: ["settings:read"]
      });
      return JSON.parse(String(post.mock.calls.at(-1)?.[1]?.body)).expiresAt;
    };
    for (const days of [30, 90, 180]) {
      for (const value of [String(days), "через " + days + " дней", "in " + days + " days"]) {
        expect(await send(value)).toBe(new Date(start + days * 86_400_000).toISOString());
      }
    }
    for (const date of ["2030-01-30T12:30:18Z", "2031-07-12T00:00:00.180Z"]) {
      expect(await send(date)).toBe(date);
    }
  });

  it("uses a project owner actor by default for membership-enforced settings reads", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input) === "/api/v1/projects") {
        return jsonResponse([project]);
      }
      if (String(input) === "/api/v1/projects/project-1/settings/artifacts") {
        expect(headerValue(init, "x-testhistory-actor-id")).toBe("project-owner");
        expect(headerValue(init, "x-testhistory-project-scope")).toBe("project-1");
        expect(headerValue(init, "x-testhistory-scopes")).toBe("settings:read");
        return jsonResponse(artifactSettings);
      }

      expect(String(input)).toBe("/api/v1/projects/project-1/settings/access");
      expect(headerValue(init, "x-testhistory-actor-id")).toBe("project-owner");
      expect(headerValue(init, "x-testhistory-project-scope")).toBe("project-1");
      expect(headerValue(init, "x-testhistory-scopes")).toBe("settings:read");
      return jsonResponse(accessSettings);
    });

    const settings = await loadProjectSettingsFromApi();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(settings.project.id).toBe("project-1");
    expect(settings.members[0]?.role).toBe("owner");
  });

  it("loads settings for the selected project without choosing the first project", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input) === "/api/v1/projects/project-2/settings/access") {
        return jsonResponse({
          ...accessSettings,
          project: { id: "project-2", key: "P2", name: "Second", visibility: "private" }
        });
      }
      if (String(input) === "/api/v1/projects/project-2/settings/artifacts") {
        return jsonResponse({ ...artifactSettings, projectId: "project-2" });
      }
      return jsonResponse({ message: "Unexpected project" }, 404);
    });

    const settings = await loadProjectSettingsFromApi("project-2");

    expect(settings.project.id).toBe("project-2");
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      "/api/v1/projects/project-2/settings/access",
      "/api/v1/projects/project-2/settings/artifacts"
    ]);
  });

  it("does not create a project as a side effect of an empty settings read", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse([]));

    await expect(loadProjectSettingsFromApi()).rejects.toThrow(
      "Нет доступных проектов. Сначала создайте проект."
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/projects", { signal: expect.any(AbortSignal) });
  });

  it("uses the configured actor id and does not fabricate tokens when the API denies writes", async () => {
    vi.stubGlobal(
      "localStorage",
      fakeLocalStorage({ "testhistory.actorId": "release-maintainer" })
    );
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      expect(String(input)).toBe("/api/v1/projects/project-1/settings/access/tokens");
      expect(headerValue(init, "x-testhistory-actor-id")).toBe("release-maintainer");
      expect(headerValue(init, "x-testhistory-scopes")).toBe("settings:write");
      return jsonResponse(
        {
          error: "PermissionDeniedError",
          message: "Actor role is not allowed to manage project settings",
          projectId: "project-1",
          redacted: true,
          requiredRoles: ["owner"],
          requiredScopes: ["settings:write"]
        },
        403
      );
    });

    await expect(
      createProjectSettingsApiToken({
        expiresAt: "через 90 дней",
        name: "Denied token",
        ownerSubject: "release-maintainer",
        projectId: "project-1",
        scopes: ["settings:read"]
      })
    ).rejects.toThrow("У вас нет прав для этого действия.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not hide revoke failures behind local token mutation", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ message: "denied", redacted: true }, 403));

    await expect(revokeProjectSettingsApiToken("project-1", "token-1")).rejects.toThrow(
      "У вас нет прав для этого действия."
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("saves editable artifact-type retention policies with artifact settings", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      expect(String(input)).toBe("/api/v1/projects/project-1/settings/artifacts");
      expect(init?.method).toBe("PATCH");
      expect(JSON.parse(String(init?.body))).toEqual(
        expect.objectContaining({
          retentionPolicies: [
            expect.objectContaining({
              artifact: "Скриншоты",
              failedDays: 91,
              id: "screenshots",
              maxSizeMb: 30,
              passedDays: 15,
              quarantinedDays: 121
            })
          ]
        })
      );
      return jsonResponse({
        ...artifactSettings,
        retention: JSON.parse(String(init?.body))
      });
    });

    const saved = await saveProjectArtifactSettings("project-1", {
      attachmentRetentionDays: 14,
      cleanupGraceDays: 3,
      compressRetainedTextArtifacts: true,
      deleteBinaryArtifactsAfterRetention: true,
      retentionPolicies: [
        {
          artifact: "Скриншоты",
          failedDays: 91,
          id: "screenshots",
          maxSizeMb: 30,
          passedDays: 15,
          quarantinedDays: 121
        }
      ]
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(saved.retentionPolicies[0]).toEqual(
      expect.objectContaining({ failedDays: 91, maxSizeMb: 30 })
    );
  });

  it("derives role-aware settings access from active memberships", () => {
    const settings = {
      ...accessSettings,
      apiTokens: [],
      artifactRetention: artifactSettings.retention,
      members: [
        {
          email: "project-owner",
          id: "owner",
          lastActive: "now",
          name: "Project Owner",
          role: "owner" as const,
          source: "manual" as const,
          status: "active" as const
        },
        {
          email: "release-maintainer",
          id: "maintainer",
          lastActive: "now",
          name: "Release Maintainer",
          role: "maintainer" as const,
          source: "manual" as const,
          status: "active" as const
        },
        {
          email: "audit-viewer",
          id: "viewer",
          lastActive: "now",
          name: "Audit Viewer",
          role: "viewer" as const,
          source: "manual" as const,
          status: "active" as const
        }
      ],
      owners: ["Project Owner"],
      project: { ...project, visibility: "private" as const },
      retentionPolicies: []
    };

    expect(getProjectSettingsAccess(settings, "project-owner")).toEqual(
      expect.objectContaining({
        canManageTokens: true,
        canReadSettings: true,
        canWriteSettings: true,
        role: "owner",
        state: "write"
      })
    );
    expect(getProjectSettingsAccess(settings, "release-maintainer")).toEqual(
      expect.objectContaining({
        canManageTokens: false,
        canReadSettings: true,
        canWriteSettings: false,
        role: "maintainer",
        state: "read-only"
      })
    );
    expect(getProjectSettingsAccess(settings, "audit-viewer")).toEqual(
      expect.objectContaining({
        canManageTokens: false,
        canReadSettings: false,
        canWriteSettings: false,
        role: "viewer",
        state: "denied"
      })
    );
  });

  it("does not substitute demo rows for an explicit empty retention list", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(accessSettings))
      .mockResolvedValueOnce(jsonResponse({ ...artifactSettings, retentionPolicies: [] }));
    const settings = await loadProjectSettingsFromApi(project.id);
    expect(settings.retentionPolicies).toEqual([]);
    expect(settings.artifactRetention.retentionPolicies).toEqual([]);
  });

  it("sends only the target section and its version for empty and populated drafts", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => jsonResponse(accessSettings));
    const settings = {
      ...demoProjectSettings,
      sectionVersions: {
        memberships: 3,
        visibility: 9,
        integrationProviders: 0,
        customFieldMappings: 28
      }
    };
    for (const empty of [true, false]) {
      const members = empty ? [] : settings.members;
      const integrationProviders = empty ? [] : settings.integrationProviders;
      const customFieldMappings = empty ? [] : settings.customFieldMappings;
      const visibilityPolicies = empty ? [] : settings.visibilityPolicies;
      await saveProjectAccessSettings(settings, { section: "memberships", members });
      await saveProjectAccessSettings(settings, {
        section: "visibility",
        visibility: "internal",
        visibilityPolicies
      });
      await saveProjectAccessSettings(settings, {
        section: "integrationProviders",
        integrationProviders
      });
      await saveProjectAccessSettings(settings, {
        section: "customFieldMappings",
        customFieldMappings
      });
      expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
        {
          expectedVersion: 3,
          memberships: members.map((member) => ({
            id: member.id,
            displayName: member.name,
            role: member.role,
            source: member.source,
            email: member.email,
            status: member.status,
            subject: member.subject ?? member.email
          }))
        },
        { expectedVersion: 9, visibility: "internal", visibilityPolicies },
        {
          expectedVersion: 0,
          integrationProviders: integrationProviders.map(
            ({ previewValue: _previewValue, ...provider }) => provider
          )
        },
        { expectedVersion: 28, customFieldMappings }
      ]);
      fetch.mockClear();
    }
  });

  it("keeps a legacy API compatible and never resends a failed write", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(accessSettings))
      .mockResolvedValueOnce(jsonResponse({ error: "ProjectSettingsConflict" }, 409));
    const change = { section: "integrationProviders", integrationProviders: [] } as const;
    await saveProjectAccessSettings(demoProjectSettings, { ...change, integrationProviders: [] });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      integrationProviders: []
    });
    await expect(
      saveProjectAccessSettings(demoProjectSettings, { ...change, integrationProviders: [] })
    ).rejects.toMatchObject({ status: 409 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not serialize retention metadata as a settings change", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(artifactSettings));
    const retention = { ...artifactSettings.retention, retentionPolicies: [], version: 0 };
    await saveProjectArtifactSettings(project.id, retention);
    const { updatedAt: _updatedAt, version: expectedVersion, ...draft } = retention;
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({
      ...draft,
      expectedVersion
    });
  });

  it("rejects a response with artifact settings belonging to another project", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(accessSettings))
      .mockResolvedValueOnce(jsonResponse({ ...artifactSettings, projectId: "other" }));
    await expect(loadProjectSettingsFromApi(project.id)).rejects.toMatchObject({
      kind: "invalid-response"
    });
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status
  });
}

function headerValue(init: RequestInit | undefined, name: string): string | null {
  return new Headers(init?.headers).get(name);
}

function fakeLocalStorage(initial: Record<string, string>): Storage {
  const store = new Map(Object.entries(initial));

  return {
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    }
  };
}
