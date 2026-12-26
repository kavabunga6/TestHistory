import { commonText } from "./i18n/commonText.js";
import type { ApiResultQuarantineReadModel } from "./m1WorkspaceApiTypes.js";
import type { TestResult } from "./m1WorkspaceTypes.js";
import type { ResultQuarantineReceipt } from "./workspaceMutations.js";

export function isResultQuarantined(
  result: Pick<TestResult, "muted" | "defectMute" | "status">
): boolean {
  return result.muted || result.defectMute !== undefined || result.status === "muted";
}

export function projectQuarantine(
  resultId: string,
  quarantine?: ApiResultQuarantineReadModel
): Pick<TestResult, "muted" | "defectMute"> {
  if (quarantine?.status !== "active") return { muted: false };
  const { origin } = quarantine;
  return {
    muted: true,
    defectMute: {
      id: quarantine.id,
      scope: "defect",
      reason: quarantine.reason ?? commonText.resultQuarantine,
      actor: origin.type === "actor" ? origin.actorId : origin.systemId,
      mutedAt: quarantine.mutedAt,
      affectedTestCaseIds: quarantine.affectedTestIds ?? [resultId]
    }
  };
}

export function withResultQuarantine(
  result: TestResult,
  receipt?: ResultQuarantineReceipt
): TestResult {
  const projection = projectQuarantine(result.id, receipt?.mute);
  if (!projection.defectMute) {
    const updated = { ...result, muted: false };
    delete updated.defectMute;
    delete updated.previousStatus;
    if (result.status === "muted") updated.status = result.previousStatus ?? "skipped";
    return updated;
  }
  return {
    ...result,
    muted: true,
    defectMute: {
      ...projection.defectMute,
      ...(receipt?.defectId !== undefined ? { defectId: receipt.defectId } : {}),
      ...(receipt?.taskId !== undefined ? { taskId: receipt.taskId } : {})
    }
  };
}
