import { createHash } from "node:crypto";
import type { TestRailField } from "@testhistory/contracts";
import type { CaseAuthoringRepository, RailFile, RailUser } from "@testhistory/domain";

// Each field ID is local to one installation, source project and destination.
// Validate the full set before changing the first definition in either driver.
export function validateRailFields(items: TestRailField[]) {
  const first = items[0];
  if (!first) return;
  const prefix = first.id.slice(0, first.id.lastIndexOf("-F"));
  const seen = new Set<number>();
  for (const field of items) {
    if (
      !/^tr-[0-9a-f]{32}$/.test(prefix) ||
      !Number.isSafeInteger(field.fieldId) ||
      field.fieldId < 1 ||
      !Number.isSafeInteger(field.sourceProjectId) ||
      field.sourceProjectId < 1 ||
      !field.projectId ||
      field.projectId !== first.projectId ||
      field.sourceProjectId !== first.sourceProjectId ||
      field.id !== prefix + "-F" + field.fieldId ||
      seen.has(field.fieldId)
    )
      throw new Error("Invalid TestRail field batch");
    seen.add(field.fieldId);
  }
}

export function memoryRailFields(
  fields: Map<string, TestRailField>
): Pick<CaseAuthoringRepository, "listRailFields" | "saveRailFields"> {
  return {
    async listRailFields(projectId) {
      return structuredClone(
        [...fields.values()]
          .filter((item) => item.projectId === projectId)
          .sort((a, b) => a.id.localeCompare(b.id))
      );
    },
    async saveRailFields(items) {
      validateRailFields(items);
      for (const item of items) {
        const existing = fields.get(item.id);
        if (
          existing &&
          (existing.projectId !== item.projectId ||
            existing.sourceProjectId !== item.sourceProjectId ||
            existing.fieldId !== item.fieldId)
        )
          throw new Error("TestRail field identity conflict");
      }
      for (const item of structuredClone(items)) fields.set(item.id, item);
    }
  };
}

export function railFileId(runId: string, attachmentId: string) {
  const identity = JSON.stringify([runId, attachmentId]);
  return "trf-" + createHash("sha256").update(identity).digest("hex");
}

export function matchesRailFile(file: RailFile, body: Uint8Array) {
  return (
    file.id === railFileId(file.runId, file.attachmentId) &&
    file.size === body.byteLength &&
    file.size > 0 &&
    createHash("sha256").update(body).digest("hex") === file.sha256
  );
}

export function validateRailUsers(items: RailUser[]) {
  const ids = new Set<string>();
  for (const user of items) {
    if (ids.has(user.id) || user.projectId !== items[0]!.projectId)
      throw new Error("Invalid TestRail user batch");
    ids.add(user.id);
  }
}
