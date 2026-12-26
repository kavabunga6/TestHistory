import { readUiSource } from "../../../../scripts/read-ui-source.mjs";

const source = readUiSource(new URL("../../../../docs/ui-smoke-checks.md", import.meta.url));
function items(heading: string) {
  const section = source.split("## " + heading + "\n")[1]?.split("\n## ")[0];
  if (!section) throw new Error("Missing browser checklist " + heading);
  return section
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2));
}

export const historyComparePermissionAuditBrowserSmokeGuidance = items("Сравнение истории кейса");
export const attachmentRetentionScheduleBrowserSmokeGuidance = items("Хранение превью вложений");
export const archiveDiagnosticReplayFixtureBrowserSmokeGuidance = items("Диагностика архивов");
export const defectMuteReplayInvariantBrowserSmokeGuidance = items("Карантин дефектов");
