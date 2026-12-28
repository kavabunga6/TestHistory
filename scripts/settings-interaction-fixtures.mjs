export function createAccessSettings() {
  return {
    apiTokens: [],
    customFieldMappings: [
      {
        displayName: "Компонент",
        enabled: true,
        id: "field-component",
        labelName: "component",
        required: false,
        targetField: "component"
      }
    ],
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
    sectionVersions: {
      integrationProviders: 7,
      visibility: 9,
      memberships: 3,
      customFieldMappings: 5
    },
    memberships: [
      {
        createdAt: "2026-06-03T00:00:00.000Z",
        displayName: "Project owner",
        id: "member-owner",
        role: "owner",
        source: "manual",
        status: "active",
        subject: "admin",
        updatedAt: "2026-06-03T00:00:00.000Z"
      },
      {
        createdAt: "2026-06-03T00:00:00.000Z",
        displayName: "QA",
        id: "member-qa",
        role: "editor",
        source: "manual",
        status: "active",
        subject: "user",
        updatedAt: "2026-06-03T00:00:00.000Z"
      }
    ],
    project: { id: "project-1", key: "WS", name: "Web Sandbox", visibility: "private" },
    schemaVersion: 1,
    updatedAt: "2026-06-03T00:00:00.000Z",
    visibilityPolicies: [
      {
        description: "Сырые вложения доступны участникам проекта.",
        id: "policy-artifacts",
        mode: "limited",
        name: "Вложения",
        scope: "artifacts"
      }
    ]
  };
}

export function createArtifactSettings() {
  return {
    kind: "project-artifact-settings",
    projectId: "project-1",
    retention: {
      version: 4,
      attachmentRetentionDays: 14,
      cleanupGraceDays: 3,
      compressRetainedTextArtifacts: true,
      deleteBinaryArtifactsAfterRetention: true,
      retentionPolicies: [
        {
          id: "screenshots",
          artifact: "Скриншоты",
          passedDays: 14,
          failedDays: 90,
          quarantinedDays: 120,
          maxSizeMb: 25
        },
        {
          id: "custom",
          artifact: "Trace",
          passedDays: 180,
          failedDays: 365,
          quarantinedDays: 365,
          maxSizeMb: 100
        }
      ],
      updatedAt: "2026-06-03T00:00:00.000Z"
    }
  };
}
