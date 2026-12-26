import type { ProjectSettings } from "../projectSettingsTypes.js";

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
    failedDays: 180,
    id: "logs-json",
    maxSizeMb: 100,
    passedDays: 30,
    quarantinedDays: 180
  }
];

export const demoProjectSettings: ProjectSettings = {
  project: {
    id: "project-1",
    key: "WS",
    name: "Web Sandbox",
    visibility: "private"
  },
  owners: ["Анна QA", "Platform Admin"],
  members: [
    {
      email: "anna.qa@example.test",
      id: "user-anna",
      lastActive: "сегодня, 12:10",
      name: "Анна QA",
      role: "owner",
      source: "manual",
      status: "active"
    },
    {
      email: "checkout-lead@example.test",
      id: "user-checkout",
      lastActive: "сегодня, 11:42",
      name: "Лид Checkout",
      role: "maintainer",
      source: "sso",
      status: "active"
    },
    {
      email: "ci-regression@example.test",
      id: "svc-ci",
      lastActive: "3 мин назад",
      name: "CI регрессия",
      role: "ci",
      source: "token",
      status: "active"
    },
    {
      email: "observer@example.test",
      id: "user-observer",
      lastActive: "вчера, 18:20",
      name: "Наблюдатель",
      role: "viewer",
      source: "scim",
      status: "active"
    }
  ],
  apiTokens: [
    {
      createdAt: "30 мая, 05:40",
      expiresAt: "30 августа, 05:40",
      id: "tok-live-regression",
      lastUsedAt: "3 мин назад",
      name: "Загрузка регрессии",
      owner: "CI регрессия",
      prefix: "th_live_83f4",
      scopes: ["launches:write", "results:write", "artifacts:read"],
      status: "active"
    },
    {
      createdAt: "28 мая, 15:22",
      expiresAt: "28 июня, 15:22",
      id: "tok-analytics-read",
      lastUsedAt: "сегодня, 10:14",
      name: "Экспорт аналитики",
      owner: "Лид Checkout",
      prefix: "th_live_71aa",
      scopes: ["launches:read", "results:read", "exports:read"],
      status: "active"
    }
  ],
  visibilityPolicies: [
    {
      description: "Скрывает параметры с паролями, токенами, storage refs и signed URL.",
      id: "redact-sensitive",
      label: "Редакция чувствительных данных",
      mode: "enabled",
      owner: "Security"
    },
    {
      description:
        "История сравнений доступна участникам проекта и сервисным токенам с project scope.",
      id: "history-compare",
      label: "История и сравнение результатов",
      mode: "limited",
      owner: "QA Platform"
    },
    {
      description: "Сырые payload, локальные пути и диагностические токены не отображаются в UI.",
      id: "raw-payloads",
      label: "Raw payload и системные ссылки",
      mode: "blocked",
      owner: "Platform"
    }
  ],
  integrationProviders: [
    {
      baseUrl: "https://jira.example.test/browse/",
      enabled: true,
      encodeSuffix: true,
      id: "jira-defects",
      name: "Дефекты Jira",
      preset: "jira",
      previewValue: "AUTH-912",
      source: { kind: "issue", matchMode: "all", name: "issue" },
      suffixTemplate: "{value}"
    },
    {
      baseUrl: "https://testrail.example.test/index.php?/cases/view/",
      enabled: true,
      encodeSuffix: true,
      id: "testrail-cases",
      name: "Кейсы TestRail",
      preset: "testrail",
      previewValue: "1042",
      source: { kind: "testKey", matchMode: "all", name: "tms" },
      suffixTemplate: "{value}"
    },
    {
      baseUrl: "https://docs.example.test/requirements/",
      enabled: false,
      encodeSuffix: true,
      id: "requirements-custom",
      name: "Требования",
      preset: "custom",
      previewValue: "REQ-84",
      source: { kind: "customField", matchMode: "regex", name: "Requirement", regex: "REQ-\\d+" },
      suffixTemplate: "{value}"
    }
  ],
  retentionPolicies,
  artifactRetention: {
    attachmentRetentionDays: 14,
    cleanupGraceDays: 3,
    compressRetainedTextArtifacts: true,
    deleteBinaryArtifactsAfterRetention: true,
    retentionPolicies
  },
  customFieldMappings: [
    {
      fallback: "unknown",
      field: "owner",
      id: "owner",
      required: true,
      source: "label:owner"
    },
    {
      fallback: "normal",
      field: "severity",
      id: "severity",
      required: true,
      source: "label:severity"
    },
    {
      fallback: "default",
      field: "team",
      id: "team",
      required: false,
      source: "custom_field:Team"
    }
  ]
};
