import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppStore } from "../store.js";
import { readCaseFile } from "../testManagement/casePersistence.js";
import { caseFileId, maxFiles } from "../testManagement/limits.js";
import { authorizeTestCaseReadQuery } from "./testCaseRouteSupport.js";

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
            fileId: { type: "string", pattern: caseFileId.source }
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
      let download;
      try {
        download = await readCaseFile(store, projectId, testCaseId, fileId);
      } catch {
        return reply.code(503).send({ message: "Cannot read test case file" });
      }
      if (!download) return reply.code(404).send({ message: "Test case file not found" });
      const { file, data } = download;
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
