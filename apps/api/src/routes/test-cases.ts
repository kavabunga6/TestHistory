import { randomUUID } from "node:crypto";
import { retainAuthoring } from "../testrail/authoringSteps.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Project } from "@testhistory/domain";
import type { AppStore, TestCaseRecord } from "../store.js";
import { serializeWrites } from "../serializeWrites.js";
import { newTestCaseRecord } from "../storeTestCaseSync.js";
import { casePropertiesSchema } from "../testManagement/caseContent.js";
import { saveTestCase } from "../testManagement/casePersistence.js";
import { currentCaseForWrite, recoverCaseReads } from "../testManagement/caseRecovery.js";
import { actorIdHeader, authorizeProjectMutation } from "./project-auth.js";
import { registerAutomationCoverage } from "./automationCoverage.js";
import { registerCaseWorkspace } from "./caseWorkspace.js";
import { compileCaseThql, filterCaseThql, maxCaseThqlLength } from "./caseSelector.js";
import { filterByFolder, folderFacets } from "./testCaseFolders.js";
import {
  compactTestCaseItem,
  findAutomationTarget,
  linkedManualCases,
  readTestCase,
  readTestCaseList
} from "./testCaseCatalog.js";
import { registerTestCaseHistoryRoutes } from "./testCaseHistoryRoutes.js";
import { validAutomationTargets, validateAutomationInputs } from "./testCaseAutomations.js";
import { caseFileFields, registerTestCaseFileRoutes, validateCaseFiles } from "./testCaseFiles.js";
import { registerTestCasePermissionAuditRoutes } from "./testCasePermissionAuditRoutes.js";
import { validateCaseProperties } from "./testCaseProperties.js";
import {
  applyTestCasePatch,
  authorizeTestCaseReadQuery,
  compareTestCases,
  matchesTestCaseFilters,
  maxListLimit,
  paginate,
  parseListPagination,
  testCaseWriteRoles,
  testCaseWriteScope,
  type TestCaseListQuery,
  type TestCasePatch
} from "./testCaseRouteSupport.js";

const authoringFields = {
  ...caseFileFields,
  caseProperties: casePropertiesSchema,
  name: { type: "string", pattern: "\\S", maxLength: 500 },
  workflowStatus: { type: "string", enum: ["draft", "active", "deprecated", "archived"] },
  tags: { type: "array", items: { type: "string" } },
  members: { type: "array", items: { type: "string" } },
  description: { type: "string", maxLength: 50000 },
  precondition: { type: "string", maxLength: 50000 },
  manualSteps: {
    type: "array",
    maxItems: 500,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["action", "expected"],
      properties: {
        action: { type: "string", pattern: "\\S", maxLength: 50000 },
        expected: { type: "string", maxLength: 50000 }
      }
    }
  },
  scenario: { type: "string", maxLength: 50000 },
  expectedResult: { type: "string", maxLength: 50000 },
  automationId: { type: "string" },
  automationIds: {
    type: "array",
    maxItems: 50,
    uniqueItems: true,
    items: { type: "string", minLength: 1, maxLength: 2048 }
  }
};

function authorizeTestCaseWrite(request: FastifyRequest, project: Project) {
  return authorizeProjectMutation(
    request,
    project,
    testCaseWriteScope,
    testCaseWriteRoles,
    "Actor role is not allowed to mutate test cases"
  );
}

function validateCaseFields(
  store: AppStore,
  projectId: string,
  patch: TestCasePatch,
  manual: boolean,
  previous?: TestCaseRecord
) {
  if (patch.automationId !== undefined || patch.automationIds !== undefined) {
    if (!manual || !validAutomationTargets(store, projectId, patch, previous)) {
      return { message: "Select an automated case from this project" };
    }
  }
  if (patch.manualSteps && patch.manualSteps.map((step) => step.action).join("\n").length > 50000) {
    return { message: "Combined scenario must not exceed 50000 characters" };
  }
  return undefined;
}

