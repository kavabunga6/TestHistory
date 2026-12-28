import type {
  IssueTrackerProvider,
  NotificationProvider,
  OutboundIntegrationEvent
} from "@testhistory/contracts";
import { automationText } from "./automationText.js";

export const notificationProviderLabels: Record<NotificationProvider, string> = {
  generic: "Webhook",
  slack: "Slack",
  teams: "Teams",
  pachca: automationText.pachca
};

export const issueTrackerLabels: Record<IssueTrackerProvider, string> = {
  jira: "Jira",
  youtrack: "YouTrack",
  github: "GitHub",
  generic: "HTTP API"
};

export const integrationExamples = {
  signingSecret: "TESTHISTORY_WEBHOOK_SECRET",
  credential: "TESTHISTORY_JIRA_TOKEN"
} as const;

export const deliveryEventLabels: Record<string, string> = {
  "automation-job.succeeded": automationText.ciJobSucceeded,
  "automation-job.failed": automationText.ciJobFailed,
  "automation-job.canceled": automationText.ciJobCanceled,
  "issue.create": automationText.createIssueInTracker,
  "launch.closed": automationText.launchClosed,
  "launch.failed": automationText.launchFailed,
  "test-stability.regression": automationText.stabilityRegression,
  "quality-gate.failed": automationText.qualityGateFailed
} satisfies Record<OutboundIntegrationEvent | "issue.create", string>;
