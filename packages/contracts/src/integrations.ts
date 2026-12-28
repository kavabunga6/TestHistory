export const notificationEvents = [
  "automation-job.failed",
  "automation-job.succeeded",
  "automation-job.canceled",
  "launch.closed",
  "launch.failed",
  "quality-gate.failed",
  "test-stability.regression"
] as const;
export type OutboundIntegrationEvent = (typeof notificationEvents)[number];

export const notificationProviders = ["generic", "slack", "teams", "pachca"] as const;
export type NotificationProvider = (typeof notificationProviders)[number];

export const issueTrackerProviders = ["jira", "youtrack", "github", "generic"] as const;
export type IssueTrackerProvider = (typeof issueTrackerProviders)[number];

export const integrationEnvNamePattern = "[A-Z][A-Z0-9_]{2,127}";
export const stabilityOwnerMaxLength = 200;