export async function registerTestCaseRoutes(app: FastifyInstance, store: AppStore) {
  registerAutomationCoverage(app, store);
  registerCaseWorkspace(app, store);

  app.post<{ Body: TestCasePatch & { projectId: string; name: string } }>(
    "/api/v1/test-cases",
    {
      preValidation: [validateCaseFiles, validateCaseProperties, validateAutomationInputs],
      bodyLimit: 16 * 1024 * 1024,
      schema: {
        tags: ["test-cases"],
        body: {
          type: "object",
          required: ["projectId", "name"],
          additionalProperties: false,
          properties: {
            projectId: { type: "string", minLength: 1 },
            ...authoringFields
          }
        }
      }
    },
    async (request, reply) => {
      const { projectId, name } = request.body;
      const project = store.projects.get(projectId);
      if (!project) return reply.code(404).send({ message: "Project not found" });
      const denial = authorizeTestCaseWrite(request, project);
      if (denial) return reply.code(403).send(denial);
      const invalid = validateCaseFields(store, projectId, request.body, true);
      if (invalid) return reply.code(400).send(invalid);
      const record: TestCaseRecord = {
        ...newTestCaseRecord(projectId, `case-${randomUUID()}`, { name }),
        manual: true,
        workflowStatus: "draft"
      };
      applyTestCasePatch(record, request.body);
      const fileError = await saveTestCase(
        store,
        record,
        request.body.caseFiles,
        request.log,
        actorIdHeader(request) ?? "system"
      );
      if (fileError) return reply.code(400).send({ message: fileError });
      return reply.code(201).send(record);
    }
  );

  app.get<{
    Querystring: TestCaseListQuery & { thql?: string; folder?: string; includeFolders?: boolean };
  }>(
    "/api/v1/test-cases",
    {
      schema: {
        tags: ["test-cases"],
        querystring: {
          type: "object",
          properties: {
            projectId: { type: "string" },
            view: {
              type: "string",
              enum: ["current", "archived", "manual", "automated", "automation-targets"]
            },
            q: { type: "string" },
            folder: { type: "string", maxLength: 200 },
            includeFolders: { type: "boolean" },
            thql: { type: "string", minLength: 1, maxLength: maxCaseThqlLength },
            search: { type: "string" },
            status: {
              type: "string",
              enum: ["failed", "broken", "passed", "skipped", "unknown"]
            },
            workflowStatus: {
              type: "string",
              enum: ["draft", "active", "deprecated", "archived"]
            },
            tag: { type: "string" },
            sort: {
              type: "string",
              enum: ["name", "lastStatus", "passRate", "flakyScore", "lastSeenAt", "totalResults"]
            },
            order: { type: "string", enum: ["asc", "desc"] },
            limit: { type: "integer", minimum: 1, maximum: maxListLimit },
            cursor: { type: "string" },
            offset: { type: "integer", minimum: 0 }
          }
        }
      }
    },
    async (request, reply) => {
      const query = request.query;
      const access = authorizeTestCaseReadQuery(store, request, query.projectId);
      if (access?.statusCode !== undefined) {
        return reply.code(access.statusCode).send(access.body);
      }

      const pagination = parseListPagination(query);
      if (typeof pagination === "string") {
        return reply.code(400).send({ message: pagination });
      }

      let compiled;
      try {
        compiled = compileCaseThql(query.thql);
      } catch (error) {
        return reply.code(400).send({ message: (error as Error).message });
      }
      const filters = compiled && !query.view ? { ...query, view: "current" as const } : query;
      if (store.unconfirmedCaseProjects.size) await recoverCaseReads(store, query.projectId);
      const candidates = readTestCaseList(store, request, query.projectId).filter((summary) =>
        matchesTestCaseFilters(summary, filters)
      );
      const matches = await filterCaseThql(store, candidates, compiled);
      const items = filterByFolder(matches, query.folder);
      items.sort(compareTestCases(query.sort, query.order));

      const page = paginate(items, pagination.limit, pagination.offset);
      const project =
        query.projectId === undefined ? undefined : store.projects.get(query.projectId);
      const includeEmpty =
        query.includeFolders &&
        project &&
        !query.q &&
        !query.search &&
        !query.tag &&
        !query.thql &&
        !query.status &&
        !query.workflowStatus &&
        (!query.view || query.view === "current" || query.view === "manual");
      const folders =
        includeEmpty && project
          ? (await store.repositories.caseAuthoring.listFolderSets(project.id)).flatMap(
              (set) => set.paths
            )
          : [];
      return {
        kind: "test-case-list",
        ...(query.includeFolders ? { folders: folderFacets(matches, folders) } : {}),
        ...(project
          ? { projectId: project.id, canWrite: !authorizeTestCaseWrite(request, project) }
          : {}),
        page: page.metadata,
        items: query.view ? page.items.map(compactTestCaseItem) : page.items
      };
    }
  );

  app.get<{ Params: { testCaseId: string }; Querystring: { projectId?: string } }>(
    "/api/v1/test-cases/:testCaseId",
    {
      schema: {
        tags: ["test-cases"],
        params: {
          type: "object",
          required: ["testCaseId"],
          properties: { testCaseId: { type: "string" } }
        },
        querystring: {
          type: "object",
          properties: {
            projectId: { type: "string" }
          }
        }
      }
    },
    async (request, reply) => {
      const { testCaseId } = request.params;
      const projectId =
        request.query.projectId ??
        store.testCases.get(testCaseId)?.projectId ??
        store.unconfirmedCaseProjects.get(testCaseId);
      const access = authorizeTestCaseReadQuery(store, request, projectId);
      if (access?.statusCode !== undefined) {
        return reply.code(access.statusCode).send(access.body);
      }

      if (store.unconfirmedCaseProjects.has(testCaseId)) {
        await recoverCaseReads(store, projectId, testCaseId);
      }
      const record = store.testCases.get(testCaseId);
      const detail = readTestCase(store, request, testCaseId, request.query.projectId);
      if (!detail) {
        return reply.code(404).send({ message: "Test case not found" });
      }

      return {
        ...detail.summary,
        ...(record &&
        record.projectId === detail.summary.projectId &&
        record.testRailImport?.authoring &&
        detail.summary.testCase
          ? {
              testCase: {
                ...detail.summary.testCase,
                testRailAuthoring: record.testRailImport.authoring
              }
            }
          : {}),
        caseFiles: record?.projectId === detail.summary.projectId ? (record.caseFiles ?? []) : [],
        history: detail.history,
        ...(detail.automation ? { automation: detail.automation } : {}),
        ...(detail.automations ? { automations: detail.automations } : {}),
        linkedCases: linkedManualCases(store, detail.summary.projectId, detail.summary.id)
      };
    }
  );

  app.patch<{
    Params: { testCaseId: string };
    Querystring: { projectId?: string };
    Body: TestCasePatch & { expectedUpdatedAt?: string };
  }>(
    "/api/v1/test-cases/:testCaseId",
    {
      preValidation: [validateCaseFiles, validateCaseProperties, validateAutomationInputs],
      bodyLimit: 16 * 1024 * 1024,
      schema: {
        tags: ["test-cases"],
        params: {
          type: "object",
          required: ["testCaseId"],
          properties: { testCaseId: { type: "string" } }
        },
        querystring: {
          type: "object",
          properties: { projectId: { type: "string" } }
        },
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            ...authoringFields,
            expectedUpdatedAt: { type: "string", minLength: 1, maxLength: 64 },
            allureId: { type: "string" },
            layer: { type: "string" },
            links: {
              type: "array",
              items: {
                type: "object",
                required: ["url"],
                properties: {
                  name: { type: "string" },
                  url: { type: "string" },
                  type: { type: "string" }
                }
              }
            },
            issues: { type: "array", items: { type: "string" } },
            testKeys: { type: "array", items: { type: "string" } },
            relations: { type: "array", items: { type: "string" } }
          }
        }
      }
    },
    async (request, reply) =>
      serializeWrites(store.testCases, [request.params.testCaseId], async () => {
        const { testCaseId } = request.params;
        let record = store.testCases.get(testCaseId);
        const owner = record?.projectId ?? store.unconfirmedCaseProjects.get(testCaseId);
        const projectId = request.query.projectId ?? owner;
        if (!projectId || (owner !== undefined && projectId !== owner)) {
          return reply.code(404).send({ message: "Test case not found" });
        }
        const project = store.projects.get(projectId);
        if (project === undefined) {
          return reply.code(404).send({ message: "Project not found" });
        }
        const authDenial = authorizeTestCaseWrite(request, project);
        if (authDenial !== undefined) {
          return reply.code(403).send(authDenial);
        }

        if (store.unconfirmedCaseProjects.has(testCaseId)) {
          record = await currentCaseForWrite(store, testCaseId);
        }
        // An uploaded result can be viewed before its launch closes and materializes metadata.
        if (!record) {
          const source = findAutomationTarget(store, projectId, testCaseId);
          if (!source) return reply.code(404).send({ message: "Test case not found" });
          record = newTestCaseRecord(projectId, testCaseId, source);
        }

        const invalid = validateCaseFields(
          store,
          project.id,
          request.body,
          record.manual === true,
          record
        );
        if (invalid) return reply.code(400).send(invalid);
        const { expectedUpdatedAt, ...changes } = request.body;
        if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== record.updatedAt)
          return reply.code(409).send({ message: "The case has changed. Reload before saving." });
        const updated = {
          ...record,
          updatedAt: new Date(Math.max(Date.now(), Date.parse(record.updatedAt) + 1)).toISOString()
        };
        applyTestCasePatch(updated, changes);
        retainAuthoring(record, updated);
        const fileError = await saveTestCase(
          store,
          updated,
          request.body.caseFiles,
          request.log,
          actorIdHeader(request) ?? "system",
          record
        );
        if (fileError) return reply.code(400).send({ message: fileError });
        const response = { ...updated };
        delete response.testRailImport;
        return updated.testRailImport?.authoring
          ? { ...response, testRailAuthoring: updated.testRailImport.authoring }
          : response;
      })
  );

  registerTestCaseFileRoutes(app, store);
  registerTestCaseHistoryRoutes(app, store);
  registerTestCasePermissionAuditRoutes(app, store);
}
