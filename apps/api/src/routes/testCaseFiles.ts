import { createHash, randomUUID } from "node:crypto";
import type { ArtifactStorageKey } from "@testhistory/artifacts";
import type { TestCaseFile } from "@testhistory/domain";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppStore, TestCaseRecord } from "../store.js";
import { toPersistentTestCase } from "../storeMappers.js";
import { collectCaseRevisions } from "./caseWorkspace.js";
import { authorizeTestCaseReadQuery } from "./testCaseRouteSupport.js";

export type CaseFileInput = (
  { id: string } | { name: string; mediaType: string; base64: string }
) & {
  stepIndex?: number;
};
export const maxFileBytes = 5 * 1024 * 1024;
export const maxTotalBytes = 10 * 1024 * 1024;
export const maxFiles = 10;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const invalidFileName = /[\\/:|\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u;
export const mime = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;

export const caseFileFields = {
  caseFiles: {
    type: "array",
    maxItems: maxFiles,
    items: { type: "object", additionalProperties: true }
  },
  customFields: { type: "object", additionalProperties: { type: "string" }, maxProperties: 100 }
};

// Fastify normally coerces scalar values to arrays and strings. Only accept
// the original JSON types for file content.
export async function validateCaseFiles(request: FastifyRequest, reply: FastifyReply) {
  const body = request.body as { caseFiles?: unknown } | undefined;
  if (
    body?.caseFiles !== undefined &&
    (!Array.isArray(body.caseFiles) ||
      body.caseFiles.some((file) => !file || typeof file !== "object" || Array.isArray(file)))
  ) {
    return reply.code(400).send({ message: "caseFiles must be an array" });
  }
}

function prepareFiles(input: CaseFileInput[], record: TestCaseRecord) {
  const files: TestCaseFile[] = [];
  const bodies = new Map<string, Buffer>();
  const existing = new Map(record.caseFiles?.map((file) => [file.id, file]));
  let total = 0;
  for (const { stepIndex, ...item } of input) {
    if (
      stepIndex !== undefined &&
      (!Number.isInteger(stepIndex) || stepIndex < 0 || !record.manualSteps?.[stepIndex])
    ) {
      return "File stepIndex must refer to a manual step in this test case";
    }
    const target = stepIndex === undefined ? {} : { stepIndex };
    if ("id" in item) {
      const current = existing.get(item.id);
      if (!current || Object.keys(item).length !== 1 || !uuid.test(item.id)) {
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

function objectKey(id: string) {
  return ("case-files/" + id) as ArtifactStorageKey;
}

async function removeObjects(store: AppStore, ids: string[], log: FastifyBaseLogger) {
  if (!ids.length) return;
  try {
    await store.artifactObjects.deleteObjects(ids.map(objectKey));
  } catch {
    log.warn("Failed to remove detached test case files");
  }
}

export async function saveTestCase(
  store: AppStore,
  record: TestCaseRecord,
  input: CaseFileInput[] | undefined,
  log: FastifyBaseLogger,
  actorId: string,
  previousCase?: TestCaseRecord
) {
  if (input === undefined && record.caseFiles?.length) {
    const previous = store.testCases.get(record.id)?.manualSteps;
    for (const { stepIndex } of record.caseFiles) {
      if (stepIndex === undefined) continue;
      const before = previous?.[stepIndex];
      const after = record.manualSteps?.[stepIndex];
      if (!after || before?.action !== after.action || before.expected !== after.expected) {
        return "Include caseFiles with updated stepIndex values when changing steps with files";
      }
    }
  }
  const plan = input === undefined ? undefined : prepareFiles(input, record);
  if (typeof plan === "string") return plan;
  if (plan) record.caseFiles = plan.files;
  const revisions = await collectCaseRevisions(store, record, actorId, previousCase);

  if (store.driver === "postgres") {
    const persistent = toPersistentTestCase(record);
    try {
      await store.transaction(async ({ testCases, caseAuthoring }) => {
        // A null expectation is insert-only. A stale importer cannot replace a
        // case edited on another API instance, even with the same external ID.
        if (record.testRailImport)
          await testCases.save(persistent, previousCase?.updatedAt ?? null);
        else await testCases.save(persistent);
        if (plan) {
          if (!testCases.files) throw new Error("Missing test case file repository");
          await testCases.files.replace(record.projectId, record.id, plan.files, plan.bodies);
        }
        await caseAuthoring.appendRevisions(revisions);
      });
    } catch {
      throw new Error("Cannot save test case and revision");
    }
    store.testCases.set(record.id, record);
  } else {
    const previous = store.testCases.get(record.id);
    try {
      for (const [id, body] of plan?.bodies ?? []) {
        await store.artifactObjects.putObject({
          key: objectKey(id),
          body,
          compression: "none",
          originalBytes: body.length,
          storedBytes: body.length,
          sha256: createHash("sha256").update(body).digest("hex")
        });
      }
      store.testCases.set(record.id, record);
      for (const item of revisions) store.caseRevisions.set(item.id, item);
      store.flushPersistence?.();
    } catch {
      for (const item of revisions) store.caseRevisions.delete(item.id);
      if (previous) store.testCases.set(record.id, previous);
      else store.testCases.delete(record.id);
      if (plan) await removeObjects(store, [...plan.bodies.keys()], log);
      throw new Error("Cannot save test case files");
    }
    // Drop old bytes only after the new metadata is durable.
    if (plan) await removeObjects(store, plan.removed, log);
  }
  return undefined;
}

export function registerTestCaseFileRoutes(app: FastifyInstance, store: AppStore) {
  app.get<{ Params: { testCaseId: string; fileId: string }; Querystring: { projectId: string } }>(
    "/api/v1/test-cases/:testCaseId/files/:fileId",
    {
      schema: {
        tags: ["test-cases"],
        params: {
          type: "object",
          required: ["testCaseId", "fileId"],
          properties: {
            testCaseId: { type: "string" },
            fileId: { type: "string", pattern: uuid.source }
          }
        },
        querystring: {
          type: "object",
          required: ["projectId"],
          properties: { projectId: { type: "string" } }
        }
      }
    },
    async (request, reply) => {
      const { projectId } = request.query;
      const { testCaseId, fileId } = request.params;
      const denial = authorizeTestCaseReadQuery(store, request, projectId);
      if (denial) return reply.code(denial.statusCode).send(denial.body);
      const record = store.testCases.get(testCaseId);
      const file =
        record?.projectId === projectId
          ? record.caseFiles?.find((item) => item.id === fileId)
          : undefined;
      if (!file) return reply.code(404).send({ message: "Test case file not found" });
      let data: Uint8Array | undefined;
      try {
        if (store.driver === "postgres") {
          data = await store.repositories.testCases.files?.read(projectId, testCaseId, fileId);
        } else {
          const object = await store.artifactObjects.getObject(objectKey(fileId));
          if (object && createHash("sha256").update(object.body).digest("hex") === object.sha256) {
            data = object.body;
          }
        }
      } catch {
        return reply.code(503).send({ message: "Cannot read test case file" });
      }
      if (!data || data.byteLength !== file.size) {
        return reply.code(404).send({ message: "Test case file unavailable" });
      }
      const name = encodeURIComponent(file.name).replace(
        /['()*]/g,
        (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase()
      );
      return reply
        .header("Content-Disposition", "attachment; filename*=UTF-8''" + name)
        .header("Cache-Control", "private, no-store")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .header("X-Content-Type-Options", "nosniff")
        .type(file.mediaType)
        .send(Buffer.from(data));
    }
  );
}
