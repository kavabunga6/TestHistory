import { randomUUID } from "node:crypto";
import type { TestCaseAuthoring, TestCaseFile } from "@testhistory/domain";
import { caseFileId, invalidFileName, maxFileBytes, maxTotalBytes, mime } from "./limits.js";

export type CaseFileInput = (
  { id: string } | { name: string; mediaType: string; base64: string }
) & {
  stepIndex?: number;
};

export function prepareFiles(
  input: CaseFileInput[],
  steps: TestCaseAuthoring["manualSteps"],
  currentFiles: readonly TestCaseFile[]
) {
  const files: TestCaseFile[] = [];
  const bodies = new Map<string, Buffer>();
  const existing = new Map(currentFiles.map((file) => [file.id, file]));
  let total = 0;
  for (const { stepIndex, ...item } of input) {
    if (
      stepIndex !== undefined &&
      (!Number.isInteger(stepIndex) || stepIndex < 0 || !steps?.[stepIndex])
    ) {
      return "File stepIndex must refer to a manual step in this test case";
    }
    const target = stepIndex === undefined ? {} : { stepIndex };
    if ("id" in item) {
      const current = existing.get(item.id);
      if (!current || Object.keys(item).length !== 1 || !caseFileId.test(item.id)) {
        return "Invalid or repeated test case file ID";
      }
      existing.delete(item.id);
      const { id, name, size, mediaType } = current;
      files.push({ id, name, size, mediaType, ...target });
      total += current.size;
    } else {
      if (
        Object.keys(item).length !== 3 ||
        typeof item.name !== "string" ||
        typeof item.mediaType !== "string" ||
        typeof item.base64 !== "string"
      ) {
        return "A new file requires name, mediaType and base64";
      }
      const name = item.name.trim();
      const mediaType = item.mediaType || "application/octet-stream";
      if (
        !name ||
        name === "." ||
        name === ".." ||
        name.length > 255 ||
        invalidFileName.test(item.name)
      ) {
        return "Invalid file name";
      }
      if (mediaType.length > 127 || !mime.test(mediaType)) return "Invalid file media type";
      if (!item.base64.length || item.base64.length > 4 * Math.ceil(maxFileBytes / 3)) {
        return "Files must be between 1 byte and 5 MiB";
      }
      const bytes = Buffer.from(item.base64, "base64");
      if (
        !bytes.length ||
        bytes.length > maxFileBytes ||
        bytes.toString("base64") !== item.base64
      ) {
        return "Invalid file content";
      }
      const id = randomUUID();
      files.push({ id, name, mediaType, size: bytes.length, ...target });
      bodies.set(id, bytes);
      total += bytes.length;
    }
    if (total > maxTotalBytes) return "Test case files cannot exceed 10 MiB in total";
  }
  return { files, bodies, removed: Array.from(existing.keys()) };
}
