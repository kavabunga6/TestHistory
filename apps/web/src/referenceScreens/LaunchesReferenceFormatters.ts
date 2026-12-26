import { launchText } from "../i18n/launchText.js";
import { locale } from "../i18n/language.js";
import type { TestResult } from "../m1Workspace.js";

export function formatOptionalCount(value: number | undefined): string {
  return value === undefined ? launchText.anUnknownTotal : value.toLocaleString(locale);
}

export function formatSeverity(severity: TestResult["severity"]): string {
  if (severity === "critical") {
    return launchText.critical;
  }
  if (severity === "minor") {
    return launchText.minor;
  }
  return launchText.normal;
}

export function formatLaunchId(id: string) {
  return id.replace(/^L-/, "");
}
